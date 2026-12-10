"use client";

import React, { useLayoutEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Mail, Phone } from "lucide-react";
import { profileConfig } from "../../config/profileConfig";
import useMagnetic from "../../hooks/useMagnetic";
import WhatsAppIcon from "../common/WhatsAppIcon";


gsap.registerPlugin(ScrollTrigger);

function MagneticLink({ children, className = "", ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  const ref = useRef<HTMLAnchorElement>(null);
  useMagnetic(ref);
  return <a ref={ref} className={`footer-glass-pill magnetic ${className}`} {...props}>{children}</a>;
}

const disciplines = ["Code", "Design", "Motion", "Storytelling", "Always in progress"];

/** Portfolio adaptation of the supplied 21st.dev motion-footer reference. */
export function CinematicFooter() {
  const wrapper = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = wrapper.current!;
    const media = gsap.matchMedia();
    media.add("(min-width: 1025px) and (prefers-reduced-motion: no-preference)", () => {
      const context = gsap.context(() => {
        gsap.fromTo(".footer-giant-text", { y: 65, scale: .9, opacity: 0 }, {
          y: 0, scale: 1, opacity: 1, ease: "none",
          scrollTrigger: { trigger: el, start: "top bottom", end: "bottom bottom", scrub: true },
        });
        gsap.fromTo(".footer-reveal", { y: 26, opacity: 0 }, {
          y: 0, opacity: 1, stagger: .12, ease: "power2.out",
          scrollTrigger: { trigger: el, start: "top 85%", end: "top 20%", scrub: true },
        });
      }, el);
      return () => context.revert();
    });
    media.add("(max-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
      const context = gsap.context(() => {
        gsap.fromTo(".footer-giant-text", { y: 30, opacity: 0 }, {
          y: 0, opacity: 0.35, ease: "none",
          scrollTrigger: { trigger: el, start: "top 95%", end: "top 60%", scrub: true },
        });
        gsap.fromTo(".footer-reveal", { y: 20, opacity: 0 }, {
          y: 0, opacity: 1, stagger: .08, ease: "power2.out",
          scrollTrigger: { trigger: el, start: "top 90%", end: "top 50%", scrub: true },
        });
      }, el);
      return () => context.revert();
    });
    const observer = new IntersectionObserver(([entry]) => { el.dataset.visible = String(entry.isIntersecting); }, { threshold: 0 });
    observer.observe(el);
    const visibility = () => { el.dataset.sleeping = String(document.hidden); };
    document.addEventListener("visibilitychange", visibility);
    return () => { media.revert(); observer.disconnect(); document.removeEventListener("visibilitychange", visibility); };
  }, []);

  return (
    <div className="motion-footer-shell" ref={wrapper} onFocusCapture={event => {
      // Keyboard users can reveal clipped links without navigating blind.
      if (event.target.matches(":focus-visible") && wrapper.current!.getBoundingClientRect().top > 1)
        wrapper.current!.scrollIntoView({ block: "end", behavior: "instant" });
    }}>
      <footer className="motion-footer" aria-label="Sarthak Salvi — footer">
        <div className="footer-aurora" aria-hidden="true" />
        <div className="footer-bg-grid" aria-hidden="true" />
        <div className="footer-giant-text" aria-hidden="true">
          s<span className="footer-name-art">&ldquo;ART&rdquo;</span>hak
        </div>

        <div className="footer-marquee" aria-hidden="true">
          <div className="footer-marquee-track">{[0, 1].map(copy => <div className="footer-marquee-group" key={copy}>
            {disciplines.map(word => <React.Fragment key={word}><span>{word}</span><i>✦</i></React.Fragment>)}
          </div>)}</div>
        </div>

        <div className="footer-center">
          <p className="eyebrow footer-reveal">THE NEXT GOOD IDEA STARTS WITH A <span className="vice-gradient-text">CONVERSATION.</span></p>
          <h2 className="footer-text-glow footer-reveal">Let's build<br /><em>what's next.</em></h2>
          <div className="footer-links footer-reveal">
            <div className="footer-primary-links">
              <MagneticLink href={profileConfig.emailHref}>
                <Mail size={15} strokeWidth={1.9} aria-hidden="true" />
                Say hello
                <span aria-hidden="true">↗</span>
              </MagneticLink>
              <MagneticLink href="#work">Explore the work <span aria-hidden="true">↗</span></MagneticLink>
            </div>
            <nav className="footer-secondary-links" aria-label="Footer links">
              <MagneticLink href={profileConfig.phoneHref}>
                <Phone size={13} strokeWidth={1.9} aria-hidden="true" />
                {profileConfig.phone}
              </MagneticLink>
              <MagneticLink
                href={profileConfig.whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Let's talk on WhatsApp"
              >
                <WhatsAppIcon size={13} />
                WhatsApp ↗
              </MagneticLink>
              <MagneticLink href={profileConfig.githubUrl} target="_blank" rel="noopener noreferrer">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
                </svg>
                GitHub ↗
              </MagneticLink>
              <MagneticLink href={profileConfig.linkedinUrl} target="_blank" rel="noopener noreferrer">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
                </svg>
                LinkedIn ↗
              </MagneticLink>
              <MagneticLink href="#about">About me</MagneticLink>
            </nav>
          </div>
        </div>

        {/* Preserve the original credit-strip geometry: the story uses its height
            to calculate scroll distance. The curtain adds no story timing changes. */}
        <div className="site-footer motion-footer-credits">
          <a href="#hero" className="monogram" aria-label="Back to top">s<span>·</span>s</a>
          <p>© {new Date().getFullYear()} SARTHAK SALVI</p>
          <span>BUILT WITH INTENT. ALWAYS IN PROGRESS.</span>
          <a href="#hero">BACK TO TOP ↑</a>
        </div>
      </footer>
    </div>
  );
}

export default CinematicFooter;

