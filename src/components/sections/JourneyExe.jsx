import React, { useEffect, useRef, useState } from "react";
import "../../styles/journey-exe.css";

const FULL_COMMAND = "journey --explore";

const MILESTONES = [
  {
    id: "local",
    index: "01",
    label: "LOCAL DEVELOPMENT",
    display: "localhost:3000",
    status: "COMPLETED",
    statusKind: "completed",
    description: "Where everything started.",
    support: "First experiments, first interfaces, and countless lines of code.",
  },
  {
    id: "public",
    index: "02",
    label: "PUBLIC DEPLOYMENT",
    display: "vercel.app",
    status: "CURRENT",
    statusKind: "current",
    description: "From local experiments to the world.",
    support: "Taking ideas beyond the local machine and making them accessible.",
  },
  {
    id: "mystery",
    index: "03",
    label: "THE MYSTERY DESTINATION",
    display: "????????.???",
    status: "IN PROGRESS",
    statusKind: "progress",
    description: "Some destinations are worth waiting for.",
    support: "A personal milestone yet to come — owning my own custom domain.",
    interactive: true,
  },
];

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function JourneyExe() {
  const rootRef = useRef(null);
  const hasTriggeredRef = useRef(false);

  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const [typedLength, setTypedLength] = useState(() =>
    prefersReducedMotion() ? FULL_COMMAND.length : 0
  );
  const [revealCount, setRevealCount] = useState(() =>
    prefersReducedMotion() ? MILESTONES.length + 1 : 0
  );
  const [mysteryRevealed, setMysteryRevealed] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (e) => {
      setReducedMotion(e.matches);
      if (e.matches) {
        hasTriggeredRef.current = true;
        setTypedLength(FULL_COMMAND.length);
        setRevealCount(MILESTONES.length + 1);
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const node = rootRef.current;
    if (!node || hasTriggeredRef.current) return;

    if (reducedMotion) {
      hasTriggeredRef.current = true;
      setTypedLength(FULL_COMMAND.length);
      setRevealCount(MILESTONES.length + 1);
      return;
    }

    const timers = [];

    const startSequence = () => {
      if (hasTriggeredRef.current) return;
      hasTriggeredRef.current = true;

      const stepMs = 34;
      for (let i = 1; i <= FULL_COMMAND.length; i++) {
        timers.push(
          window.setTimeout(() => {
            setTypedLength(i);
          }, i * stepMs)
        );
      }

      const typingDoneAt = FULL_COMMAND.length * stepMs + 90;
      for (let step = 1; step <= MILESTONES.length + 1; step++) {
        timers.push(
          window.setTimeout(() => {
            setRevealCount(step);
          }, typingDoneAt + (step - 1) * 140)
        );
      }
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          startSequence();
          observer.disconnect();
        }
      },
      { threshold: 0.25 }
    );

    observer.observe(node);

    return () => {
      observer.disconnect();
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [reducedMotion]);

  const isTyping = typedLength < FULL_COMMAND.length;

  return (
    <aside
      ref={rootRef}
      aria-label="Journey.exe — developer journey milestones"
      className="journey-interlude"
      data-story-extra
    >
      <div className="journey-container">
        <div className="journey-terminal">
          {/* Terminal Title Strip */}
          <div className="journey-topbar">
            <div className="journey-topbar-left">
              <span className="journey-window-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="journey-title">Journey.exe</span>
              <span className="journey-shell-prompt">SARTHAK@PORTFOLIO ~ %</span>
            </div>
            <p className="journey-tagline">
              Started locally. Shipped globally. Still building towards what&apos;s next.
            </p>
          </div>

          {/* Typed Command Row */}
          <div className="journey-command-row">
            <div className="journey-command-line">
              <span className="journey-prompt-sigil" aria-hidden="true">$</span>
              <span className="journey-command-text" aria-label={FULL_COMMAND}>
                {FULL_COMMAND.slice(0, typedLength)}
              </span>
              {isTyping && <span className="journey-cursor" aria-hidden="true" />}
            </div>
          </div>

          {/* 3 Compact Milestones */}
          <div className="journey-milestones">
            {MILESTONES.map((item, idx) => {
              const isVisible = revealCount > idx;

              if (item.interactive) {
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`journey-milestone journey-milestone--interactive ${
                      isVisible ? "journey-milestone--visible" : ""
                    }`}
                    aria-pressed={mysteryRevealed}
                    aria-label={
                      mysteryRevealed
                        ? "Reset mystery destination milestone"
                        : "Inspect mystery destination milestone"
                    }
                    onClick={() => setMysteryRevealed((prev) => !prev)}
                  >
                    <div className="journey-milestone-meta">
                      <span className="journey-milestone-index">
                        {item.index} · {item.label}
                      </span>
                      <span
                        className={`journey-milestone-status journey-milestone-status--${item.statusKind}`}
                      >
                        {item.status}
                      </span>
                    </div>

                    <div className="journey-endpoint-row">
                      <span className="journey-endpoint journey-endpoint--mystery">
                        {item.display}
                      </span>
                      <span className="journey-mystery-cue" aria-hidden="true">
                        {mysteryRevealed ? "reset ↺" : "inspect ↗"}
                      </span>
                    </div>

                    <div className="journey-milestone-body">
                      <div
                        className={`journey-copy-layer ${
                          mysteryRevealed
                            ? "journey-copy-layer--hidden"
                            : "journey-copy-layer--visible"
                        }`}
                        aria-hidden={mysteryRevealed}
                      >
                        <p className="journey-desc">&ldquo;{item.description}&rdquo;</p>
                        <p className="journey-support">{item.support}</p>
                      </div>

                      <div
                        className={`journey-mystery-response ${
                          mysteryRevealed
                            ? "journey-mystery-response--visible"
                            : "journey-mystery-response--hidden"
                        }`}
                        role="status"
                        aria-live="polite"
                      >
                        <p>&gt; ACCESS NOT YET GRANTED</p>
                        <p>&gt; THE DOMAIN IS STILL A MYSTERY.</p>
                      </div>
                    </div>
                  </button>
                );
              }

              return (
                <article
                  key={item.id}
                  className={`journey-milestone journey-milestone--static ${
                    item.statusKind === "current" ? "journey-milestone--current" : ""
                  } ${isVisible ? "journey-milestone--visible" : ""}`}
                >
                  <div className="journey-milestone-meta">
                    <span className="journey-milestone-index">
                      {item.index} · {item.label}
                    </span>
                    <span
                      className={`journey-milestone-status journey-milestone-status--${item.statusKind}`}
                    >
                      {item.status}
                    </span>
                  </div>

                  <div className="journey-endpoint-row">
                    <span
                      className={`journey-endpoint ${
                        item.statusKind === "current" ? "journey-endpoint--current" : ""
                      }`}
                    >
                      {item.display}
                    </span>
                  </div>

                  <div className="journey-milestone-body">
                    <div className="journey-copy-layer journey-copy-layer--visible">
                      <p className="journey-desc">&ldquo;{item.description}&rdquo;</p>
                      <p className="journey-support">{item.support}</p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Bottom Async Status Line */}
          <div
            className={`journey-bottom ${
              revealCount > MILESTONES.length ? "journey-bottom--visible" : ""
            }`}
          >
            <span className="journey-await">
              <span className="journey-prompt-sigil" aria-hidden="true">$</span>
              <span>
                await <span className="journey-await-fn">future.domain()</span>
              </span>
            </span>
            <span className="journey-status-line">
              STATUS: <span className="journey-status-label">STILL BUILDING...</span>
              {!isTyping && <span className="journey-cursor" aria-hidden="true" />}
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}
