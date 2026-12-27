import React, { useEffect, useLayoutEffect, useRef, useState, useMemo, useCallback } from "react";
import { LiquidNavbar } from "@/components/ui/liquid-glass-navbar";
import {
  Home,
  Hammer,
  Scissors,
  Briefcase,
  Sparkles,
  User,
  Wrench,
  GitBranch,
  Search,
  HelpCircle,
  Mail,
  X,
} from "lucide-react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import useMediaQuery from "@/hooks/useMediaQuery";
import {
  HERO_OFFSET,
  GALLERY_START,
  STORY_DURATION,
  PHASE_TIMES,
  PHASE_CUTOFFS,
} from "../scroll-story/heroMotion";

// IDs that live outside the 3 permanent primary navbar items
const SECONDARY_GROUP_IDS = ["work", "services", "about", "skills", "github", "exploring", "questions", "contact"];
const TRACKED_SECTION_IDS = ["contact", "questions", "exploring", "github", "skills", "about", "services", "work", "create", "build"];

// ─── Three permanent primary nav items ───────────────────────────────────────
const PRIMARY_LINKS = [
  { id: "hero",   label: "Home",     icon: <Home     size={15} strokeWidth={1.8} />, fx: "glow" },
  { id: "build",  label: "I BUILD",  icon: <Hammer   size={15} strokeWidth={1.8} />, fx: "pop"  },
  { id: "create", label: "I CREATE", icon: <Scissors size={15} strokeWidth={1.8} />, fx: "wave" },
];

// ─── All other existing portfolio sections (shown in dynamic pill & menu) ───
const SECONDARY_LINKS = [
  { id: "work",      label: "Work",             icon: Briefcase  },
  { id: "services",  label: "Services",         icon: Sparkles   },
  { id: "about",     label: "Behind the Scene", icon: User       },
  { id: "skills",    label: "Toolkit",          icon: Wrench     },
  { id: "github",    label: "GitHub",           icon: GitBranch  },
  { id: "exploring", label: "Rabbit Holes",     icon: Search     },
  { id: "questions", label: "Q&A",              icon: HelpCircle },
  { id: "contact",   label: "Contact",          icon: Mail, suffix: "↗" },
];

const ALL_NAV_LINKS = [...PRIMARY_LINKS, ...SECONDARY_LINKS];

// ─── Component ───────────────────────────────────────────────────────────────
export default function Navbar() {
  const [activeId, setActiveId] = useState("hero");
  const [accentMix, setAccentMix] = useState(0);
  const [tone, setTone] = useState("dark");
  const [moreOpen, setMoreOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isMobile = useMediaQuery("(max-width: 820px)");

  const progressRef = useRef(null);
  const pillRowRef = useRef(null);
  const mobileBarRef = useRef(null);
  const moreRef = useRef(null);
  const menuBtnRef = useRef(null);
  const dropdownItemRefs = useRef([]);
  const navLockRef = useRef(false);
  const navTimeoutRef = useRef(null);
  const mobileNavRafRef = useRef(0);
  const frameRef = useRef(0);
  const lastQuantizedMixRef = useRef(0);
  const toneRef = useRef("dark");
  const activeIdRef = useRef("hero");

  // ── Scroll & active-state detection ─────────────────────────────────────
  useEffect(() => {
    const elCache = new Map();
    const getSectionEl = (id) => {
      let el = elCache.get(id);
      if (!el || !el.isConnected) {
        el = document.getElementById(id);
        if (el) elCache.set(id, el);
      }
      return el;
    };
    const getTop = (id) => {
      const el = getSectionEl(id);
      return el ? el.getBoundingClientRect().top : Infinity;
    };

    const update = () => {
      frameRef.current = 0;
      const y = window.scrollY;
      const vh = window.innerHeight;
      const docHeight = document.documentElement.scrollHeight;
      const max = docHeight - vh;

      // Progress bar
      if (progressRef.current) {
        progressRef.current.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
      }

      // Theme tone
      const nextTone = document.documentElement.dataset.theme === "light" ? "light" : "dark";
      if (toneRef.current !== nextTone) {
        toneRef.current = nextTone;
        setTone(nextTone);
      }

      // Monochrome→neon pink-purple transition (smooth DOM CSS var + quantized WebGL prop)
      const storyTrigger = ScrollTrigger.getById("portfolio-story");
      const dist = storyTrigger ? Math.min((storyTrigger.end - storyTrigger.start) * 0.25, 1400) : Math.max(300, vh * 0.5);
      const rawMix = Math.min(1, Math.max(0, y / dist));
      const mixStr = rawMix.toFixed(3);
      if (pillRowRef.current && pillRowRef.current.dataset.lastMix !== mixStr) {
        pillRowRef.current.dataset.lastMix = mixStr;
        pillRowRef.current.style.setProperty("--accent-mix", mixStr);
      }

      const quantizedMix = Math.round(rawMix * 25) / 25;
      if (lastQuantizedMixRef.current !== quantizedMix) {
        lastQuantizedMixRef.current = quantizedMix;
        setAccentMix(quantizedMix);
      }

      if (navLockRef.current) return;

      let current = "hero";

      if (y + vh >= docHeight - 60) {
        current = "contact";
      } else if (y < 80) {
        current = "hero";
      } else {
        const threshold = vh * 0.38;
        if (getTop("contact") <= threshold) {
          current = "contact";
        } else if (getTop("questions") <= threshold) {
          current = "questions";
        } else if (getTop("exploring") <= threshold) {
          current = "exploring";
        } else if (getTop("github") <= threshold) {
          current = "github";
        } else if (getTop("skills") <= threshold) {
          current = "skills";
        } else if (getTop("about") <= threshold) {
          current = "about";
        } else if (getTop("services") <= threshold) {
          current = "services";
        } else if (!storyTrigger) {
          if (getTop("work") <= threshold) current = "work";
          else if (getTop("create") <= threshold) current = "create";
          else if (getTop("build") <= threshold) current = "build";
          else current = "hero";
        } else {
          const elapsed = ((y - storyTrigger.start) / (storyTrigger.end - storyTrigger.start)) * STORY_DURATION;
          const time = elapsed - HERO_OFFSET;
          if (time >= PHASE_CUTOFFS.galleryStart) {
            current = "work";
          } else if (time >= PHASE_CUTOFFS.createStart) {
            current = "create";
          } else if (time >= PHASE_CUTOFFS.buildStart) {
            current = "build";
          } else {
            current = "hero";
          }
        }
      }

      if (activeIdRef.current !== current) {
        activeIdRef.current = current;
        setActiveId(current);
      }
    };

    const onScroll = () => {
      if (!frameRef.current) frameRef.current = requestAnimationFrame(update);
    };

    // Warm section cache once
    TRACKED_SECTION_IDS.forEach(getSectionEl);
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });

    const themeObserver = new MutationObserver(() => {
      const nextTone = document.documentElement.dataset.theme === "light" ? "light" : "dark";
      if (toneRef.current !== nextTone) {
        toneRef.current = nextTone;
        setTone(nextTone);
      }
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    return () => {
      cancelAnimationFrame(frameRef.current);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      themeObserver.disconnect();
      if (navTimeoutRef.current) clearTimeout(navTimeoutRef.current);
      if (mobileNavRafRef.current) cancelAnimationFrame(mobileNavRafRef.current);
    };
  }, []);

  // ── Close dropdown & mobile menu on Escape ──────────────────────────────
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (moreOpen) {
          setMoreOpen(false);
          menuBtnRef.current?.focus();
        }
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  // ── Focus active item when desktop hamburger dropdown opens ──────────────
  useEffect(() => {
    if (!moreOpen) return;
    const raf = requestAnimationFrame(() => {
      const idx = ALL_NAV_LINKS.findIndex((l) => l.id === activeIdRef.current);
      const target = dropdownItemRefs.current[idx >= 0 ? idx : 0];
      target?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [moreOpen]);

  // ── Close desktop dropdown on outside click ──────────────────────────────
  useEffect(() => {
    if (!moreOpen) return;
    const onMouseDown = (e) => {
      if (!moreRef.current?.contains(e.target)) setMoreOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [moreOpen]);

  // ── Reset incompatible open menu state when switching desktop <-> mobile ──
  useEffect(() => {
    if (isMobile) setMoreOpen(false);
    else setMobileMenuOpen(false);
  }, [isMobile]);

  // ── Lock body scroll only while mobile menu is open without clobbering other locks ──
  useLayoutEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  // ── Navigation handler ───────────────────────────────────────────────────
  const handleNavigate = useCallback((id, e) => {
    if (e?.preventDefault) e.preventDefault();
    const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    const navOffset = window.innerWidth <= 820 ? 65 : 75;

    if (id === "contact") {
      const contactEl = document.getElementById("contact");
      if (!contactEl) return;

      const headingEl = contactEl.querySelector(".section-heading") || contactEl;
      const headerBottom = pillRowRef.current?.getBoundingClientRect().bottom || 0;
      const clearance = headerBottom > 0 ? Math.ceil(headerBottom + 24) : navOffset;
      const maxScroll = Math.max(
        0,
        (document.scrollingElement || document.documentElement).scrollHeight - window.innerHeight
      );
      const targetY = Math.max(
        0,
        Math.min(maxScroll, headingEl.getBoundingClientRect().top + window.scrollY - clearance)
      );

      const contactRect = contactEl.getBoundingClientRect();
      const alreadyAtContact =
        Math.abs(window.scrollY - targetY) <= 48 ||
        (activeIdRef.current === "contact" &&
          contactRect.top <= clearance + 80 &&
          contactRect.bottom >= Math.min(window.innerHeight * 0.45, 320));

      activeIdRef.current = "contact";
      setActiveId("contact");

      if (alreadyAtContact) {
        if (window.location.hash !== "#contact") {
          history.replaceState(null, "", "#contact");
        }
        return;
      }

      navLockRef.current = true;
      if (navTimeoutRef.current) clearTimeout(navTimeoutRef.current);
      navTimeoutRef.current = setTimeout(() => {
        navLockRef.current = false;
      }, 1500);
      window.scrollTo({ top: targetY, behavior });
      if (window.location.hash !== "#contact") {
        history.pushState(null, "", "#contact");
      }
      return;
    }

    activeIdRef.current = id;
    setActiveId(id);

    navLockRef.current = true;
    if (navTimeoutRef.current) clearTimeout(navTimeoutRef.current);
    navTimeoutRef.current = setTimeout(() => {
      navLockRef.current = false;
    }, 1200);

    if (id === "hero") {
      window.scrollTo({ top: 0, behavior });
      history.pushState(null, "", "#hero");
      return;
    }

    const storyTrigger = ScrollTrigger.getById("portfolio-story");

    // ScrollStory phases when cinematic is active (desktop >= 1025px)
    if (storyTrigger) {
      if (id === "build" || id === "create") {
        const timeOffset = PHASE_TIMES[id];
        if (timeOffset !== undefined) {
          const frac = (HERO_OFFSET + timeOffset) / STORY_DURATION;
          const targetY = storyTrigger.start + (storyTrigger.end - storyTrigger.start) * frac;
          window.scrollTo({ top: targetY, behavior: "smooth" });
          history.pushState(null, "", `#${id}`);
          return;
        }
      }

      if (id === "work") {
        const frac = (HERO_OFFSET + GALLERY_START) / STORY_DURATION;
        const targetY = storyTrigger.start + (storyTrigger.end - storyTrigger.start) * frac + 10;
        window.scrollTo({ top: targetY, behavior: "smooth" });
        history.pushState(null, "", "#work");
        return;
      }

      if (id === "services") {
        // Services section begins immediately when portfolio-story unpins
        const targetY = storyTrigger.end;
        window.scrollTo({ top: targetY, behavior: "smooth" });
        history.pushState(null, "", "#services");
        return;
      }
    }

    const dwellTrigger = ScrollTrigger.getById(`watch-dwell-${id}`);
    if (dwellTrigger) {
      const topOffset = Math.max(0, dwellTrigger.start - navOffset);
      window.scrollTo({ top: topOffset, behavior: "smooth" });
      history.pushState(null, "", `#${id}`);
      return;
    }

    // Default DOM section lookup
    const target = document.getElementById(id);
    if (target) {
      const topOffset = Math.max(0, target.getBoundingClientRect().top + window.scrollY - navOffset);
      window.scrollTo({ top: topOffset, behavior: "smooth" });
      history.pushState(null, "", `#${id}`);
    }
  }, []);

  const handleLiquidChange = useCallback(
    (idx) => {
      const target = PRIMARY_LINKS[idx];
      if (target) handleNavigate(target.id);
    },
    [handleNavigate]
  );

  // ── Build navItems for LiquidNavbar ─────────────────────────────────────
  const navItems = useMemo(
    () =>
      PRIMARY_LINKS.map((link) => ({
        label: link.label,
        icon: link.icon,
        suffix: link.suffix,
        fx: link.fx,
        href: `#${link.id}`,
        onClick: (e) => handleNavigate(link.id, e),
      })),
    [handleNavigate]
  );

  // Active index for LiquidNavbar (−1 → no bubble on primary items when in a non-primary section)
  const isSecondaryActive = SECONDARY_GROUP_IDS.includes(activeId);
  const activeIndex = isSecondaryActive
    ? -1
    : Math.max(0, PRIMARY_LINKS.findIndex((l) => l.id === activeId));

  const secondaryActiveMeta = isSecondaryActive
    ? SECONDARY_LINKS.find((l) => l.id === activeId) || null
    : null;

  const handleDropdownKeyDown = useCallback((e) => {
    const items = dropdownItemRefs.current.filter(Boolean);
    if (!items.length) return;
    const currentIndex = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  }, []);

  const wrapperStyle = useMemo(() => ({ "--accent-mix": accentMix }), [accentMix]);

  return (
    <header className="portfolio-floating-header" role="banner">
      <div className="page-progress" ref={progressRef} aria-hidden="true" />

      {/* ── Unified Minimal Floating Navbar: Home | I BUILD | I CREATE | [Active Section] | [Hamburger] ── */}
      <div
        ref={(el) => {
          pillRowRef.current = el;
          mobileBarRef.current = el;
        }}
        className="nav-pill-row"
        style={wrapperStyle}
      >
        {/* Main LiquidNavbar pill (3 permanent primary items: Home, I BUILD, I CREATE) */}
        <LiquidNavbar
          items={navItems}
          active={activeIndex}
          onChange={handleLiquidChange}
          tone={tone}
          accentProgress={accentMix}
          sound={false}
        />

        {/* Dynamic current-section pill (shown ONLY when viewing a non-primary section) */}
        {secondaryActiveMeta && (
          <button
            type="button"
            key={secondaryActiveMeta.id}
            className="nav-context-pill"
            data-tone={tone}
            aria-current="location"
            onClick={(e) => handleNavigate(secondaryActiveMeta.id, e)}
          >
            <span className="nav-context-dot" aria-hidden="true" />
            <span className="nav-context-label">{secondaryActiveMeta.label}</span>
          </button>
        )}

        {/* Separate 3-line hamburger button + full-portfolio menu */}
        <div className="nav-more-wrapper" ref={moreRef}>
          <button
            ref={menuBtnRef}
            className={`nav-hamburger-btn${isMobile ? " nav-hamburger-btn--mobile" : ""}${(isMobile ? mobileMenuOpen : moreOpen) ? " nav-hamburger-btn--open" : ""}${isSecondaryActive ? " nav-hamburger-btn--active" : ""}`}
            data-tone={tone}
            onClick={() => {
              if (isMobile) setMobileMenuOpen((o) => !o);
              else setMoreOpen((o) => !o);
            }}
            aria-label={(isMobile ? mobileMenuOpen : moreOpen) ? "Close all sections menu" : "Open all sections menu"}
            aria-expanded={isMobile ? mobileMenuOpen : moreOpen}
            aria-haspopup="menu"
            aria-controls={isMobile ? undefined : "nav-all-sections-menu"}
            type="button"
          >
            <span className="nav-hamburger-lines" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </button>

          {!isMobile && moreOpen && (
            <div
              id="nav-all-sections-menu"
              className="nav-more-dropdown"
              data-tone={tone}
              role="menu"
              aria-label="All portfolio sections"
              onKeyDown={handleDropdownKeyDown}
            >
              {PRIMARY_LINKS.map((link, idx) => {
                const isActive = activeId === link.id;
                return (
                  <button
                    key={link.id}
                    ref={(el) => {
                      dropdownItemRefs.current[idx] = el;
                    }}
                    className={`nav-dropdown-item${isActive ? " nav-dropdown-item--active" : ""}`}
                    onClick={() => {
                      handleNavigate(link.id);
                      setMoreOpen(false);
                    }}
                    role="menuitem"
                    aria-current={isActive ? "page" : undefined}
                    type="button"
                  >
                    <span className="nav-dropdown-icon" aria-hidden="true">{link.icon}</span>
                    <span>{link.label}</span>
                    {isActive && <span className="nav-dropdown-dot" aria-hidden="true" />}
                  </button>
                );
              })}

              <div className="nav-dropdown-divider" role="separator" aria-hidden="true" />

              {SECONDARY_LINKS.map((link, sIdx) => {
                const Icon = link.icon;
                const isActive = activeId === link.id;
                return (
                  <button
                    key={link.id}
                    ref={(el) => {
                      dropdownItemRefs.current[PRIMARY_LINKS.length + sIdx] = el;
                    }}
                    className={`nav-dropdown-item${isActive ? " nav-dropdown-item--active" : ""}`}
                    onClick={() => {
                      handleNavigate(link.id);
                      setMoreOpen(false);
                    }}
                    role="menuitem"
                    aria-current={isActive ? "page" : undefined}
                    type="button"
                  >
                    <span className="nav-dropdown-icon" aria-hidden="true">
                      <Icon size={14} strokeWidth={1.8} />
                    </span>
                    <span>{link.label}</span>
                    {link.suffix && <span className="nav-dropdown-suffix">{link.suffix}</span>}
                    {isActive && !link.suffix && <span className="nav-dropdown-dot" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ── Always-visible Floating Top-Right CONTACT Pill ── */}
      <a
        href="#contact"
        className={`nav-floating-contact-btn${activeId === "contact" ? " nav-floating-contact-btn--active" : ""}`}
        data-tone={tone}
        style={wrapperStyle}
        aria-current={activeId === "contact" ? "location" : undefined}
        aria-label="Jump to Contact section"
        onClick={(e) => handleNavigate("contact", e)}
      >
        <Mail size={13} strokeWidth={2} className="nav-floating-contact-icon" aria-hidden="true" />
        <span>CONTACT</span>
        <span className="nav-floating-contact-arrow" aria-hidden="true">↗</span>
      </a>

      {/* ── Mobile Full Menu Overlay Drawer ── */}
      {mobileMenuOpen && (
        <div
          className="mobile-drawer-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation Menu"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="mobile-drawer-sheet" style={wrapperStyle}>
            <div className="mobile-drawer-header">
              <div className="mobile-drawer-title">
                <span className="mobile-monogram">s<span>·</span>s</span>
                <span>Sarthak Salvi · Portfolio</span>
              </div>
              <button
                type="button"
                className="mobile-drawer-close"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
              >
                <X size={18} strokeWidth={2} />
              </button>
            </div>

            <div className="mobile-drawer-content">
              {/* Primary Navigation Group */}
              <div className="mobile-drawer-group">
                <span className="mobile-drawer-group-label">STORY & ESSENTIALS</span>
                <div className="mobile-drawer-links">
                  {PRIMARY_LINKS.map((link) => {
                    const isActive = activeId === link.id;
                    return (
                      <button
                        key={link.id}
                        type="button"
                        className={`mobile-drawer-item${isActive ? " mobile-drawer-item--active" : ""}`}
                        onClick={(e) => {
                          e.preventDefault();
                          setMobileMenuOpen(false);
                          if (mobileNavRafRef.current) cancelAnimationFrame(mobileNavRafRef.current);
                          mobileNavRafRef.current = requestAnimationFrame(() => {
                            mobileNavRafRef.current = 0;
                            handleNavigate(link.id);
                          });
                        }}
                      >
                        <span className="mobile-drawer-item-icon">{link.icon}</span>
                        <span className="mobile-drawer-item-label">{link.label}</span>
                        {isActive && <span className="mobile-drawer-indicator" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Exploration & Contact Group */}
              <div className="mobile-drawer-group">
                <span className="mobile-drawer-group-label">MORE EXPLORATION</span>
                <div className="mobile-drawer-links">
                  {SECONDARY_LINKS.map((link) => {
                    const Icon = link.icon;
                    const isActive = activeId === link.id;
                    return (
                      <button
                        key={link.id}
                        type="button"
                        className={`mobile-drawer-item${isActive ? " mobile-drawer-item--active" : ""}`}
                        onClick={(e) => {
                          e.preventDefault();
                          setMobileMenuOpen(false);
                          if (mobileNavRafRef.current) cancelAnimationFrame(mobileNavRafRef.current);
                          mobileNavRafRef.current = requestAnimationFrame(() => {
                            mobileNavRafRef.current = 0;
                            handleNavigate(link.id);
                          });
                        }}
                      >
                        <span className="mobile-drawer-item-icon">
                          <Icon size={16} strokeWidth={1.8} />
                        </span>
                        <span className="mobile-drawer-item-label">{link.label}</span>
                        {link.suffix && <span className="nav-dropdown-suffix">{link.suffix}</span>}
                        {isActive && <span className="mobile-drawer-indicator" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mobile-drawer-footer">
              <span>Mumbai, India · Available for ideas</span>
            </div>
          </div>
        </div>
      )}

      <style dangerouslySetInnerHTML={NAVBAR_STYLE_OBJ} />
    </header>
  );
}

const NAVBAR_CSS = `
        .portfolio-floating-header {
          position: fixed;
          top: 12px;
          left: 0;
          right: 0;
          width: 100%;
          display: flex;
          justify-content: center;
          align-items: center;
          z-index: 100;
          pointer-events: none;
          padding: 0 12px;
        }
        .portfolio-floating-header > * {
          pointer-events: auto;
        }
        .portfolio-floating-header .page-progress {
          position: fixed;
          top: 0;
          left: 0;
          width: 100%;
          height: 2px;
          background: var(--accent-gradient, linear-gradient(120deg, #FF3CAC 0%, #D946EF 50%, #7928CA 100%));
          transform: scaleX(0);
          transform-origin: left;
          pointer-events: none;
          z-index: 1000;
        }

        /* ── Pill + Context + Hamburger row ── */
        .nav-pill-row {
          display: flex;
          align-items: center;
          gap: 6px;
          max-width: 100%;
          flex-wrap: nowrap;
        }
        .nav-pill-row .nimbus-nav {
          flex-shrink: 0;
        }

        /* ── Dynamic Current-Section Context Pill (only for non-primary sections) ── */
        .nav-context-pill {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          height: 35px;
          padding: 0 13px;
          border-radius: 999px;
          font-family: var(--font-body, ui-sans-serif, -apple-system, "SF Pro Text", "Segoe UI", system-ui, sans-serif);
          font-size: 12px;
          font-weight: 600;
          letter-spacing: -0.01em;
          color: #F1F7FF;
          background: color-mix(in srgb, rgba(255,60,172,0.16) calc(var(--accent-mix,1)*100%), rgba(14,16,24,.72));
          border: 1px solid color-mix(in srgb, rgba(217,70,239,0.58) calc(var(--accent-mix,1)*100%), rgba(255,255,255,.16));
          -webkit-backdrop-filter: blur(14px) saturate(1.25);
          backdrop-filter: blur(14px) saturate(1.25);
          box-shadow: 0 14px 30px -8px rgba(0,0,0,.55), 0 0 14px color-mix(in srgb, rgba(255,60,172,0.28) calc(var(--accent-mix,1)*100%), rgba(0,0,0,0));
          white-space: nowrap;
          flex-shrink: 1;
          min-width: 0;
          max-width: 180px;
          cursor: pointer;
          transition: background .22s ease, border-color .22s ease, transform .2s ease;
          animation: contextPillIn .24s cubic-bezier(0.16, 1, 0.3, 1) both;
          -webkit-font-smoothing: antialiased;
        }
        .nav-context-pill:hover {
          transform: translateY(-1px);
          border-color: color-mix(in srgb, rgba(255,60,172,0.85) calc(var(--accent-mix,1)*100%), rgba(255,255,255,.32));
        }
        .nav-context-pill:focus-visible {
          outline: 2px solid #FF3CAC;
          outline-offset: 2px;
        }
        .nav-context-label {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .nav-context-pill[data-tone="light"] {
          color: #0B132B;
          background: rgba(255,255,255,.8);
          border-color: rgba(11,19,43,.14);
          box-shadow: 0 12px 26px -8px rgba(0,24,64,.16);
        }
        .nav-context-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          flex-shrink: 0;
          background: color-mix(in srgb, #FF3CAC calc(var(--accent-mix,1)*100%), #F1F7FF);
          box-shadow: 0 0 8px color-mix(in srgb, rgba(255,60,172,0.85) calc(var(--accent-mix,1)*100%), rgba(255,255,255,0.45));
        }
        @keyframes contextPillIn {
          from { opacity: 0; transform: translateX(-6px) scale(0.94); }
          to   { opacity: 1; transform: translateX(0) scale(1); }
        }
        /* ── Always-visible Floating Top-Right CONTACT Pill ── */
        .nav-floating-contact-btn {
          position: fixed;
          top: 12px;
          right: 18px;
          z-index: 105;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 35px;
          padding: 0 14px;
          border-radius: 999px;
          font-family: var(--font-body, ui-sans-serif, -apple-system, "SF Pro Text", "Segoe UI", system-ui, sans-serif);
          font-size: 11.5px;
          font-weight: 700;
          letter-spacing: 0.06em;
          line-height: 1;
          text-decoration: none;
          white-space: nowrap;
          flex-shrink: 0;
          color: #F1F7FF;
          background: color-mix(in srgb, rgba(255,60,172,0.18) calc(var(--accent-mix,1)*100%), rgba(14,16,24,.76));
          border: 1px solid color-mix(in srgb, rgba(217,70,239,0.62) calc(var(--accent-mix,1)*100%), rgba(255,255,255,.18));
          -webkit-backdrop-filter: blur(14px) saturate(1.25);
          backdrop-filter: blur(14px) saturate(1.25);
          box-shadow: 0 14px 30px -8px rgba(0,0,0,.58), 0 0 16px color-mix(in srgb, rgba(255,60,172,0.26) calc(var(--accent-mix,1)*100%), rgba(0,0,0,0));
          cursor: pointer;
          transition: transform .22s cubic-bezier(0.22, 1, 0.36, 1), background .22s ease, border-color .22s ease, box-shadow .22s ease;
          -webkit-font-smoothing: antialiased;
        }
        .nav-floating-contact-btn:hover {
          transform: translateY(-1px) scale(1.03);
          background: color-mix(in srgb, rgba(255,60,172,0.3) calc(var(--accent-mix,1)*100%), rgba(24,27,38,.9));
          border-color: color-mix(in srgb, rgba(255,60,172,0.92) calc(var(--accent-mix,1)*100%), rgba(255,255,255,.38));
          box-shadow: 0 16px 34px -8px rgba(0,0,0,.62), 0 0 22px color-mix(in srgb, rgba(255,60,172,0.42) calc(var(--accent-mix,1)*100%), rgba(255,255,255,0.16));
          color: #FFFFFF;
        }
        .nav-floating-contact-btn:active {
          transform: scale(0.97);
        }
        .nav-floating-contact-btn:focus-visible {
          outline: 2px solid #FF3CAC;
          outline-offset: 2px;
        }
        .nav-floating-contact-btn--active {
          background: color-mix(in srgb, rgba(255,60,172,0.32) calc(var(--accent-mix,1)*100%), rgba(255,255,255,.16));
          border-color: color-mix(in srgb, rgba(255,60,172,0.95) calc(var(--accent-mix,1)*100%), rgba(255,255,255,.42));
          box-shadow: 0 14px 30px -8px rgba(0,0,0,.58), 0 0 20px color-mix(in srgb, rgba(255,60,172,0.44) calc(var(--accent-mix,1)*100%), rgba(255,255,255,0.12));
        }
        .nav-floating-contact-btn[data-tone="light"] {
          color: #0B132B;
          background: rgba(255,255,255,.86);
          border-color: rgba(11,19,43,.16);
          box-shadow: 0 12px 26px -8px rgba(0,24,64,.16);
        }
        .nav-floating-contact-btn[data-tone="light"]:hover {
          background: rgba(255,255,255,.98);
          border-color: rgba(11,19,43,.28);
          color: #0B132B;
        }
        .nav-floating-contact-icon {
          flex-shrink: 0;
          opacity: 0.9;
        }
        .nav-floating-contact-arrow {
          font-size: 11px;
          opacity: 0.8;
          transition: transform .2s ease;
        }
        .nav-floating-contact-btn:hover .nav-floating-contact-arrow {
          transform: translate(1px, -1px);
        }

        @media (max-width: 820px) {
          .portfolio-floating-header {
            justify-content: space-between;
            gap: 6px;
            padding: 0 8px;
          }
          .nav-pill-row {
            gap: 5px;
            min-width: 0;
            max-width: calc(100vw - 118px);
          }
          .nav-context-pill {
            height: 32px;
            padding: 0 10px;
            gap: 5px;
            font-size: 11px;
            max-width: 96px;
          }
          .nav-floating-contact-btn {
            position: static;
            height: 32px;
            padding: 0 11px;
            gap: 5px;
            font-size: 10.5px;
            letter-spacing: 0.05em;
          }
        }
        @media (max-width: 540px) {
          .portfolio-floating-header {
            padding: 0 8px;
          }
          .nav-pill-row {
            gap: 4px;
            max-width: calc(100vw - 102px);
          }
          .nav-floating-contact-btn {
            height: 30px;
            padding: 0 9px;
            gap: 4px;
            font-size: 10px;
          }
          .nav-floating-contact-arrow {
            display: none;
          }
          .nav-pill-row .nimbus-item {
            padding: 0 7px;
            font-size: 11px;
            gap: 3px;
          }
          .nav-context-pill {
            height: 30px;
            padding: 0 8px;
            font-size: 10.5px;
            max-width: 96px;
          }
          .nav-context-dot {
            width: 5px;
            height: 5px;
          }
        }
        @media (max-width: 440px) {
          .nav-pill-row .nv-ico {
            display: none;
          }
          .nav-pill-row .nimbus-item {
            padding: 0 8px;
            font-size: 10.5px;
          }
          .nav-context-pill {
            max-width: 86px;
          }
        }

        /* ── Minimal 3-line Hamburger button ── */
        .nav-more-wrapper {
          position: relative;
          flex-shrink: 0;
          margin-left: 2px;
        }
        .nav-hamburger-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 35px;
          height: 35px;
          padding: 0;
          border-radius: 999px;
          color: rgba(241,247,255,.85);
          background: rgba(14,16,24,.7);
          border: 1px solid rgba(255,255,255,.12);
          -webkit-backdrop-filter: blur(14px) saturate(1.25);
          backdrop-filter: blur(14px) saturate(1.25);
          cursor: pointer;
          box-shadow: 0 14px 30px -8px rgba(0,0,0,.6), 0 3px 10px rgba(0,0,0,.35);
          transition: background .22s ease, border-color .22s ease, color .22s ease, transform .2s ease, box-shadow .22s ease;
        }
        .nav-hamburger-btn[data-tone="light"] {
          color: #0B132B;
          background: rgba(255,255,255,.8);
          border-color: rgba(11,19,43,.14);
          box-shadow: 0 12px 26px -8px rgba(0,24,64,.16), 0 2px 6px rgba(0,20,50,.06);
        }
        .nav-hamburger-btn--mobile {
          width: 31px;
          height: 31px;
          box-shadow: none;
        }
        .nav-hamburger-btn:hover {
          transform: translateY(-1px);
          background: rgba(22,25,36,.88);
          border-color: rgba(255,255,255,.24);
          color: #FFFFFF;
        }
        .nav-hamburger-btn[data-tone="light"]:hover {
          background: rgba(255,255,255,.95);
          border-color: rgba(11,19,43,.24);
          color: #0B132B;
        }
        .nav-hamburger-btn:active {
          transform: scale(0.94);
        }
        .nav-hamburger-btn:focus-visible {
          outline: 2px solid #FF3CAC;
          outline-offset: 2px;
        }
        .nav-hamburger-btn--active,
        .nav-hamburger-btn--open {
          border-color: color-mix(in srgb, rgba(217,70,239,0.85) calc(var(--accent-mix,1)*100%), rgba(245,247,255,0.65));
          background: color-mix(in srgb, rgba(255,60,172,0.2) calc(var(--accent-mix,1)*100%), rgba(255,255,255,0.12));
          color: #FFFFFF;
        }
        .nav-hamburger-lines {
          position: relative;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          width: 14px;
          height: 10px;
        }
        .nav-hamburger-lines i {
          display: block;
          width: 100%;
          height: 1.5px;
          border-radius: 2px;
          background: currentColor;
          transform-origin: center;
          transition: transform .24s cubic-bezier(0.22, 1, 0.36, 1), opacity .18s ease, width .22s ease;
        }
        .nav-hamburger-btn--open .nav-hamburger-lines i:nth-child(1) {
          transform: translateY(4.25px) rotate(45deg);
        }
        .nav-hamburger-btn--open .nav-hamburger-lines i:nth-child(2) {
          opacity: 0;
          transform: scaleX(0.25);
        }
        .nav-hamburger-btn--open .nav-hamburger-lines i:nth-child(3) {
          transform: translateY(-4.25px) rotate(-45deg);
        }

        /* ── Full-portfolio Dropdown panel ── */
        .nav-more-dropdown {
          position: absolute;
          top: calc(100% + 10px);
          right: 0;
          min-width: 215px;
          max-height: calc(100vh - 80px);
          overflow-y: auto;
          background: rgba(14,16,24,.94);
          border: 1px solid rgba(255,255,255,.12);
          border-radius: 16px;
          -webkit-backdrop-filter: blur(22px) saturate(1.25);
          backdrop-filter: blur(22px) saturate(1.25);
          padding: 6px;
          box-shadow: 0 22px 54px -10px rgba(0,0,0,.82), 0 4px 16px rgba(0,0,0,.5);
          z-index: 200;
          animation: moreDropIn .18s cubic-bezier(0.16,1,0.3,1) both;
        }
        .nav-more-dropdown[data-tone="light"] {
          background: rgba(250,249,246,.95);
          border-color: rgba(11,19,43,.12);
          box-shadow: 0 20px 44px -12px rgba(0,24,64,.22), 0 4px 14px rgba(0,20,50,.08);
        }
        @keyframes moreDropIn {
          from { opacity:0; transform: translateY(-6px) scale(0.97); }
          to   { opacity:1; transform: translateY(0)   scale(1);    }
        }
        .nav-dropdown-divider {
          height: 1px;
          margin: 5px 8px;
          background: rgba(255,255,255,.09);
        }
        .nav-more-dropdown[data-tone="light"] .nav-dropdown-divider {
          background: rgba(11,19,43,.1);
        }

        /* ── Dropdown items ── */
        .nav-dropdown-item {
          display: flex;
          align-items: center;
          gap: 9px;
          width: 100%;
          padding: 8px 11px;
          border-radius: 10px;
          font-family: var(--font-body, ui-sans-serif, -apple-system, "SF Pro Text", "Segoe UI", system-ui, sans-serif);
          font-size: 12.5px;
          font-weight: 500;
          color: rgba(241,247,255,.76);
          background: transparent;
          border: none;
          cursor: pointer;
          text-align: left;
          transition: background .16s ease, color .16s ease;
          -webkit-font-smoothing: antialiased;
          white-space: nowrap;
        }
        .nav-more-dropdown[data-tone="light"] .nav-dropdown-item {
          color: rgba(11,19,43,.76);
        }
        .nav-dropdown-item:hover,
        .nav-dropdown-item:focus-visible {
          background: rgba(255,255,255,.08);
          color: #F1F7FF;
          outline: none;
        }
        .nav-more-dropdown[data-tone="light"] .nav-dropdown-item:hover,
        .nav-more-dropdown[data-tone="light"] .nav-dropdown-item:focus-visible {
          background: rgba(11,19,43,.07);
          color: #0B132B;
        }
        .nav-dropdown-item--active {
          color: #F1F7FF;
          font-weight: 600;
          background: color-mix(in srgb, rgba(255,60,172,0.22) calc(var(--accent-mix,1)*100%), rgba(255,255,255,.08));
        }
        .nav-more-dropdown[data-tone="light"] .nav-dropdown-item--active {
          color: #0B132B;
          background: rgba(11,19,43,.08);
        }
        .nav-dropdown-icon {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 16px;
          height: 16px;
          flex-shrink: 0;
          opacity: .85;
        }
        .nav-dropdown-dot {
          margin-left: auto;
          width: 5px;
          height: 5px;
          border-radius: 50%;
          background: color-mix(in srgb, #FF3CAC calc(var(--accent-mix,1)*100%), currentColor);
        }
        .nav-dropdown-suffix {
          margin-left: auto;
          font-size: 11px;
          opacity: .6;
        }

        @media (prefers-reduced-motion: reduce) {
          .nav-context-pill,
          .nav-more-dropdown {
            animation: none !important;
          }
          .nav-hamburger-lines i {
            transition: none !important;
          }
        }

        /* ── Mobile bar (<= 820px) ── */
        .mobile-nav-bar {
          display: inline-flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          height: 38px;
          padding: 2px 4px 2px 12px;
          border-radius: 999px;
          background: rgba(14,16,24,.82);
          border: 1px solid rgba(255,255,255,.12);
          -webkit-backdrop-filter: blur(16px);
          backdrop-filter: blur(16px);
          box-shadow: 0 16px 36px -8px rgba(0,0,0,.7), 0 3px 10px rgba(0,0,0,.4);
          max-width: calc(100vw - 24px);
        }

        .mobile-nav-brand {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          background: transparent;
          border: none;
          color: #FAF9FC;
          cursor: pointer;
          padding: 0;
          font-family: var(--font-body, "Manrope", sans-serif);
          text-align: left;
        }

        .mobile-monogram {
          font-size: 17px;
          font-weight: 700;
          letter-spacing: -0.04em;
          color: #F1F7FF;
        }
        .mobile-monogram span {
          color: var(--violet, #FF3CAC);
        }

        .mobile-brand-divider {
          opacity: 0.25;
          font-size: 12px;
        }

        .mobile-active-chip {
          font-size: 11.5px;
          font-weight: 600;
          color: rgba(241,247,255,.8);
          max-width: 130px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .mobile-nav-actions {
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }

        .mobile-quick-btn {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          height: 30px;
          padding: 0 10px;
          border-radius: 999px;
          background: rgba(255,255,255,.06);
          border: 1px solid rgba(255,255,255,.1);
          color: rgba(241,247,255,.85);
          font-family: var(--font-body, "Manrope", sans-serif);
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s ease;
        }
        .mobile-quick-btn:hover,
        .mobile-quick-btn--active {
          color: #FFFFFF;
          background: color-mix(in srgb, rgba(255,60,172,0.28) calc(var(--accent-mix,1)*100%), rgba(255,255,255,0.12));
          border-color: color-mix(in srgb, rgba(217,70,239,0.9) calc(var(--accent-mix,1)*100%), rgba(255,255,255,0.3));
        }

        .mobile-menu-btn {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          height: 30px;
          padding: 0 10px;
          border-radius: 999px;
          background: rgba(255, 60, 172, 0.18);
          border: 1px solid rgba(217, 70, 239, 0.5);
          color: #FFFFFF;
          font-family: var(--font-body, "Manrope", sans-serif);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s ease;
        }
        .mobile-menu-btn--open {
          background: rgba(255,255,255,.12);
          border-color: rgba(255,255,255,.2);
        }
        .mobile-menu-label {
          font-size: 12px;
        }

        /* ── Mobile drawer overlay ── */
        .mobile-drawer-overlay {
          position: fixed;
          inset: 0;
          background: rgba(6, 7, 11, 0.85);
          -webkit-backdrop-filter: blur(18px);
          backdrop-filter: blur(18px);
          z-index: 9999;
          display: flex;
          justify-content: center;
          align-items: flex-start;
          padding: 16px 14px;
          overflow-y: auto;
          animation: drawerFadeIn .2s ease-out both;
        }

        @keyframes drawerFadeIn {
          from { opacity: 0; }
          to   { opacity: 1; }
        }

        .mobile-drawer-sheet {
          width: 100%;
          max-width: 440px;
          background: rgba(14, 16, 24, 0.96);
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 20px;
          box-shadow: 0 24px 60px -10px rgba(0,0,0,.95), 0 6px 20px rgba(0,0,0,.5);
          padding: 18px;
          margin-top: 8px;
          margin-bottom: 24px;
          animation: sheetSlideIn .25s cubic-bezier(0.16, 1, 0.3, 1) both;
        }

        @keyframes sheetSlideIn {
          from { opacity: 0; transform: translateY(-12px) scale(0.98); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }

        .mobile-drawer-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-bottom: 14px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        }

        .mobile-drawer-title {
          display: flex;
          align-items: center;
          gap: 10px;
          font-size: 13px;
          font-weight: 500;
          color: rgba(241, 247, 255, 0.7);
        }

        .mobile-drawer-close {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 32px;
          height: 32px;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.06);
          border: 1px solid rgba(255, 255, 255, 0.1);
          color: #FAF9FC;
          cursor: pointer;
        }

        .mobile-drawer-content {
          display: flex;
          flex-direction: column;
          gap: 18px;
          padding: 16px 0 10px;
        }

        .mobile-drawer-group-label {
          display: block;
          font-family: var(--font-body, "Manrope", sans-serif);
          font-size: 9.5px;
          font-weight: 700;
          letter-spacing: 0.12em;
          color: rgba(241, 247, 255, 0.45);
          margin-bottom: 8px;
          padding-left: 6px;
        }

        .mobile-drawer-links {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .mobile-drawer-item {
          display: flex;
          align-items: center;
          gap: 12px;
          min-height: 44px;
          padding: 8px 12px;
          border-radius: 10px;
          background: transparent;
          border: 1px solid transparent;
          color: rgba(241, 247, 255, 0.8);
          font-family: var(--font-body, "Manrope", sans-serif);
          font-size: 14px;
          font-weight: 500;
          text-align: left;
          cursor: pointer;
          transition: background 0.18s ease, color 0.18s ease;
          width: 100%;
        }

        .mobile-drawer-item:hover {
          background: rgba(255, 255, 255, 0.05);
          color: #FAF9FC;
        }

        .mobile-drawer-item--active {
          color: #FAF9FC;
          font-weight: 600;
          background: color-mix(in srgb, rgba(255, 60, 172, 0.18) calc(var(--accent-mix, 1) * 100%), rgba(255, 255, 255, 0.06));
          border-color: color-mix(in srgb, rgba(217, 70, 239, 0.45) calc(var(--accent-mix, 1) * 100%), rgba(255, 255, 255, 0.1));
        }

        .mobile-drawer-item-icon {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 24px;
          height: 24px;
          color: var(--violet, #FF3CAC);
        }

        .mobile-drawer-item-label {
          flex: 1;
        }

        .mobile-drawer-indicator {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--violet, #FF3CAC);
          box-shadow: 0 0 8px var(--violet, #FF3CAC);
        }

        .mobile-drawer-footer {
          padding-top: 14px;
          border-top: 1px solid rgba(255, 255, 255, 0.06);
          font-size: 11px;
          color: rgba(241, 247, 255, 0.45);
          text-align: center;
        }
`;

const NAVBAR_STYLE_OBJ = { __html: NAVBAR_CSS };
