import React, { useState } from "react";
import { currentlyExploring } from "../../data/portfolioData";
import CuriousNote from "../common/CuriousNote";

const TOPIC_META = {
  "AI Systems": {
    note: "agents & retrieval",
    trace: "Multi-step reasoning, structured memory, and practical AI tooling.",
    typeStyle: "serif-italic",
    slot: "a",
    motif: (
      <svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <circle cx="7" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="21" cy="7" r="2.2" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="14" cy="21" r="2.4" stroke="currentColor" strokeWidth="1.2" />
        <path d="M9.1 7.8 18.8 7.2M8.3 10 12.8 19M19.8 9 15.2 19" stroke="currentColor" strokeWidth="1.1" />
      </svg>
    ),
  },
  "Data Science": {
    note: "signals & shape",
    trace: "Turning messy distributions into legible patterns and product intuition.",
    typeStyle: "sans-bold",
    slot: "b",
    motif: (
      <svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <path d="M3 22H25" stroke="currentColor" strokeWidth="1.1" strokeOpacity="0.65" />
        <path
          d="M4 20.5C8 20.5 9.8 8 14 8C18.2 8 20 20.5 24 20.5"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
        <line x1="14" y1="5" x2="14" y2="22" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" />
      </svg>
    ),
  },
  FinTech: {
    note: "risk & rhythm",
    trace: "Market simulations, portfolio diagnostics, and clearer financial interfaces.",
    typeStyle: "serif-upright",
    slot: "c",
    motif: (
      <svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <path d="M4 21 10.5 14.5 15.5 17.5 23.5 7.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        <path d="M18.5 7.5H23.5V12.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        <line x1="4" y1="23.5" x2="24" y2="23.5" stroke="currentColor" strokeWidth="1" strokeOpacity="0.5" />
      </svg>
    ),
  },
  "Creative Development": {
    note: "code that moves",
    trace: "Interaction choreography, scroll architecture, and tactile web craft.",
    typeStyle: "sans-serif-mix",
    slot: "d",
    motif: (
      <svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <path d="M5 20C9.5 6 18.5 22 23 8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        <circle cx="5" cy="20" r="1.8" stroke="currentColor" strokeWidth="1.1" />
        <circle cx="23" cy="8" r="1.8" stroke="currentColor" strokeWidth="1.1" />
        <line x1="9" y1="7" x2="19" y2="7" stroke="currentColor" strokeWidth="1" strokeOpacity="0.55" />
      </svg>
    ),
  },
  "Product Design": {
    note: "clarity in flow",
    trace: "Stripping away friction until complex flows feel obvious on first touch.",
    typeStyle: "serif-italic",
    slot: "e",
    motif: (
      <svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <rect x="4.5" y="6.5" width="19" height="15" stroke="currentColor" strokeWidth="1.15" />
        <line x1="16" y1="6.5" x2="16" y2="21.5" stroke="currentColor" strokeWidth="1.1" />
        <line x1="16" y1="14" x2="23.5" y2="14" stroke="currentColor" strokeWidth="1.1" />
      </svg>
    ),
  },
  "Motion & Editing": {
    note: "frame & cadence",
    trace: "Cut timing, ambient sound texture, and deliberate visual pacing.",
    typeStyle: "sans-bold",
    slot: "f",
    motif: (
      <svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <path d="M5 9H23M5 19H23" stroke="currentColor" strokeWidth="1.15" />
        <path d="M11 5.5V22.5" stroke="currentColor" strokeWidth="1.35" />
        <polygon points="9.2,5.5 12.8,5.5 11,8" fill="currentColor" />
        <rect x="14.5" y="12" width="7.5" height="4" stroke="currentColor" strokeWidth="1" />
      </svg>
    ),
  },
};

export default function ExploringSection() {
  const [activeIndex, setActiveIndex] = useState(0);
  const activeTitle = currentlyExploring[activeIndex] || currentlyExploring[0];
  const activeMeta = TOPIC_META[activeTitle] || TOPIC_META["AI Systems"];

  return (
    <section id="exploring" className="portfolio-section exploring-section">
      <div className="exploring-narrative">
        <p className="eyebrow">CURRENTLY EXPLORING</p>
        <h2>
          Down a few
          <br />
          <em>rabbit holes.</em>
        </h2>
        <p className="explore-rabbit-sub">Yahan se topic kaise badal gaya?</p>
        <CuriousNote />

        <div className="explore-active-readout" aria-live="polite">
          <span className="explore-readout-index">0{activeIndex + 1} — {activeTitle}</span>
          <p className="explore-readout-copy">{activeMeta.trace}</p>
        </div>
      </div>

      <div className="explore-constellation" role="list" aria-label="Areas currently being explored">
        {currentlyExploring.map((title, i) => {
          const meta = TOPIC_META[title] || {
            note: "ongoing study",
            typeStyle: "serif-italic",
            slot: "a",
            motif: null,
          };
          const isActive = i === activeIndex;

          return (
            <button
              key={title}
              type="button"
              role="listitem"
              aria-pressed={isActive}
              className={`rabbit-item rabbit-slot--${meta.slot} rabbit-type--${meta.typeStyle}${
                isActive ? " is-active" : ""
              }`}
              onMouseEnter={() => setActiveIndex(i)}
              onFocus={() => setActiveIndex(i)}
              onClick={() => setActiveIndex(i)}
            >
              <div className="rabbit-top">
                <sup className="rabbit-index">0{i + 1}</sup>
                <span className="rabbit-motif">{meta.motif}</span>
              </div>

              <span className="rabbit-title">{title}</span>

              <div className="rabbit-foot">
                <span className="rabbit-note">{meta.note}</span>
                <span className="rabbit-arrow" aria-hidden="true">↗</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
