import { profileConfig } from "../config/profileConfig.js";

const GITHUB_USERNAME_REGEX = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const GITHUB_REPO_REGEX = /^[a-z\d._-]{1,100}$/i;
const CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes cache to respect GitHub rate limits
const FORCE_REFRESH_COOLDOWN_MS = 60 * 1000; // Prevent visitor ?refresh=1 abuse
const GITHUB_FETCH_TIMEOUT_MS = 8000;

const responseCache = new Map();

function buildGithubHeaders(accept = "application/vnd.github+json") {
  const headers = {
    "User-Agent": "Sarthak-Salvi-Portfolio",
    Accept: accept,
  };
  const token = (process.env.GITHUB_TOKEN || "").trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function parseContributionsHtml(html) {
  const days = [];
  // Match GitHub's <td ... data-date="YYYY-MM-DD" ... data-level="N" ...> regardless of attribute order
  const tdRegex = /<td\b[^>]*>/gi;
  let match;
  while ((match = tdRegex.exec(html)) !== null) {
    const tag = match[0];
    const dateMatch = tag.match(/\bdata-date="(\d{4}-\d{2}-\d{2})"/i);
    const levelMatch = tag.match(/\bdata-level="([0-4])"/i);
    if (dateMatch && levelMatch) {
      days.push({
        date: dateMatch[1],
        level: Number(levelMatch[1]),
      });
    }
  }

  days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  // Group into 7-row (Sun=0..Sat=6) x N-week columns matching GitHub calendar geometry
  const weeks = [];
  if (days.length > 0) {
    const firstDate = new Date(`${days[0].date}T00:00:00Z`);
    const leadingEmpty = firstDate.getUTCDay();
    const padded = [
      ...Array.from({ length: leadingEmpty }, () => null),
      ...days,
    ];
    for (let i = 0; i < padded.length; i += 7) {
      const slice = padded.slice(i, i + 7);
      while (slice.length < 7) slice.push(null);
      weeks.push(slice);
    }
  }

  // Extract total yearly contributions from GitHub heading ("77 contributions in the last year")
  const totalMatch = html.match(/([\d,]+)\s+contributions?\s+in\s+the\s+last\s+year/i);
  const totalContributions = totalMatch
    ? Number(totalMatch[1].replace(/,/g, ""))
    : days.filter((d) => d.level > 0).length;

  const activeDays = days.filter((d) => d.level > 0).length;

  // Compute current & longest active streak across the trailing days
  let longestStreak = 0;
  let running = 0;
  for (const day of days) {
    if (day.level > 0) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
  }

  let currentStreak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].level > 0) {
      currentStreak += 1;
    } else if (i === days.length - 1) {
      // Allow today to have 0 contributions yet if yesterday had activity
      continue;
    } else {
      break;
    }
  }

  return {
    totalContributions,
    activeDays,
    currentStreak,
    longestStreak,
    daysCount: days.length,
    weeks,
  };
}

async function fetchRepoLatestCommits(username, repoNames) {
  if (!Array.isArray(repoNames) || repoNames.length === 0) {
    return [];
  }

  const safeRepos = repoNames
    .map((r) => String(r || "").trim())
    .filter((r) => GITHUB_REPO_REGEX.test(r))
    .slice(0, 6);

  const results = await Promise.all(
    safeRepos.map(async (repoName) => {
      try {
        const repoUrl = `https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}`;
        const commitsUrl = `${repoUrl}/commits?per_page=1`;
        const [repoResp, commitResp] = await Promise.all([
          fetch(repoUrl, {
            headers: buildGithubHeaders(),
            signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
          }),
          fetch(commitsUrl, {
            headers: buildGithubHeaders(),
            signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
          }),
        ]);

        if (!repoResp.ok || !commitResp.ok) return null;
        const repoData = await repoResp.json();
        if (repoData.private) return null; // Never expose private repository metadata

        const commits = await commitResp.json();
        const latest = Array.isArray(commits) ? commits[0] : null;
        if (!latest) return null;

        return {
          repoName: repoData.name,
          repoUrl: repoData.html_url,
          message: String(latest.commit?.message || "").split("\n")[0],
          sha: String(latest.sha || "").slice(0, 7),
          commitUrl: latest.html_url,
          author: latest.commit?.author?.name || latest.author?.login || username,
          date: latest.commit?.author?.date || latest.commit?.committer?.date || null,
        };
      } catch {
        return null;
      }
    })
  );

  return results.filter(Boolean);
}

export async function fetchGithubActivity({
  username = profileConfig.githubUsername,
  repos = profileConfig.selectedGithubRepos,
  forceRefresh = false,
} = {}) {
  const cleanUser = String(username || "").trim();
  if (!GITHUB_USERNAME_REGEX.test(cleanUser)) {
    return {
      status: 400,
      body: { ok: false, error: "Invalid GitHub username configuration." },
    };
  }

  const normalizedRepos = Array.isArray(repos)
    ? repos.map((r) => String(r || "").trim()).filter((r) => GITHUB_REPO_REGEX.test(r))
    : [];

  const cacheKey = `${cleanUser.toLowerCase()}::${normalizedRepos.join(",")}`;
  const cached = responseCache.get(cacheKey);
  const now = Date.now();

  const cacheAgeMs = cached ? now - cached.fetchedAt : Infinity;
  const canForceRefresh = forceRefresh && cacheAgeMs >= FORCE_REFRESH_COOLDOWN_MS;

  if (cached && !canForceRefresh && cacheAgeMs < CACHE_TTL_MS) {
    return {
      status: 200,
      body: { ...cached.data, cached: true },
    };
  }

  try {
    const userApiUrl = `https://api.github.com/users/${encodeURIComponent(cleanUser)}`;
    const contribUrl = `https://github.com/users/${encodeURIComponent(cleanUser)}/contributions`;

    const [userResp, contribResp, repoCommits] = await Promise.all([
      fetch(userApiUrl, {
        headers: buildGithubHeaders(),
        signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
      }),
      fetch(contribUrl, {
        headers: { "User-Agent": "Sarthak-Salvi-Portfolio" },
        signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
      }),
      fetchRepoLatestCommits(cleanUser, normalizedRepos),
    ]);

    if (!userResp.ok) {
      throw new Error(`GitHub user API returned HTTP ${userResp.status}`);
    }

    const userJson = await userResp.json();
    let calendar = null;

    if (contribResp.ok) {
      const contribHtml = await contribResp.text();
      calendar = parseContributionsHtml(contribHtml);
    }

    const payload = {
      ok: true,
      cached: false,
      fetchedAt: new Date().toISOString(),
      profile: {
        login: userJson.login,
        name: userJson.name || userJson.login,
        avatarUrl: userJson.avatar_url,
        bio: userJson.bio || "",
        location: userJson.location || "",
        publicRepos: Number(userJson.public_repos) || 0,
        followers: Number(userJson.followers) || 0,
        profileUrl: userJson.html_url || `https://github.com/${cleanUser}`,
        updatedAt: userJson.updated_at || null,
      },
      calendar,
      commits: repoCommits,
    };

    responseCache.set(cacheKey, { fetchedAt: now, data: payload });

    return {
      status: 200,
      body: payload,
    };
  } catch (err) {
    // Serve stale cached payload with warning if available so UI never breaks
    if (cached) {
      return {
        status: 200,
        body: {
          ...cached.data,
          cached: true,
          stale: true,
        },
      };
    }

    return {
      status: 502,
      body: {
        ok: false,
        error: "GitHub activity is temporarily unavailable.",
      },
    };
  }
}
