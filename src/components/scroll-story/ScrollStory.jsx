import React, { lazy, Suspense, useCallback, useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import SceneHero from "./EditorialHero";
import {
  addHeroMotion,
  videoProgress,
  HERO_END,
  HERO_OFFSET,
  LIGHT_THEME_END,
  GALLERY_START,
  GALLERY_DURATION,
  STORY_DURATION,
  PHASE_TIMES,
  PHASE_CUTOFFS,
} from "./heroMotion";
import SceneBuild from "./SceneBuild";
import SceneCreate from "./SceneCreate";
import SceneMerge from "./MarqueeMerge";

import ProjectVisual from "../common/ProjectVisual";
import SelectedWork from "../sections/SelectedWork";
import useMediaQuery from "../../hooks/useMediaQuery";
import { developmentProjects, videoProjects, galleryOrder } from "../../data/portfolioData";

const WorkDialog = lazy(() => import("../common/WorkDialog"));

gsap.registerPlugin(ScrollTrigger);
const SCRUB_QUERY = "(min-width: 1025px) and (prefers-reduced-motion: no-preference)";
const DURATION = STORY_DURATION;

export default function ScrollStory() {
  const root = useRef(null), stage = useRef(null), master = useRef(null);
  const wheelUpdate = useRef(null), wheelProgress = useRef(0), videoUpdate = useRef(null);
  const [selected, setSelected] = useState(null);
  const cinematic = useMediaQuery(SCRUB_QUERY);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const navigateGallery = useCallback((index = -1, smooth = true) => {
    const timeline = master.current;
    if (!timeline?.scrollTrigger) return;
    const progress = index < 0 ? 0 : (index + 1) / (galleryOrder.length + 0.3);
    const trigger = timeline.scrollTrigger;
    const targetY =
      trigger.start +
      ((trigger.end - trigger.start) * (HERO_OFFSET + GALLERY_START + progress * GALLERY_DURATION)) /
        DURATION +
      10;
    if (smooth) {
      window.scrollTo({ top: targetY, behavior: "smooth" });
    } else {
      trigger.scroll(targetY);
      ScrollTrigger.update();
    }
  }, []);

  useLayoutEffect(() => {
    const rootNode = root.current, stageNode = stage.current;
    let active = true, refreshFrame = 0;
    let lastTheme = "";
    const theme = (light) => {
      const next = light ? "light" : "dark";
      if (next !== lastTheme && document.documentElement.dataset.theme !== next) {
        lastTheme = next;
        document.documentElement.dataset.theme = next;
      } else {
        lastTheme = next;
      }
    };
    const context = gsap.context(() => {
      if (!cinematic) {
        const hero = rootNode.querySelector(".editorial-hero");
        if (!reduced) {
          const clock = { value: 0 };
          let prevFloating = "", prevOrbitTrigger = "", prevOrbitExit = "";
          const syncHero = () => {
            videoUpdate.current?.(videoProgress(clock.value));
            if (hero) {
              const floating = String(clock.value > 0.8 && clock.value < 4.9);
              const orbitTrigger = String(clock.value > 0.22 && clock.value < 4.9);
              const orbitExit = String(clock.value >= 4.9);
              if (floating !== prevFloating) { prevFloating = floating; hero.dataset.floating = floating; }
              if (orbitTrigger !== prevOrbitTrigger) { prevOrbitTrigger = orbitTrigger; hero.dataset.orbitTrigger = orbitTrigger; }
              if (orbitExit !== prevOrbitExit) { prevOrbitExit = orbitExit; hero.dataset.orbitExit = orbitExit; }
            }
            theme(clock.value < LIGHT_THEME_END);
          };
          const heroTimeline = gsap.timeline({
            defaults: { ease: "none" },
            onUpdate: syncHero,
            scrollTrigger: {
              id: "portrait-story",
              trigger: hero,
              start: "top top",
              end: () => `+=${Math.round(innerHeight * 4.4)}`,
              pin: true,
              scrub: 0.45,
              invalidateOnRefresh: true,
              onRefresh: syncHero,
            },
          });
          heroTimeline.to(clock, { value: HERO_END, duration: HERO_END }, 0);
          const underlay = document.getElementById("bg-underlay") || hero;
          addHeroMotion(heroTimeline, hero, underlay);

          // Mobile/tablet parallax depth on I BUILD & I CREATE without locking reading flow
          gsap.fromTo(
            ".scene-build .code-fragment",
            { y: 20 },
            {
              y: -14,
              ease: "none",
              scrollTrigger: { trigger: ".scene-build", start: "top bottom", end: "bottom top", scrub: true },
            }
          );
          gsap.fromTo(
            ".scene-create .mobile-story-art",
            { y: 18 },
            {
              y: -14,
              ease: "none",
              scrollTrigger: { trigger: ".scene-create", start: "top bottom", end: "bottom top", scrub: true },
            }
          );

          // Dedicated pinned scrub for BUILD x CREATE on mobile/tablet so a single flick never blows past it
          const mergeTimeline = gsap.timeline({
            defaults: { ease: "none" },
            scrollTrigger: {
              id: "mobile-merge-pin",
              trigger: ".scene-merge",
              start: "center center",
              end: () => `+=${Math.round(innerHeight * 1.65)}`,
              pin: true,
              pinSpacing: true,
              scrub: 0.45,
              anticipatePin: 1,
              invalidateOnRefresh: true,
            },
          });
          mergeTimeline
            .fromTo(".build-track", { xPercent: -22 }, { xPercent: 0, duration: 1 }, 0)
            .fromTo(".create-track", { xPercent: 0 }, { xPercent: -22, duration: 1 }, 0);
        } else {
          const syncTheme = (self) => theme(scrollY < self.end);
          ScrollTrigger.create({
            trigger: hero,
            start: "top top",
            end: () => hero.getBoundingClientRect().top + scrollY + hero.clientHeight,
            onUpdate: syncTheme,
            onRefresh: syncTheme,
          });
        }
        return;
      }

      const gallery = stageNode.querySelector(".selected-work");
      const heroEl = rootNode.querySelector(".editorial-hero");
      const scenes = [...stageNode.querySelectorAll(".scene")];
      const bridgeButtons = [...stageNode.querySelectorAll(".bridge-open")];
      const clock = { value: 0 };
      let previousPhase = "", previousReady = null;
      let prevFloating = "", prevOrbitTrigger = "", prevOrbitExit = "";
      const sync = () => {
        const elapsed = master.current?.time() || 0;
        const time = elapsed - HERO_OFFSET;
        videoUpdate.current?.(videoProgress(elapsed));
        if (heroEl) {
          const floating = String(elapsed > 0.8 && elapsed < 4.9);
          const orbitTrigger = String(elapsed > 0.22 && elapsed < 4.9);
          const orbitExit = String(elapsed >= 4.9);
          if (floating !== prevFloating) { prevFloating = floating; heroEl.dataset.floating = floating; }
          if (orbitTrigger !== prevOrbitTrigger) { prevOrbitTrigger = orbitTrigger; heroEl.dataset.orbitTrigger = orbitTrigger; }
          if (orbitExit !== prevOrbitExit) { prevOrbitExit = orbitExit; heroEl.dataset.orbitExit = orbitExit; }
        }
        theme(elapsed < LIGHT_THEME_END);
        wheelProgress.current = clock.value;
        wheelUpdate.current?.(clock.value);
        const phase =
          time < PHASE_CUTOFFS.buildStart
            ? "hero"
            : time < PHASE_CUTOFFS.createStart
            ? "build"
            : time < PHASE_CUTOFFS.mergeStart
            ? "create"
            : time < PHASE_CUTOFFS.galleryStart
            ? "merge"
            : "gallery";
        if (phase !== previousPhase) {
          previousPhase = phase;
          stageNode.dataset.phase = phase;
          const selectedIndex = ["hero", "build", "create", "merge"].indexOf(phase);
          scenes.forEach((el, i) => {
            el.inert = i !== selectedIndex;
            el.setAttribute("aria-hidden", String(i !== selectedIndex));
          });
          gallery.inert = phase !== "gallery";
          gallery.setAttribute("aria-hidden", String(phase !== "gallery"));
        }
        const ready = time >= 22.3 && time < 23.2;
        if (previousReady !== ready) {
          previousReady = ready;
          stageNode.classList.toggle("gallery-ready", ready);
          bridgeButtons.forEach((el) => {
            el.tabIndex = ready ? 0 : -1;
            el.inert = !ready;
            el.setAttribute("aria-hidden", String(!ready));
          });
        }
      };

      const timeline = gsap.timeline({
        defaults: { ease: "none" },
        onUpdate: sync,
        scrollTrigger: {
          id: "portfolio-story",
          trigger: rootNode,
          pin: stageNode,
          start: "top top",
          scrub: 0.4,
          invalidateOnRefresh: true,
          // Preserves px/unit across Hero & Wheel while allocating expanded distance to Build/Create/Merge.
          end: () => {
            const reading = [
              ...document.querySelectorAll(".portfolio-section:not([data-story-extra]),.site-footer"),
            ].reduce(
              (sum, el) =>
                sum +
                el.offsetHeight -
                [...el.querySelectorAll("[data-story-extra]")].reduce(
                  (extra, node) => extra + node.offsetHeight,
                  0
                ),
              0
            );
            return `+=${((Math.max(innerHeight * 2, reading - innerHeight) + innerHeight * 1.5) * DURATION) / 12.4}`;
          },
          onRefresh: () => {
            sync();
          },
        },
      });
      master.current = timeline;

      const story = gsap.timeline({ defaults: { ease: "none" } });
      const underlay = document.getElementById("bg-underlay") || stageNode;
      addHeroMotion(timeline, rootNode, underlay);
      story
        .addLabel("hero", 0)
        .addLabel("build", PHASE_TIMES.build)
        .addLabel("transform", 6.4)
        .addLabel("create", PHASE_TIMES.create)
        .addLabel("converge", PHASE_TIMES.merge)
        .addLabel("connect", 22.1)
        .addLabel("gallery", GALLERY_START);

      gsap.set(
        ".scene-build,.scene-create,.scene-merge,.story-frame,.echo-frame,.edit-tracks,.film-layer,.gallery-cue,.embedded-work",
        { autoAlpha: 0 }
      );
      const portrait = () => innerWidth < 1000 && innerHeight > innerWidth * 0.85;
      const frameTarget = (index) => {
        const wheel = stageNode.querySelector(".works-wheel");
        const rect = wheel?.getBoundingClientRect(), origin = stageNode.getBoundingClientRect();
        const radius = Number(wheel?.dataset.ringRadius),
          width = Number(wheel?.dataset.ringWidth),
          height = Number(wheel?.dataset.ringHeight);
        const angle = (index * Math.PI * 2) / galleryOrder.length;
        return rect && width
          ? {
              left: rect.left - origin.left + rect.width / 2 + Math.sin(angle) * radius - width / 2,
              top: rect.top - origin.top + rect.height / 2 - Math.cos(angle) * radius - height / 2,
              width,
              height,
            }
          : { left: innerWidth * 0.4, top: innerHeight * 0.35, width: innerWidth * 0.18, height: innerHeight * 0.14 };
      };

      story
        // Chapter 1: I BUILD (0.80 -> 7.60) — unhurried reveal + subtle living dwell
        .fromTo(
          ".scene-build",
          { clipPath: "inset(0 0 100% 0)" },
          { autoAlpha: 1, clipPath: "inset(0 0 0% 0)", duration: 0.95 },
          0.8
        )
        .from(".scene-build h2", { x: -38, duration: 0.8 }, 1.1)
        .fromTo(
          ".story-frame",
          { xPercent: 16, scale: 0.85, rotation: 3, clipPath: "inset(0 0 100% 0)" },
          { xPercent: 0, scale: 1, rotation: -2, autoAlpha: 1, clipPath: "inset(0 0 0% 0)", duration: 1.2 },
          1.0
        )
        .from(".browser-chrome", { y: -28, duration: 0.65 }, 1.25)
        .from(".story-frame .phone", { y: 60, rotation: 9, opacity: 0, duration: 1.0 }, 1.55)
        .from(".story-frame .balance,.story-frame .expense", { y: 18, opacity: 0, stagger: 0.12, duration: 0.7 }, 1.8)
        .fromTo(".code-fragment", { y: 35, x: -25, autoAlpha: 0 }, { y: 0, x: 0, autoAlpha: 1, duration: 0.8 }, 1.1)
        // Subtle parallax float during extended I BUILD dwell (2.45 -> 6.25)
        .to(".story-frame", { y: -14, duration: 1.9, ease: "sine.inOut" }, 2.45)
        .to(".story-frame", { y: 0, duration: 1.9, ease: "sine.inOut" }, 4.35)
        .to(".code-fragment", { y: -10, x: 8, duration: 1.9, ease: "sine.inOut" }, 2.45)
        .to(".code-fragment", { y: 0, x: 0, duration: 1.9, ease: "sine.inOut" }, 4.35)
        // Morph into Chapter 2: I CREATE (6.40 -> 14.60)
        .to(".code-fragment", { y: 65, x: 50, autoAlpha: 0, clipPath: "inset(0 0 100% 0)", duration: 0.85 }, 6.4)
        .to(".scene-build", { clipPath: "inset(0 100% 0 0)", autoAlpha: 0, duration: 0.9 }, 6.45)
        .to(
          ".story-frame",
          {
            left: "7%",
            top: () => (portrait() ? "43%" : "29%"),
            width: () => (portrait() ? "70%" : "48%"),
            height: () => `${(stageNode.clientWidth * (portrait() ? 0.7 : 0.48) * 9) / 16}px`,
            rotation: 0,
            duration: 1.45,
          },
          6.4
        )
        .to(".browser-chrome", { y: -28, autoAlpha: 0, duration: 0.65 }, 6.65)
        .to(".browser-layer", { autoAlpha: 0, scale: 1.08, clipPath: "inset(12% 0 12% 0)", duration: 0.85 }, 6.85)
        .fromTo(".film-layer", { clipPath: "inset(50% 0 50% 0)" }, { autoAlpha: 1, clipPath: "inset(0% 0 0% 0)", duration: 0.95 }, 7.0)
        .fromTo(".scene-create", { clipPath: "inset(0 0 0 100%)" }, { autoAlpha: 1, clipPath: "inset(0 0 0 0)", duration: 0.9 }, 7.2)
        .fromTo(".edit-tracks", { y: -18, clipPath: "inset(0 0 100% 0)" }, { y: 0, autoAlpha: 1, clipPath: "inset(0 0 0% 0)", duration: 0.85 }, 7.45)
        .from(".edit-tracks i", { scaleX: 0.25, transformOrigin: "left center", stagger: 0.16, duration: 0.8 }, 7.65)
        // Extended 5.2-unit timeline playhead scrub across I CREATE
        .fromTo(".playhead", { left: "8%" }, { left: "92%", ease: "none", duration: 5.2 }, 8.2)
        // Morph into Chapter 3: BUILD x CREATE (13.60 -> 23.20)
        .to(".scene-create", { autoAlpha: 0, y: -24, duration: 0.9 }, 13.6)
        .to(".edit-tracks", { y: -10, scaleY: 0.3, autoAlpha: 0, duration: 0.85 }, 13.6)
        .to(".story-frame", { left: "54%", top: "51%", width: "34%", height: "29%", rotation: 4, duration: 1.35 }, 13.65)
        .fromTo(".echo-frame", { xPercent: -75, rotation: -7 }, { xPercent: 0, autoAlpha: 1, rotation: -4, duration: 1.35 }, 13.65)
        .to(".scene-merge", { autoAlpha: 1, duration: 0.75 }, 13.85)
        .to(".story-frame,.echo-frame", { opacity: 0.14, duration: 0.75 }, 14.1)
        .to(".story-frame,.echo-frame", { opacity: 1, duration: 0.75 }, 21.95)
        // Substantially extended 8.2-unit opposing marquee scrub for deliberate reading pace
        .from(".merge-build", { x: -100, opacity: 0, duration: 1.0 }, 13.9)
        .fromTo(".build-track", { xPercent: -22 }, { xPercent: 0, duration: 8.2 }, 13.9)
        .from(".merge-create", { x: 100, opacity: 0, duration: 1.0 }, 13.9)
        .to(".create-track", { xPercent: -22, duration: 8.2 }, 13.9)
        .from(".merge-cross", { scale: 0.65, opacity: 0, duration: 0.75 }, 14.7)
        .from(".merge-line", { clipPath: "inset(0 0 100% 0)", y: 10, duration: 0.9 }, 14.85)
        // Chapter 3 exit into Selected Work wheel (22.10 -> 24.35)
        .to(".scene-merge", { y: -55, scale: 0.88, autoAlpha: 0, duration: 0.95 }, 22.1)
        .to(".gallery-cue", { autoAlpha: 1, duration: 0.55 }, 22.25)
        .to(".gallery-cue", { autoAlpha: 0, y: -18, duration: 0.5 }, 23.2)
        .to(
          ".echo-frame",
          {
            left: () => frameTarget(0).left,
            top: () => frameTarget(0).top,
            width: () => frameTarget(0).width,
            height: () => frameTarget(0).height,
            rotation: 0,
            duration: 1.45,
          },
          22.35
        )
        .to(
          ".story-frame",
          {
            left: () => frameTarget(1).left,
            top: () => frameTarget(1).top,
            width: () => frameTarget(1).width,
            height: () => frameTarget(1).height,
            rotation: 360 / galleryOrder.length,
            duration: 1.45,
          },
          22.35
        )
        .to(".embedded-work", { autoAlpha: 1, duration: 0.85 }, 23.3)
        .to(".story-frame,.echo-frame", { autoAlpha: 0, duration: 0.35 }, 23.85)
        .fromTo(clock, { value: 0 }, { value: 1, ease: "none", duration: GALLERY_DURATION }, GALLERY_START);

      timeline.add(story, HERO_OFFSET);
      timeline.to(".story-progress", { scaleX: 1, ease: "none", duration: DURATION }, 0);
      sync();
    }, root);

    const onWorkLink = (e) => {
      const link = e.target.closest('a[href="#work"]');
      if (!cinematic || e.defaultPrevented || !link) return;
      if (link.closest(".portfolio-floating-header")) return;
      e.preventDefault();
      navigateGallery();
    };

    document.addEventListener("click", onWorkLink);
    const refresh = () => {
      refreshFrame = 0;
      if (active) {
        ScrollTrigger.refresh();
        if (location.hash === "#work" && cinematic && scrollY < 2) navigateGallery();
      }
    };
    const scheduleRefresh = () => {
      if (active && !refreshFrame) refreshFrame = requestAnimationFrame(refresh);
    };
    document.fonts.ready.then(() => {
      if (active) scheduleRefresh();
    });
    rootNode.addEventListener("load", scheduleRefresh, true);
    rootNode.addEventListener("loadedmetadata", scheduleRefresh, true);
    return () => {
      active = false;
      cancelAnimationFrame(refreshFrame);
      document.removeEventListener("click", onWorkLink);
      rootNode.removeEventListener("load", scheduleRefresh, true);
      rootNode.removeEventListener("loadedmetadata", scheduleRefresh, true);
      context.revert();
      master.current = null;
      delete document.documentElement.dataset.theme;
      const heroEl = rootNode.querySelector(".editorial-hero");
      if (heroEl) {
        delete heroEl.dataset.orbitTrigger;
        delete heroEl.dataset.orbitExit;
      }
      rootNode.querySelectorAll("[inert],[aria-hidden]").forEach((el) => {
        if (el.classList.contains("scene") || el.classList.contains("selected-work")) {
          el.inert = false;
          el.removeAttribute("aria-hidden");
        }
      });
    };
  }, [cinematic, reduced, navigateGallery]);

  return (
    <>
      <div id="hero" ref={root} className={`scroll-story ${cinematic ? "cinematic" : ""}`}>
        <div className="story-stage" ref={stage}>
          <SceneHero videoController={videoUpdate} />
          <SceneBuild />
          <SceneCreate />
          <SceneMerge />

          <div className="story-frame">
            <button
              className="bridge-open"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => setSelected({ type: "video", data: videoProjects[0] })}
            >
              <span>
                Cinematic Edit <b>Explore ↗</b>
              </span>
            </button>
            <div className="browser-layer" aria-hidden="true">
              <div className="browser-chrome">
                <i />
                <i />
                <i />
                <span>splitzy / a small idea, made real</span>
              </div>
              <ProjectVisual project={developmentProjects[0]} decorative />
            </div>
            <div className="film-layer" aria-hidden="true">
              <ProjectVisual project={videoProjects[0]} decorative />
            </div>
          </div>

          <div className="edit-tracks" aria-hidden="true">
            <div className="ruler">
              00:00 <span>00:08</span>
              <span>00:16</span>
              <span>00:24</span>
            </div>
            <div>
              <b>V1</b>
              <i>01 — THE ARRIVAL</i>
              <i>02 — THE MOMENT</i>
            </div>
            <div>
              <b>V2</b>
              <i>TITLE / AFTER HOURS</i>
            </div>
            <div>
              <b>A1</b>
              <i className="audio-track">∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿</i>
            </div>
            <span className="playhead" />
          </div>

          <div className="echo-frame">
            <ProjectVisual project={developmentProjects[0]} decorative />
            <button
              className="bridge-open"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => setSelected({ type: "dev", data: developmentProjects[0] })}
            >
              <span>
                Splitzy <b>View project ↗</b>
              </span>
            </button>
          </div>

          <div className="gallery-cue">
            <p className="eyebrow">04 / THE IDEAS BECOME THE WORK</p>
            <p>
              SELECTED <em className="vice-gradient-text">WORK</em>
            </p>
            <a className="text-link" href="#work">
              Explore the collection <span>↓</span>
            </a>
          </div>

          <div className="story-progress" aria-hidden="true" />
          {cinematic && (
            <SelectedWork
              embedded
              controller={wheelUpdate}
              progressSource={wheelProgress}
              onNavigate={navigateGallery}
            />
          )}
        </div>

        {selected && (
          <Suspense fallback={null}>
            <WorkDialog item={selected} onClose={() => setSelected(null)} onSelectNext={setSelected} />
          </Suspense>
        )}
      </div>
      {!cinematic && <SelectedWork />}
    </>
  );
}
