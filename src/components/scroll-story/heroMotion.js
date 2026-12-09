import { galleryOrder } from "../../data/portfolioData";

// Shared desktop/mobile chapter clock. ScrollStory.jsx and Navbar.jsx import from here
// so timeline durations, phase jumps, and theme thresholds stay strictly synchronized.
export const ZOOM_END = 1.5;
export const VIDEO_END = 5.1;
export const TRANSITION_START = 5.85;
// Switches light theme off smoothly between Quote 1 ending (8.65) and Quote 2 starting (9.15).
export const LIGHT_THEME_END = 8.75;
export const HERO_END = 15.75;
export const HERO_OFFSET = HERO_END - 0.8; // 14.95 -> I BUILD starts at HERO_OFFSET + 0.80 = 15.75

// Extended relative story anchors (added on top of HERO_OFFSET)
// Gives I BUILD (~6.8u), I CREATE (~8.2u), and BUILD x CREATE (~9.6u) generous scroll space.
export const GALLERY_START = 24.4;
export const GALLERY_STEP_DURATION = 1.45;
export const GALLERY_DURATION = galleryOrder.length * GALLERY_STEP_DURATION;
export const STORY_DURATION = HERO_OFFSET + GALLERY_START + GALLERY_DURATION;

// Ideal anchor positions inside each chapter for navbar smooth jumps
export const PHASE_TIMES = {
  build: 3.1,
  create: 10.2,
  merge: 17.5,
};

// Boundary cutoffs relative to HERO_OFFSET used by both ScrollStory & Navbar
export const PHASE_CUTOFFS = {
  buildStart: 0.95,
  createStart: 7.15,
  mergeStart: 13.7,
  galleryStart: 23.1,
};

export const videoProgress = (time) =>
  Math.max(0, Math.min(1, (time - ZOOM_END) / (VIDEO_END - ZOOM_END)));

export function addHeroMotion(timeline, scope, backdrop) {
  const q = (selector) => scope.querySelectorAll(selector);

  timeline
    .set(backdrop, { backgroundColor: "#f7f6f2" }, 0)
    .fromTo(
      q(".hero-portrait-video"),
      { scale: 2.2, transformOrigin: "52% 29%" },
      { scale: 1, duration: ZOOM_END, ease: "none" },
      0
    )
    .fromTo(
      q(".hero-fragment,.creative-development"),
      { autoAlpha: 0, scale: 0.94 },
      { autoAlpha: 1, scale: 1, stagger: 0.065, duration: 0.6, ease: "power1.out" },
      0.5
    )
    .to(
      q(".hero-fragment"),
      {
        x: (i) => [-30, 25, 28, -18, -24][i],
        y: (i) => [-38, -20, 16, 28, 22][i],
        rotation: (i) => [-3, 4, -2, 3, 2][i],
        duration: 3.4,
        ease: "sine.inOut",
      },
      ZOOM_END
    )
    .to(q(".fragment-product,.fragment-data"), { scale: 1.07, duration: 1.8, ease: "none" }, 2.6)
    .to(
      q(".hero-fragment,.creative-development"),
      { autoAlpha: 0, duration: 0.6, stagger: 0.025 },
      4.55
    )
    .to(q(".hero-copy,.hero-bottom"), { autoAlpha: 0, y: -16, duration: 0.65 }, 4.65)
    // Source portrait dissolves smoothly before shifting warm paper into deep obsidian.
    .to(
      q(".portrait-composition"),
      { autoAlpha: 0, duration: TRANSITION_START - VIDEO_END, ease: "sine.inOut" },
      VIDEO_END
    )
    // Seamless perceptual white-to-black backdrop progression over ~5.25 units:
    // gentle warm dimming during Quote 1, continuous mid-tone glide between Quote 1 & 2,
    // and velvet fade down to pure #080808 obsidian.
    .to(backdrop, { backgroundColor: "#ebeae4", duration: 1.05, ease: "sine.inOut" }, VIDEO_END)
    .to(backdrop, { backgroundColor: "#d9d8d1", duration: 1.95, ease: "none" }, 6.15)
    .to(backdrop, { backgroundColor: "#787773", duration: 0.65, ease: "sine.inOut" }, 8.1)
    .to(backdrop, { backgroundColor: "#222220", duration: 0.7, ease: "sine.inOut" }, 8.75)
    .to(backdrop, { backgroundColor: "#080808", duration: 0.9, ease: "power1.out" }, 9.45);

  // Three unhurried quote chapters with dedicated enter -> readable hold -> soft dissolve.
  [
    { start: 6.0, enter: 0.55, hold: 1.55, exit: 0.55 },   // Ends at 8.65
    { start: 9.15, enter: 0.6, hold: 1.7, exit: 0.55 },   // Ends at 12.00
    { start: 12.35, enter: 0.6, hold: 1.75, exit: 0.65 }, // Ends at 15.35
  ].forEach(({ start, enter, hold, exit }, index) => {
    const quote = q(`.transition-quote:nth-child(${index + 1})`);
    timeline
      .fromTo(
        quote,
        { autoAlpha: 0, y: 20 },
        { autoAlpha: 1, y: 0, duration: enter, ease: "power2.out" },
        start
      )
      .to(
        quote,
        { autoAlpha: 0, y: -16, duration: exit, ease: "power2.inOut" },
        start + enter + hold
      );
  });

  if (!scope.matches(".scene-hero")) {
    timeline.to(q(".scene-hero"), { autoAlpha: 0, duration: 0.25 }, HERO_END - 0.25);
  }
  return timeline;
}
