import React, { useEffect, useState } from "react";
import { Check, Pencil, RefreshCw } from "lucide-react";

const SUBSCRIPTION_OPTIONS = [
  "One-Time Project",
  "Monthly Subscription",
  "Recurring Engagement",
];

function linesToList(text, maxItems = 6) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]+|\d+[.)])\s*/, "").trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

export default function ServicePlanProposal({
  serviceLabel,
  status, // 'idle' | 'loading' | 'ready' | 'error'
  plan,
  errorMessage,
  disabled = false,
  onUpdatePlan,
  onRegenerate,
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(null);

  useEffect(() => {
    setIsEditing(false);
    setDraft(null);
  }, [serviceLabel]);

  if (status === "idle" || !serviceLabel) {
    return null;
  }

  const startEditing = () => {
    if (!plan || disabled) return;
    setDraft({
      planName: plan.planName || "",
      projectOverview: plan.projectOverview || "",
      subscriptionStructure: plan.subscriptionStructure || "One-Time Project",
      subscriptionRationale: plan.subscriptionRationale || "",
      recommendedTimeline: plan.recommendedTimeline || "",
      scopeText: (plan.scopeOfWork || []).join("\n"),
      deliverablesText: (plan.deliverables || []).join("\n"),
      recommendationsText: (plan.additionalRecommendations || []).join("\n"),
    });
    setIsEditing(true);
  };

  const handleSaveEdit = () => {
    if (!draft || !plan) return;
    const scopeOfWork = linesToList(draft.scopeText, 6);
    const deliverables = linesToList(draft.deliverablesText, 6);
    const additionalRecommendations = linesToList(draft.recommendationsText, 4);

    onUpdatePlan({
      ...plan,
      planName: draft.planName.trim() || plan.planName,
      projectOverview: draft.projectOverview.trim() || plan.projectOverview,
      subscriptionStructure: SUBSCRIPTION_OPTIONS.includes(
        draft.subscriptionStructure
      )
        ? draft.subscriptionStructure
        : plan.subscriptionStructure,
      subscriptionRationale:
        draft.subscriptionRationale.trim() || plan.subscriptionRationale,
      recommendedTimeline:
        draft.recommendedTimeline.trim() || plan.recommendedTimeline,
      scopeOfWork: scopeOfWork.length >= 2 ? scopeOfWork : plan.scopeOfWork,
      deliverables: deliverables.length >= 2 ? deliverables : plan.deliverables,
      additionalRecommendations,
      customized: true,
    });
    setIsEditing(false);
    setDraft(null);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setDraft(null);
  };

  const handleRegenerateClick = () => {
    setIsEditing(false);
    setDraft(null);
    onRegenerate();
  };

  if (status === "loading") {
    return (
      <section
        className="service-plan-panel is-loading"
        aria-live="polite"
        aria-busy="true"
        aria-label="Drafting tailored service proposal"
      >
        <div className="service-plan-top">
          <div className="service-plan-kicker">
            <span className="spinner-dot" aria-hidden="true" />
            <span>Drafting a tailored proposal for {serviceLabel}</span>
          </div>
        </div>
        <div className="service-plan-shimmer" aria-hidden="true">
          <div className="sp-skeleton sp-skeleton-title" />
          <div className="sp-skeleton sp-skeleton-line" />
          <div className="sp-skeleton sp-skeleton-line short" />
          <div className="sp-skeleton-meta">
            <div className="sp-skeleton sp-skeleton-block" />
            <div className="sp-skeleton sp-skeleton-block" />
            <div className="sp-skeleton sp-skeleton-block" />
          </div>
        </div>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section
        className="service-plan-panel is-fallback"
        aria-live="polite"
        aria-label="Service proposal notice"
      >
        <div className="service-plan-fallback-row">
          <div className="service-plan-fallback-copy">
            <span className="service-plan-kicker">Proposal preview unavailable</span>
            <p className="service-plan-fallback-text">
              {errorMessage ||
                "A tailored proposal couldn't be drafted right now. You can continue with your inquiry below."}
            </p>
          </div>
          <button
            type="button"
            onClick={handleRegenerateClick}
            disabled={disabled}
            className="service-plan-action-btn"
          >
            <RefreshCw size={13} strokeWidth={2} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      </section>
    );
  }

  if (!plan) {
    return null;
  }

  return (
    <section
      className="service-plan-panel is-ready"
      aria-live="polite"
      aria-label={`Tailored proposal for ${serviceLabel}`}
    >
      <div className="service-plan-top">
        <div className="service-plan-heading-group">
          <span className="service-plan-kicker">
            {plan.customized ? "Customized proposal" : "Tailored proposal"} ·{" "}
            {serviceLabel}
          </span>
          {!isEditing && <h3 className="service-plan-title">{plan.planName}</h3>}
        </div>
        <div className="service-plan-actions">
          {!isEditing ? (
            <>
              <button
                type="button"
                onClick={startEditing}
                disabled={disabled}
                className="service-plan-action-btn"
              >
                <Pencil size={13} strokeWidth={1.9} aria-hidden="true" />
                <span>Customize</span>
              </button>
              <button
                type="button"
                onClick={handleRegenerateClick}
                disabled={disabled}
                className="service-plan-action-btn"
                title={`Generate a fresh proposal for ${serviceLabel}`}
              >
                <RefreshCw size={13} strokeWidth={1.9} aria-hidden="true" />
                <span>Regenerate</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={disabled}
                className="service-plan-action-btn is-primary"
              >
                <Check size={13} strokeWidth={2.4} aria-hidden="true" />
                <span>Apply changes</span>
              </button>
              <button
                type="button"
                onClick={handleCancelEdit}
                disabled={disabled}
                className="service-plan-action-btn"
              >
                <span>Cancel</span>
              </button>
            </>
          )}
        </div>
      </div>

      {isEditing && draft ? (
        <div className="service-plan-editor">
          <div className="service-plan-editor-grid">
            <label className="service-plan-field" htmlFor="plan-name-input">
              <span>Plan name</span>
              <input
                id="plan-name-input"
                type="text"
                value={draft.planName}
                maxLength={90}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, planName: e.target.value }))
                }
                disabled={disabled}
              />
            </label>
            <label className="service-plan-field" htmlFor="plan-structure-input">
              <span>Subscription structure</span>
              <select
                id="plan-structure-input"
                value={draft.subscriptionStructure}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    subscriptionStructure: e.target.value,
                  }))
                }
                disabled={disabled}
              >
                {SUBSCRIPTION_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="service-plan-field" htmlFor="plan-timeline-input">
            <span>Recommended timeline</span>
            <input
              id="plan-timeline-input"
              type="text"
              value={draft.recommendedTimeline}
              maxLength={120}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  recommendedTimeline: e.target.value,
                }))
              }
              disabled={disabled}
            />
          </label>

          <label className="service-plan-field" htmlFor="plan-overview-input">
            <span>Project overview</span>
            <textarea
              id="plan-overview-input"
              rows={2}
              maxLength={420}
              value={draft.projectOverview}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  projectOverview: e.target.value,
                }))
              }
              disabled={disabled}
            />
          </label>

          <div className="service-plan-editor-grid">
            <label className="service-plan-field" htmlFor="plan-scope-input">
              <span>Scope of work (one item per line)</span>
              <textarea
                id="plan-scope-input"
                rows={4}
                value={draft.scopeText}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, scopeText: e.target.value }))
                }
                disabled={disabled}
              />
            </label>
            <label
              className="service-plan-field"
              htmlFor="plan-deliverables-input"
            >
              <span>Deliverables (one item per line)</span>
              <textarea
                id="plan-deliverables-input"
                rows={4}
                value={draft.deliverablesText}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    deliverablesText: e.target.value,
                  }))
                }
                disabled={disabled}
              />
            </label>
          </div>

          <label
            className="service-plan-field"
            htmlFor="plan-recommendations-input"
          >
            <span>Optional recommendations (one item per line)</span>
            <textarea
              id="plan-recommendations-input"
              rows={2}
              value={draft.recommendationsText}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  recommendationsText: e.target.value,
                }))
              }
              disabled={disabled}
            />
          </label>

          <p className="service-plan-pricing-lock">
            <strong>Pricing:</strong> {plan.pricing}
          </p>
        </div>
      ) : (
        <>
          <p className="service-plan-overview">{plan.projectOverview}</p>

          <div className="service-plan-meta-strip">
            <div className="service-plan-meta-cell">
              <span className="service-plan-meta-label">Subscription structure</span>
              <strong className="service-plan-meta-value">
                {plan.subscriptionStructure}
              </strong>
              {plan.subscriptionRationale && (
                <span className="service-plan-meta-note">
                  {plan.subscriptionRationale}
                </span>
              )}
            </div>
            <div className="service-plan-meta-cell">
              <span className="service-plan-meta-label">Recommended timeline</span>
              <strong className="service-plan-meta-value">
                {plan.recommendedTimeline}
              </strong>
            </div>
            <div className="service-plan-meta-cell">
              <span className="service-plan-meta-label">Pricing</span>
              <strong className="service-plan-meta-value is-quote">
                Custom quote
              </strong>
              <span className="service-plan-meta-note">
                Confirmed after reviewing your deliverables and timeline.
              </span>
            </div>
          </div>

          <div className="service-plan-lists">
            <div className="service-plan-list-col">
              <span className="service-plan-meta-label">Scope of work</span>
              <ul className="service-plan-list">
                {(plan.scopeOfWork || []).map((item, idx) => (
                  <li key={`${idx}-${item}`}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="service-plan-list-col">
              <span className="service-plan-meta-label">Deliverables</span>
              <ul className="service-plan-list">
                {(plan.deliverables || []).map((item, idx) => (
                  <li key={`${idx}-${item}`}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          {plan.additionalRecommendations?.length > 0 && (
            <div className="service-plan-addons">
              <span className="service-plan-meta-label">
                Additional recommendations
              </span>
              <ul className="service-plan-addon-list">
                {plan.additionalRecommendations.map((item, idx) => (
                  <li key={`${idx}-${item}`}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <p className="service-plan-footnote">
            This draft attaches automatically when you submit your inquiry — edit
            any line with <strong>Customize</strong> if you want to adjust the scope.
          </p>
        </>
      )}
    </section>
  );
}
