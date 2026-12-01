/**
 * Centralized Contact, Social & GitHub Configuration
 * Single source of truth for Sarthak Salvi's public contact links and integrations.
 */

const EMAIL_SUBJECT = "Portfolio Inquiry — Sarthak Salvi";
const PHONE_DISPLAY = "+91 9552407124";
const PHONE_URI = "tel:+919552407124";
const EMAIL_ADDRESS = "draque.67907@gmail.com";
const LINKEDIN_URL = "https://www.linkedin.com/in/sarthak-salvi-uiux";
const GITHUB_USERNAME = "salvi709";
const GITHUB_PROFILE_URL = `https://github.com/${GITHUB_USERNAME}`;

export const profileConfig = {
  name: "Sarthak Salvi",
  role: "AI & Data Science Engineering Student · Developer · Video Editor",
  tagline: "Code × Design × Motion × Storytelling",
  location: "Pune / Mumbai, India",

  // Integration 01 — Phone
  phone: PHONE_DISPLAY,
  phoneHref: PHONE_URI,

  // Integration 02 — Gmail
  email: EMAIL_ADDRESS,
  emailSubject: EMAIL_SUBJECT,
  emailHref: `mailto:${EMAIL_ADDRESS}?subject=${encodeURIComponent(EMAIL_SUBJECT)}`,

  // Integration 04 — LinkedIn
  linkedinUrl: LINKEDIN_URL,

  // Integration 05 — GitHub (direct profile & live calendar; keep array empty unless specific repos are desired)
  githubUsername: GITHUB_USERNAME,
  githubUrl: GITHUB_PROFILE_URL,
  selectedGithubRepos: [],
  githubRefreshIntervalMs: 5 * 60 * 1000, // 5 minutes
};

export function buildMailtoHref({ subject = EMAIL_SUBJECT, body = "" } = {}) {
  const params = new URLSearchParams();
  if (subject) params.set("subject", subject);
  if (body) params.set("body", body);
  const query = params.toString();
  return query ? `mailto:${EMAIL_ADDRESS}?${query}` : `mailto:${EMAIL_ADDRESS}`;
}
