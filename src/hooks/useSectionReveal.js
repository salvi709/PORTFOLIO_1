import { useLayoutEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
gsap.registerPlugin(ScrollTrigger);
export default function useSectionReveal(ref, selector, refreshKey = null, options = {}) {
  const {
    baseDelay = 0.14,
    stagger = 0.055,
    maxDelay = 0.34,
    y = 18,
    duration = 0.65,
  } = options;

  useLayoutEffect(() => {
    if (!ref.current) return;
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      ref.current.querySelectorAll(selector).forEach((el, i) => gsap.from(el, {
        y,
        opacity: 0,
        duration,
        delay: Math.min(baseDelay + i * stagger, maxDelay),
        ease: "power3.out",
        ...(el.classList.contains("work-cover") ? { clipPath: "inset(0 0 14% 0)" } : {}),
        scrollTrigger: { trigger: el, start: "top 94%", once: true },
      }));
    });
    return () => mm.revert();
  }, [ref, selector, refreshKey, baseDelay, stagger, maxDelay, y, duration]);
}
