import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, ExternalLink } from "lucide-react";
import SectionHeader from "../common/SectionHeader";
import useSectionReveal from "../../hooks/useSectionReveal";
import { skillCategories } from "../../data/portfolioData";
import { profileConfig } from "../../config/profileConfig";
import { fetchLiveGithubActivity } from "../../lib/githubApi";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ACTIVITY_LABELS = [
  "No recorded contributions",
  "Low activity",
  "Moderate activity",
  "High activity",
  "Peak activity",
];

function buildMarqueeRows(categories) {
  const all = categories.flatMap((c) => c.skills.map((s) => s.name));
  const mid = Math.ceil(all.length / 2);
  return [all.slice(0, mid), all.slice(mid)];
}

function formatSyncTime(isoString) {
  if (!isoString) return "";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(isoString));
  } catch {
    return "";
  }
}

export default function GitHubSection() {
  const section = useRef(null);
  useSectionReveal(section, ".gh-header-block,.gh-stats", null, {
    baseDelay: 0.05,
    stagger: 0.055,
    y: 14,
    duration: 0.6,
  });
  useSectionReveal(section, ".gh-grid-wrap,.gh-marquee-wrap,.gh-cta", null, {
    baseDelay: 0.15,
    stagger: 0.055,
    y: 16,
    duration: 0.65,
  });

  const [row1Double, row2Double] = useMemo(() => {
    const [r1, r2] = buildMarqueeRows(skillCategories);
    return [[...r1, ...r1], [...r2, ...r2]];
  }, []);

  const [githubState, setGithubState] = useState({
    status: "loading", // 'loading' | 'ready' | 'error'
    data: null,
    error: "",
    refreshing: false,
  });

  const gridNoteRef = useRef(null);

  const loadGithub = useCallback(async ({ forceRefresh = false } = {}) => {
    setGithubState((prev) => ({
      ...prev,
      status: prev.data ? prev.status : "loading",
      refreshing: Boolean(prev.data),
      error: "",
    }));

    try {
      const payload = await fetchLiveGithubActivity({ forceRefresh });
      setGithubState({
        status: "ready",
        data: payload,
        error: "",
        refreshing: false,
      });
    } catch (err) {
      setGithubState((prev) => ({
        status: prev.data ? "ready" : "error",
        data: prev.data,
        error: err?.message || "GitHub activity is temporarily unavailable.",
        refreshing: false,
      }));
    }
  }, []);

  useEffect(() => {
    let active = true;
    let initialLoaded = false;

    const triggerInitialLoad = () => {
      if (!active || initialLoaded) return;
      initialLoaded = true;
      loadGithub({ forceRefresh: false });
    };

    const el = section.current;
    let observer = null;
    if (el && "IntersectionObserver" in window) {
      observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) {
            triggerInitialLoad();
            observer?.disconnect();
          }
        },
        { rootMargin: "700px 0px" }
      );
      observer.observe(el);
    }

    // Fallback background sync after initial hero load settles
    const fallbackTimer = window.setTimeout(triggerInitialLoad, 3800);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        loadGithub({ forceRefresh: true });
      }
    }, profileConfig.githubRefreshIntervalMs);

    return () => {
      active = false;
      observer?.disconnect();
      window.clearTimeout(fallbackTimer);
      window.clearInterval(intervalId);
    };
  }, [loadGithub]);

  const weeks = githubState.data?.calendar?.weeks || [];
  const rows = useMemo(() => {
    if (!weeks.length) return [];
    return Array.from({ length: 7 }, (_, dayIdx) =>
      weeks.map((week) => week[dayIdx] || null)
    );
  }, [weeks]);

  const commits = githubState.data?.commits || [];
  const profile = githubState.data?.profile || null;
  const calendar = githubState.data?.calendar || null;
  const profileUrl = profile?.profileUrl || profileConfig.githubUrl;
  const defaultNoteText = calendar
    ? `Live GitHub calendar (${calendar.totalContributions} contributions in the last 12 months)`
    : "Connected directly to GitHub profile";

  const handleCellMouseOver = useCallback((e) => {
    const cell = e.target.closest("[data-gh-date]");
    if (!cell || !gridNoteRef.current) return;
    const date = cell.dataset.ghDate;
    const level = Number(cell.dataset.ghLevel || 0);
    gridNoteRef.current.textContent = `${date} — ${ACTIVITY_LABELS[level] || "Activity"}`;
  }, []);

  const handleCellMouseLeave = useCallback(() => {
    if (gridNoteRef.current) {
      gridNoteRef.current.textContent = defaultNoteText;
    }
  }, [defaultNoteText]);

  return (
    <section
      ref={section}
      id="github"
      className="portfolio-section github-section"
      data-story-extra
    >
      <div className="gh-header-block">
        <SectionHeader
          number="09"
          category="GITHUB ACTIVITY / BEHIND THE COMMITS"
          title="A LOT HAPPENS"
          highlightWords={["HAPPENS"]}
          accentWord="behind the commits."
          subtitleHighlight="the commits."
          animate
        />
      </div>

      {/* ---- Live profile status bar ---- */}
      <div className="gh-live-bar">
        <a
          href={profileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="gh-profile-pill"
        >
          <span className="gh-live-dot" aria-hidden="true" />
          <span>@{profile?.login || profileConfig.githubUsername}</span>
          <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
        </a>

        <div className="gh-sync-meta">
          {githubState.data?.fetchedAt && (
            <span className="gh-sync-time">
              Synced {formatSyncTime(githubState.data.fetchedAt)}
            </span>
          )}
          <button
            type="button"
            onClick={() => loadGithub({ forceRefresh: true })}
            disabled={githubState.status === "loading" || githubState.refreshing}
            className="gh-refresh-btn"
            aria-label="Refresh live GitHub calendar"
          >
            <RefreshCw
              size={12}
              strokeWidth={2}
              className={
                githubState.status === "loading" || githubState.refreshing
                  ? "gh-spin"
                  : ""
              }
              aria-hidden="true"
            />
            <span>
              {githubState.refreshing || githubState.status === "loading"
                ? "Syncing..."
                : "Refresh"}
            </span>
          </button>
        </div>
      </div>

      {/* ---- Live Contribution calendar ---- */}
      <div className="gh-grid-wrap">
        {githubState.status === "loading" && !rows.length ? (
          <div
            className="gh-grid gh-grid--skeleton"
            aria-label="Loading live GitHub contribution calendar"
            role="status"
          >
            <div className="gh-day-labels" aria-hidden="true">
              {DAYS.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
            <div className="gh-cells">
              {Array.from({ length: 7 }).map((_, ri) => (
                <div key={ri} className="gh-row">
                  {Array.from({ length: 53 }).map((__, ci) => (
                    <div key={ci} className="gh-cell gh-cell--skeleton" />
                  ))}
                </div>
              ))}
            </div>
          </div>
        ) : rows.length > 0 ? (
          <a
            href={profileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="gh-calendar-link"
            aria-label={`Live GitHub contribution calendar for @${profileConfig.githubUsername} — open profile`}
          >
            <div className="gh-grid">
              <div className="gh-day-labels" aria-hidden="true">
                {DAYS.map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </div>

              <div
                className="gh-cells"
                onMouseOver={handleCellMouseOver}
                onMouseLeave={handleCellMouseLeave}
              >
                {rows.map((row, ri) => (
                  <div key={ri} className="gh-row">
                    {row.map((cell, ci) =>
                      cell ? (
                        <div
                          key={cell.date}
                          className={`gh-cell gh-cell--l${cell.level}`}
                          title={`${cell.date} · ${ACTIVITY_LABELS[cell.level] || "Activity"}`}
                          data-gh-date={cell.date}
                          data-gh-level={cell.level}
                          aria-hidden="true"
                        />
                      ) : (
                        <div
                          key={`empty-${ri}-${ci}`}
                          className="gh-cell gh-cell--empty"
                          aria-hidden="true"
                        />
                      )
                    )}
                  </div>
                ))}
              </div>
            </div>
          </a>
        ) : (
          <div className="gh-fallback-box" role="status">
            <p>
              GitHub live calendar could not be loaded right now
              {githubState.error ? ` (${githubState.error})` : ""}.
            </p>
            <div className="gh-fallback-actions">
              <button
                type="button"
                onClick={() => loadGithub({ forceRefresh: true })}
                className="gh-refresh-btn"
              >
                Retry sync
              </button>
              <a
                href={profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="gh-cta-link"
              >
                Open @{profileConfig.githubUsername} on GitHub ↗
              </a>
            </div>
          </div>
        )}

        <div className="gh-grid-footer">
          <p ref={gridNoteRef} className="gh-grid-note">
            {defaultNoteText}
          </p>
          <div className="gh-legend" aria-hidden="true">
            <span>Less</span>
            <i className="gh-cell gh-cell--l0" />
            <i className="gh-cell gh-cell--l1" />
            <i className="gh-cell gh-cell--l2" />
            <i className="gh-cell gh-cell--l3" />
            <i className="gh-cell gh-cell--l4" />
            <span>More</span>
          </div>
        </div>
      </div>

      {/* ---- Optional configured repositories (hidden when selectedGithubRepos is empty) ---- */}
      {commits.length > 0 && (
        <div className="gh-commits-list">
          {commits.map((item) => (
            <article key={item.sha + item.repoName} className="gh-commit-card">
              <div className="gh-commit-head">
                <span className="gh-commit-repo">{item.repoName}</span>
                <code className="gh-commit-sha">{item.sha}</code>
              </div>
              <p className="gh-commit-msg">&ldquo;{item.message}&rdquo;</p>
              <div className="gh-commit-meta">
                <span>{item.author}</span>
                {item.date && <span>{formatSyncTime(item.date)}</span>}
              </div>
              <div className="gh-commit-links">
                <a href={item.repoUrl} target="_blank" rel="noopener noreferrer">
                  View Repository ↗
                </a>
                <a href={item.commitUrl} target="_blank" rel="noopener noreferrer">
                  View Commit ↗
                </a>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* ---- Live Stats strip ---- */}
      <div className="gh-stats">
        <div className="gh-stat">
          <span className="gh-stat-value">
            {calendar ? calendar.totalContributions : "—"}
          </span>
          <span className="gh-stat-label">Contributions (12 mo)</span>
        </div>
        <div className="gh-stat-divider" aria-hidden="true" />
        <div className="gh-stat">
          <span className="gh-stat-value">
            {profile ? profile.publicRepos : "—"}
          </span>
          <span className="gh-stat-label">Public Repos</span>
        </div>
        <div className="gh-stat-divider" aria-hidden="true" />
        <div className="gh-stat">
          <span className="gh-stat-value">
            {calendar ? calendar.activeDays : "—"}
          </span>
          <span className="gh-stat-label">Active Days</span>
        </div>
        <div className="gh-stat-divider" aria-hidden="true" />
        <div className="gh-stat">
          <span className="gh-stat-value">
            {calendar ? `${calendar.longestStreak}d` : "5"}
          </span>
          <span className="gh-stat-label">
            {calendar ? "Longest Streak" : "Skill Areas"}
          </span>
        </div>
      </div>

      {/* ---- Marquee — tech stack ---- */}
      <div className="gh-marquee-wrap" aria-hidden="true">
        <div className="gh-marquee gh-marquee--fwd">
          <div className="gh-marquee-track">
            {row1Double.map((skill, i) => (
              <span key={i} className="gh-skill-chip">
                {skill}
              </span>
            ))}
          </div>
        </div>
        <div className="gh-marquee gh-marquee--rev">
          <div className="gh-marquee-track">
            {row2Double.map((skill, i) => (
              <span key={i} className="gh-skill-chip">
                {skill}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* ---- Direct GitHub Profile CTA ---- */}
      <div className="gh-cta">
        <p className="gh-cta-note">
          Live contributions synced from GitHub.{" "}
          <a
            href={profileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="gh-cta-link"
          >
            View @{profileConfig.githubUsername} on GitHub ↗
          </a>
        </p>
      </div>
    </section>
  );
}
