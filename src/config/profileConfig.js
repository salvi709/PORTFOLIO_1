/**
 * Centralized Contact, Social & GitHub Configuration
 * Single source of truth for Sarthak Salvi's public contact links and integrations.
 */

const EMAIL_SUBJECT = "Portfolio Inquiry — Sarthak Salvi";
const PHONE_DISPLAY = "+91 9552407124";
const PHONE_URI = "tel:+919552407124";
const WHATSAPP_NUMBER = PHONE_URI.replace(/\D/g, ""); // 919552407124 (country code without + or spaces)
const WHATSAPP_MESSAGE = [
  "Hello Sarthak! I came across your portfolio and would like to discuss a project.",
  "",
  "Here are a few details about my requirement:",
  "",
  "Name:",
  "Company / Brand (Optional):",
  "What service am I looking for?",
  "Project description:",
  "Estimated budget:",
  "Expected timeline:",
  "",
  "Looking forward to discussing this with you!",
].join("\n");
const EMAIL_ADDRESS = "draque.67907@gmail.com";
const LINKEDIN_URL = "https://www.linkedin.com/in/sarthak-salvi-uiux";
const GITHUB_USERNAME = "salvi709";
const GITHUB_PROFILE_URL = `https://github.com/${GITHUB_USERNAME}`;

export function buildWhatsappHref(message = WHATSAPP_MESSAGE) {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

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

  // Integration 03 — WhatsApp
  whatsappNumber: WHATSAPP_NUMBER,
  whatsappMessage: WHATSAPP_MESSAGE,
  whatsappHref: buildWhatsappHref(),

  // Integration 04 — LinkedIn
  linkedinUrl: LINKEDIN_URL,

  // Integration 05 — GitHub (direct profile & live calendar; keep array empty unless specific repos are desired)
  githubUsername: GITHUB_USERNAME,
  githubUrl: GITHUB_PROFILE_URL,
  selectedGithubRepos: [],
  githubRefreshIntervalMs: 5 * 60 * 1000, // 5 minutes
};

export function buildMailtoHref({ subject = EMAIL_SUBJECT, body = "" } = {}) {
  const queryParts = [];
  if (subject) {
    queryParts.push(`subject=${encodeURIComponent(String(subject).trim())}`);
  }
  if (body) {
    const normalizedBody = String(body).replace(/\r?\n/g, "\r\n");
    queryParts.push(`body=${encodeURIComponent(normalizedBody)}`);
  }
  return queryParts.length > 0
    ? `mailto:${EMAIL_ADDRESS}?${queryParts.join("&")}`
    : `mailto:${EMAIL_ADDRESS}`;
}
