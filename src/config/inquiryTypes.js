/**
 * Shared inquiry categories (single source of truth for frontend selector & server validation).
 * Pure JavaScript so both browser bundles and Node/Vercel serverless routes can import it safely.
 */

export const INQUIRY_CATEGORIES = [
  {
    value: "Website development",
    label: "Website Development",
    description: "Sites, landing pages & web apps",
    icon: "globe",
  },
  {
    value: "UI/UX design",
    label: "UI/UX Design",
    description: "Interfaces, flows & prototypes",
    icon: "palette",
  },
  {
    value: "Video editing",
    label: "Video Editing",
    description: "Reels, edits & motion cuts",
    icon: "film",
  },
  {
    value: "Graphic design",
    label: "Graphic Design",
    description: "Posters, visuals & branding",
    icon: "penTool",
  },
  {
    value: "Freelance opportunity",
    label: "Freelance Opportunity",
    description: "Short or long-term commissions",
    icon: "briefcase",
  },
  {
    value: "Internship opportunity",
    label: "Internship Opportunity",
    description: "Roles, internships & teams",
    icon: "graduationCap",
  },
  {
    value: "Collaboration",
    label: "Collaboration",
    description: "Creative & technical builds",
    icon: "users",
  },
  {
    value: "General inquiry",
    label: "General Inquiry",
    description: "Questions or a quick hello",
    icon: "messageSquare",
  },
  {
    value: "Other",
    label: "Other",
    description: "Something outside the list",
    icon: "layers",
  },
];

export const ALLOWED_INQUIRY_TYPE_VALUES = new Set(
  INQUIRY_CATEGORIES.map((category) => category.value)
);

/**
 * Matches an inquiryType value strictly against the canonical allowlist (case-insensitive).
 * Returns canonical string when valid, null when unrecognized.
 */
export function matchInquiryType(rawValue) {
  const cleaned = String(rawValue || "").trim();
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  if (lower === "something else") {
    return "Other";
  }

  for (const category of INQUIRY_CATEGORIES) {
    if (
      category.value.toLowerCase() === lower ||
      category.label.toLowerCase() === lower
    ) {
      return category.value;
    }
  }

  return null;
}
