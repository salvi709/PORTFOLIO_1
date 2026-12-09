import { useEffect } from "react";

/**
 * Coordinates a website-wide typography-first -> visuals-second scroll reveal
 * using IntersectionObserver (no scroll listeners, no re-hiding on scroll back).
 *
 * Skips desktop pinned ScrollStory scenes (`cinematic`) and footer/curtains
 * so GSAP timelines stay 100% undisturbed.
 */
export default function useTypographyScrollReveal() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      document.documentElement.classList.remove("reveal-ready");
      return;
    }

    document.documentElement.classList.add("reveal-ready");

    const mark = (el, kind, delayMs) => {
      if (!el || el.dataset.reveal) return;
      el.dataset.reveal = kind;
      if (typeof delayMs === "number") {
        el.style.setProperty("--reveal-delay", `${delayMs}ms`);
      }
    };

    const collectTargets = () => {
      // 1. Mobile/Tablet non-cinematic story scenes (never touch desktop .cinematic scenes)
      document.querySelectorAll(".scroll-story:not(.cinematic) .scene-build, .scroll-story:not(.cinematic) .scene-create, .scroll-story:not(.cinematic) .scene-merge").forEach((scene) => {
        const eyebrow = scene.querySelector(":scope > .eyebrow, .story-copy > .eyebrow");
        const heading = scene.querySelector(".story-copy h2");
        const textItems = scene.querySelectorAll(".story-copy > .microcopy-tag, .story-copy > .story-accent, .story-copy > p:not(.eyebrow), .story-copy > .discipline-line, .merge-line");
        const visuals = scene.querySelectorAll(".mobile-story-art, .code-fragment, .marquee-strip");

        mark(eyebrow, "heading", 0);
        mark(heading, "heading", 20);
        textItems.forEach((node, idx) => mark(node, "text", 70 + Math.min(idx * 25, 60)));
        visuals.forEach((node, idx) => mark(node, "visual", 145 + idx * 55));
      });

      // 2. Services Section (Header typography -> navigation pills -> 3D card stage container)
      const services = document.getElementById("services");
      if (services) {
        const heading = services.querySelector(".services-header-wrap .section-heading h2");
        const eyebrow = services.querySelector(".services-header-wrap .eyebrow");
        const subtitle = services.querySelector(".services-header-wrap .section-subtitle");
        const pills = services.querySelector(".services-nav-pills");
        const stageScene = services.querySelector(".services-scene-container");
        const footerHint = services.querySelector(".services-footer-hint");

        mark(eyebrow, "heading", 0);
        mark(heading, "heading", 0);
        mark(subtitle, "text", 80);
        mark(pills, "text", 105);
        mark(stageScene, "visual", 155);
        mark(footerHint, "text", 170);
      }

      // 3. Exploring Section (Heading + notes first -> topic cards staggered after)
      const exploring = document.getElementById("exploring");
      if (exploring) {
        const eyebrow = exploring.querySelector(".eyebrow");
        const heading = exploring.querySelector("h2");
        const sub = exploring.querySelector(".explore-rabbit-sub");
        const note = exploring.querySelector(".curious-note");
        const readout = exploring.querySelector(".explore-active-readout");
        const topics = exploring.querySelectorAll(".explore-constellation > .rabbit-item");

        mark(eyebrow, "heading", 0);
        mark(heading, "heading", 15);
        mark(sub, "text", 75);
        mark(note, "text", 100);
        mark(readout, "text", 120);
        topics.forEach((chip, idx) => mark(chip, "visual", 145 + Math.min(idx * 55, 275)));
      }

      // 4. Questions Section (Intro + question items staggered)
      const questions = document.getElementById("questions");
      if (questions) {
        const intro = questions.querySelector(".questions-intro");
        const items = questions.querySelectorAll(".question-item");
        const postscript = questions.querySelector(".questions-postscript");

        mark(intro, "text", 75);
        items.forEach((item, idx) => mark(item, "text", 105 + Math.min(idx * 45, 220)));
        mark(postscript, "text", 160);
      }

      // 5. Contact Section (Form & contact links smoothly following heading)
      const contact = document.getElementById("contact");
      if (contact) {
        const formExt = contact.querySelector(".contact-form-extension");
        const line = contact.querySelector(".contact-line");
        const socials = contact.querySelector(".social-links");

        mark(formExt, "text", 95);
        mark(line, "text", 140);
        mark(socials, "text", 175);
      }
    };

    collectTargets();

    const targets = [...document.querySelectorAll("[data-reveal]")];

    const revealNode = (node) => {
      node.dataset.revealed = "true";
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          // Reveal when intersecting OR if already scrolled past above the fold
          if (entry.isIntersecting || entry.boundingClientRect.top < window.innerHeight) {
            revealNode(entry.target);
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.06, rootMargin: "0px 0px -4% 0px" }
    );

    targets.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.96) {
        revealNode(el);
      } else {
        observer.observe(el);
      }
    });

    // Re-scan if responsive layout toggles cinematic <-> mobile mode
    const mqCinematic = window.matchMedia("(min-width: 1025px)");
    let rescanFrame = 0;
    const onResizeMode = () => {
      if (rescanFrame) window.cancelAnimationFrame(rescanFrame);
      rescanFrame = window.requestAnimationFrame(() => {
        rescanFrame = 0;
        if (mqCinematic.matches) {
          document.querySelectorAll(".scroll-story.cinematic [data-reveal]").forEach((el) => {
            delete el.dataset.reveal;
            delete el.dataset.revealed;
            el.style.removeProperty("--reveal-delay");
          });
        } else {
          collectTargets();
          document.querySelectorAll("[data-reveal]:not([data-revealed])").forEach((el) => {
            const rect = el.getBoundingClientRect();
            if (rect.top < window.innerHeight * 0.96) {
              revealNode(el);
            } else {
              observer.observe(el);
            }
          });
        }
      });
    };
    mqCinematic.addEventListener("change", onResizeMode);

    return () => {
      if (rescanFrame) window.cancelAnimationFrame(rescanFrame);
      observer.disconnect();
      mqCinematic.removeEventListener("change", onResizeMode);
    };
  }, []);
}
