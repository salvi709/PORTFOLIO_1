import { profileConfig } from "../config/profileConfig";

/**
 * Fetch live GitHub profile and contribution calendar from server-side /api/github.
 * Respects configured repository preferences (no repo links when selectedGithubRepos is empty).
 */
export async function fetchLiveGithubActivity({ forceRefresh = false } = {}) {
  const params = new URLSearchParams();
  if (forceRefresh) params.set("refresh", "1");
  if (
    Array.isArray(profileConfig.selectedGithubRepos) &&
    profileConfig.selectedGithubRepos.length > 0
  ) {
    params.set("repos", profileConfig.selectedGithubRepos.join(","));
  }

  const query = params.toString();
  const url = query ? `/api/github?${query}` : "/api/github";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `GitHub sync failed (${res.status})`);
    }
    return data;
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") {
      throw new Error("GitHub request timed out.");
    }
    throw err;
  }
}
