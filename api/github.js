import { fetchGithubActivity } from "../src/server/githubHandler.js";
import { profileConfig } from "../src/config/profileConfig.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const forceRefresh = req.query?.refresh === "1";

  const result = await fetchGithubActivity({
    username: profileConfig.githubUsername,
    repos: profileConfig.selectedGithubRepos,
    forceRefresh,
  });

  res.setHeader("Cache-Control", "s-maxage=120, stale-while-revalidate=300");
  return res.status(result.status).json(result.body);
}
