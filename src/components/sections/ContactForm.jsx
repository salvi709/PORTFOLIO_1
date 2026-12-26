import React, { useEffect, useRef, useState } from "react";
import {
  Briefcase,
  Check,
  ChevronDown,
  Film,
  Globe,
  GraduationCap,
  Layers,
  MessageSquare,
  Palette,
  PenTool,
  Users,
} from "lucide-react";
import { INQUIRY_CATEGORIES } from "../../config/inquiryTypes";
import useContentRefresh from "../../hooks/useContentRefresh";
import {
  generateServicePlan,
  validateDescription,
  improveDescription,
  submitInquiry,
} from "../../lib/contactApi";
import ServicePlanProposal from "./ServicePlanProposal";

const CATEGORY_ICONS = {
  globe: Globe,
  palette: Palette,
  film: Film,
  penTool: PenTool,
  briefcase: Briefcase,
  graduationCap: GraduationCap,
  users: Users,
  messageSquare: MessageSquare,
  layers: Layers,
};

function formatPlanAsInquiryMessage(plan, priorNote = "") {
  if (!plan || typeof plan !== "object") return "";
  const lines = [];
  const cleanNote = String(priorNote || "").trim();
  if (cleanNote) {
    lines.push(cleanNote, "");
  }
  lines.push(
    `Hi Sarthak, I'm interested in ${plan.serviceType || "your services"} — specifically "${plan.planName}".`,
    "",
    plan.projectOverview
  );

  if (Array.isArray(plan.scopeOfWork) && plan.scopeOfWork.length > 0) {
    lines.push("", "Scope of work:");
    plan.scopeOfWork.forEach((item) => lines.push(`- ${item}`));
  }

  if (Array.isArray(plan.deliverables) && plan.deliverables.length > 0) {
    lines.push("", "Deliverables:");
    plan.deliverables.forEach((item) => lines.push(`- ${item}`));
  }

  lines.push(
    "",
    `Engagement structure: ${plan.subscriptionStructure}`,
    `Suggested timeline: ${plan.recommendedTimeline}`,
    `Pricing: ${plan.pricing}`
  );

  if (
    Array.isArray(plan.additionalRecommendations) &&
    plan.additionalRecommendations.length > 0
  ) {
    lines.push("", "Optional recommendations:");
    plan.additionalRecommendations.forEach((item) => lines.push(`- ${item}`));
  }

  const combined = lines.join("\n").trim();
  return combined.length > 2950 ? `${combined.slice(0, 2947).trim()}...` : combined;
}

export default function ContactForm() {
  const root = useRef(null);
  const dropdownContainerRef = useRef(null);
  const triggerRef = useRef(null);
  const optionRefs = useRef([]);
  useContentRefresh(root);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeOptionIndex, setActiveOptionIndex] = useState(0);

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    inquiryType: "",
    message: "",
    website: "", // Honeypot field
  });

  const [aiState, setAiState] = useState({
    status: "idle", // 'idle' | 'validating' | 'relevant' | 'needs_clarification' | 'spam'
    feedback: "",
    suggestion: null,
    improving: false,
    showSuggestion: false,
    lastCheckedMessage: "",
  });

  const [submitState, setSubmitState] = useState({
    status: "idle", // 'idle' | 'submitting' | 'success' | 'error'
    message: "",
    resultData: null,
  });

  const [planState, setPlanState] = useState({
    status: "idle", // 'idle' | 'loading' | 'ready' | 'error'
    serviceType: "",
    plan: null,
    error: "",
  });

  const planCacheRef = useRef(new Map());
  const planRequestIdRef = useRef(0);
  const planAbortRef = useRef(null);
  const planDebounceRef = useRef(null);
  const messageRef = useRef("");
  const lastAutoMessageRef = useRef("");
  const hasAutoPlanMessageRef = useRef(false);
  const inFlightRef = useRef(false);
  const isSubmitting = submitState.status === "submitting";

  useEffect(() => {
    messageRef.current = formData.message;
  }, [formData.message]);

  useEffect(() => {
    return () => {
      if (planDebounceRef.current) clearTimeout(planDebounceRef.current);
      if (planAbortRef.current) planAbortRef.current.abort();
    };
  }, []);

  const cancelPendingPlan = () => {
    if (planDebounceRef.current) {
      clearTimeout(planDebounceRef.current);
      planDebounceRef.current = null;
    }
    if (planAbortRef.current) {
      planAbortRef.current.abort();
      planAbortRef.current = null;
    }
  };

  const applyGeneratedPlanToMessage = (plan, { forceOverwrite = false } = {}) => {
    if (!plan) return;
    const currentMsg = messageRef.current;
    const trimmedCurrent = currentMsg.trim();
    const isAutoMessage =
      trimmedCurrent.length > 0 && currentMsg === lastAutoMessageRef.current;

    if (!forceOverwrite && trimmedCurrent.length > 0 && !isAutoMessage && !hasAutoPlanMessageRef.current) {
      // Visitor typed a personal brief before selecting a service — preserve it and attach the generated plan
      if (trimmedCurrent.includes(plan.planName)) return;
      const merged = formatPlanAsInquiryMessage(plan, trimmedCurrent);
      lastAutoMessageRef.current = merged;
      hasAutoPlanMessageRef.current = true;
      setFormData((prev) => ({ ...prev, message: merged }));
      setAiState({
        status: "idle",
        feedback: "",
        suggestion: null,
        improving: false,
        showSuggestion: false,
        lastCheckedMessage: "",
      });
      return;
    }

    const formatted = formatPlanAsInquiryMessage(plan);
    lastAutoMessageRef.current = formatted;
    hasAutoPlanMessageRef.current = true;
    setFormData((prev) => ({ ...prev, message: formatted }));
    setAiState({
      status: "idle",
      feedback: "",
      suggestion: null,
      improving: false,
      showSuggestion: false,
      lastCheckedMessage: "",
    });
  };

  const requestServicePlan = (serviceType, { forceRefresh = false } = {}) => {
    if (!serviceType) {
      cancelPendingPlan();
      setPlanState({ status: "idle", serviceType: "", plan: null, error: "" });
      return;
    }

    cancelPendingPlan();

    if (!forceRefresh && planCacheRef.current.has(serviceType)) {
      const cachedPlan = planCacheRef.current.get(serviceType);
      setPlanState({
        status: "ready",
        serviceType,
        plan: cachedPlan,
        error: "",
      });
      applyGeneratedPlanToMessage(cachedPlan, {
        forceOverwrite:
          !messageRef.current.trim() ||
          messageRef.current === lastAutoMessageRef.current ||
          hasAutoPlanMessageRef.current,
      });
      return;
    }

    const requestId = ++planRequestIdRef.current;
    const currentDraft = messageRef.current;
    const contextMessage =
      currentDraft &&
      currentDraft !== lastAutoMessageRef.current &&
      !hasAutoPlanMessageRef.current
        ? currentDraft
        : "";
    setPlanState({ status: "loading", serviceType, plan: null, error: "" });

    planDebounceRef.current = setTimeout(async () => {
      planDebounceRef.current = null;
      const controller = new AbortController();
      planAbortRef.current = controller;

      try {
        const res = await generateServicePlan({
          inquiryType: serviceType,
          message: contextMessage,
          signal: controller.signal,
        });

        if (planRequestIdRef.current !== requestId) return;

        if (res?.ok && res.plan) {
          planCacheRef.current.set(serviceType, res.plan);
          setPlanState({
            status: "ready",
            serviceType,
            plan: res.plan,
            error: "",
          });
          applyGeneratedPlanToMessage(res.plan, {
            forceOverwrite:
              forceRefresh ||
              !contextMessage.trim() ||
              hasAutoPlanMessageRef.current,
          });
        } else {
          setPlanState({
            status: "error",
            serviceType,
            plan: null,
            error:
              res?.error ||
              "A tailored proposal couldn't be drafted right now. You can continue with your inquiry below.",
          });
        }
      } catch (err) {
        if (err?.cancelled || planRequestIdRef.current !== requestId) return;
        setPlanState({
          status: "error",
          serviceType,
          plan: null,
          error:
            err?.message ||
            "A tailored proposal couldn't be drafted right now. You can continue with your inquiry below.",
        });
      } finally {
        if (planAbortRef.current === controller) {
          planAbortRef.current = null;
        }
      }
    }, forceRefresh ? 0 : 280);
  };

  const handleUpdateServicePlan = (updatedPlan) => {
    if (!updatedPlan) return;
    if (planState.serviceType) {
      planCacheRef.current.set(planState.serviceType, updatedPlan);
    }
    setPlanState((prev) => ({
      ...prev,
      status: "ready",
      plan: updatedPlan,
      error: "",
    }));
    applyGeneratedPlanToMessage(updatedPlan, { forceOverwrite: true });
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));

    if (submitState.status === "error") {
      setSubmitState({ status: "idle", message: "", resultData: null });
    }

    if (name === "message" && !value.trim()) {
      hasAutoPlanMessageRef.current = false;
      lastAutoMessageRef.current = "";
    }

    if (name === "message" && aiState.status !== "idle") {
      if (Math.abs(value.length - aiState.lastCheckedMessage.length) > 10) {
        setAiState((prev) => ({
          ...prev,
          status: "idle",
          feedback: "",
          suggestion: null,
          showSuggestion: false,
        }));
      }
    }
  };

  const selectedCategoryIndex = INQUIRY_CATEGORIES.findIndex(
    (category) => category.value === formData.inquiryType
  );
  const selectedCategory =
    selectedCategoryIndex >= 0 ? INQUIRY_CATEGORIES[selectedCategoryIndex] : null;
  const SelectedIcon = selectedCategory
    ? CATEGORY_ICONS[selectedCategory.icon] || Layers
    : Layers;

  useEffect(() => {
    if (!dropdownOpen) return undefined;

    const handleOutsidePointer = (event) => {
      if (
        dropdownContainerRef.current &&
        !dropdownContainerRef.current.contains(event.target)
      ) {
        setDropdownOpen(false);
      }
    };

    document.addEventListener("pointerdown", handleOutsidePointer);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointer);
    };
  }, [dropdownOpen]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const focusIdx = selectedCategoryIndex >= 0 ? selectedCategoryIndex : activeOptionIndex;
    const timer = window.requestAnimationFrame(() => {
      optionRefs.current[focusIdx]?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(timer);
  }, [dropdownOpen]);

  const openDropdownAt = (index) => {
    if (isSubmitting) return;
    const bounded = Math.max(0, Math.min(INQUIRY_CATEGORIES.length - 1, index));
    setActiveOptionIndex(bounded);
    setDropdownOpen(true);
  };

  const handleToggleDropdown = () => {
    if (isSubmitting) return;
    if (dropdownOpen) {
      setDropdownOpen(false);
      return;
    }
    openDropdownAt(selectedCategoryIndex >= 0 ? selectedCategoryIndex : 0);
  };

  const handleSelectInquiryType = (value) => {
    if (isSubmitting) return;
    const isChangingService = value !== formData.inquiryType;
    setFormData((prev) => ({ ...prev, inquiryType: value }));
    setDropdownOpen(false);
    if (submitState.status === "error") {
      setSubmitState({ status: "idle", message: "", resultData: null });
    }
    if (isChangingService) {
      requestServicePlan(value);
    }
    window.requestAnimationFrame(() => {
      triggerRef.current?.focus({ preventScroll: true });
    });
  };

  const handleTriggerKeyDown = (e) => {
    if (isSubmitting) return;
    if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (dropdownOpen && (e.key === "Enter" || e.key === " ")) {
        setDropdownOpen(false);
      } else {
        openDropdownAt(selectedCategoryIndex >= 0 ? selectedCategoryIndex : 0);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      openDropdownAt(
        selectedCategoryIndex >= 0
          ? selectedCategoryIndex
          : INQUIRY_CATEGORIES.length - 1
      );
    } else if (e.key === "Escape" && dropdownOpen) {
      e.preventDefault();
      setDropdownOpen(false);
    }
  };

  const handleOptionKeyDown = (e, index) => {
    const total = INQUIRY_CATEGORIES.length;
    let nextIndex = null;

    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIndex = (index + 1) % total;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIndex = (index - 1 + total) % total;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = total - 1;
    } else if (e.key === "Escape") {
      e.preventDefault();
      setDropdownOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
      return;
    } else if (e.key === "Tab") {
      setDropdownOpen(false);
      return;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      setActiveOptionIndex(nextIndex);
      optionRefs.current[nextIndex]?.focus({ preventScroll: true });
    }
  };

  const handleDescriptionBlur = async () => {
    const msg = formData.message.trim();
    if (
      msg.length < 5 ||
      msg === aiState.lastCheckedMessage ||
      (lastAutoMessageRef.current && formData.message === lastAutoMessageRef.current) ||
      aiState.status === "validating"
    ) {
      return;
    }

    setAiState((prev) => ({ ...prev, status: "validating" }));

    try {
      const result = await validateDescription({
        message: msg,
        inquiryType: formData.inquiryType || "General inquiry",
      });

      const classification = result.classification || "RELEVANT";
      const statusMap = {
        RELEVANT: "relevant",
        NEEDS_CLARIFICATION: "needs_clarification",
        SPAM_OR_IRRELEVANT: "spam",
      };

      const isUnavailable =
        result.aiAvailable === false &&
        classification !== "SPAM_OR_IRRELEVANT" &&
        classification !== "NEEDS_CLARIFICATION";

      setAiState({
        status: isUnavailable
          ? "unavailable"
          : statusMap[classification] || "relevant",
        feedback:
          result.feedback ||
          (isUnavailable
            ? "Automated review is unavailable right now. You can still submit your inquiry directly."
            : classification === "RELEVANT"
              ? "Inquiry looks relevant and clear."
              : "Could you tell me a little more about what you're looking to build?"),
        suggestion: result.suggestion || null,
        improving: false,
        showSuggestion: Boolean(
          classification === "NEEDS_CLARIFICATION" &&
            result.aiAvailable !== false &&
            result.suggestion
        ),
        lastCheckedMessage: msg,
      });
    } catch {
      setAiState((prev) => ({
        ...prev,
        status: "idle",
        feedback: "",
      }));
    }
  };

  const handleImproveDescription = async () => {
    if (!formData.message.trim() || aiState.improving) return;

    setAiState((prev) => ({ ...prev, improving: true }));

    try {
      const res = await improveDescription({
        message: formData.message,
        inquiryType: formData.inquiryType || "General inquiry",
      });

      if (res && res.improvedText) {
        setAiState((prev) => ({
          ...prev,
          improving: false,
          suggestion: res.improvedText,
          showSuggestion: true,
        }));
      } else {
        setAiState((prev) => ({
          ...prev,
          improving: false,
          showSuggestion: false,
          feedback:
            "Could not generate a suggestion right now. Please continue writing your message.",
        }));
      }
    } catch (err) {
      setAiState((prev) => ({
        ...prev,
        improving: false,
        showSuggestion: false,
        feedback:
          err?.message ||
          "Could not generate suggestion right now. Please continue writing your message.",
      }));
    }
  };

  const handleApplySuggestion = () => {
    if (!aiState.suggestion) return;
    setFormData((prev) => ({ ...prev, message: aiState.suggestion }));
    setAiState({
      status: "relevant",
      feedback: "Updated with suggested clarification. Ready to submit.",
      suggestion: null,
      improving: false,
      showSuggestion: false,
      lastCheckedMessage: aiState.suggestion,
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (inFlightRef.current || isSubmitting) return;

    const name = formData.name.trim();
    const email = formData.email.trim();
    const phone = formData.phone.trim();
    const inquiryType = formData.inquiryType.trim();
    const message = formData.message.trim();

    if (!name || name.length < 2) {
      setSubmitState({
        status: "error",
        message: "Please enter your full name (at least 2 characters).",
        resultData: null,
      });
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!email || !emailRegex.test(email)) {
      setSubmitState({
        status: "error",
        message: "Please enter a valid email address.",
        resultData: null,
      });
      return;
    }

    if (phone) {
      const digits = phone.replace(/\D/g, "");
      if (!/^[+\d\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
        setSubmitState({
          status: "error",
          message:
            "Phone number looks invalid. Enter 7–15 digits or leave the optional field blank.",
          resultData: null,
        });
        return;
      }
    }

    if (!inquiryType) {
      setSubmitState({
        status: "error",
        message: "Please select an inquiry type before submitting.",
        resultData: null,
      });
      setDropdownOpen(false);
      triggerRef.current?.focus();
      return;
    }

    if (!message || message.length < 10) {
      setSubmitState({
        status: "error",
        message:
          "Please share at least 10 characters describing your inquiry so I have enough context.",
        resultData: null,
      });
      return;
    }

    if (aiState.status === "spam") {
      setSubmitState({
        status: "error",
        message:
          "This form is dedicated to project collaborations and genuine inquiries. Please adjust your message.",
        resultData: null,
      });
      return;
    }

    inFlightRef.current = true;
    setSubmitState({
      status: "submitting",
      message: "Saving and sending your inquiry...",
      resultData: null,
    });

    try {
      const isUntouchedAutoPlan =
        planState.status === "ready" &&
        planState.serviceType === inquiryType &&
        Boolean(lastAutoMessageRef.current) &&
        formData.message === lastAutoMessageRef.current;

      let currentAiValidation = null;
      if (isUntouchedAutoPlan) {
        currentAiValidation = {
          classification: "RELEVANT",
          feedback: "Prepared from the selected service proposal.",
        };
      } else if (aiState.status === "idle" || aiState.lastCheckedMessage !== message) {
        const check = await validateDescription({
          message,
          inquiryType,
        });
        if (check.classification === "SPAM_OR_IRRELEVANT") {
          setAiState({
            status: "spam",
            feedback: check.feedback,
            suggestion: null,
            improving: false,
            showSuggestion: false,
            lastCheckedMessage: message,
          });
          setSubmitState({
            status: "error",
            message:
              check.feedback ||
              "This form is dedicated to project collaborations and genuine inquiries.",
            resultData: null,
          });
          return;
        }
        currentAiValidation = check;
      } else {
        currentAiValidation = {
          classification:
            aiState.status === "needs_clarification"
              ? "NEEDS_CLARIFICATION"
              : "RELEVANT",
          feedback: aiState.feedback,
        };
      }

      const attachedPlan =
        planState.status === "ready" &&
        planState.serviceType === inquiryType &&
        planState.plan
          ? planState.plan
          : null;

      const response = await submitInquiry({
        name,
        email,
        phone,
        inquiryType,
        message,
        honeypot: formData.website,
        aiValidation: currentAiValidation,
        servicePlan: attachedPlan,
      });

      if (response && response.ok) {
        const submittedSummary = {
          ...response,
          submittedName: name,
          submittedEmail: email,
          submittedInquiryType: response.inquiryType || inquiryType,
          submittedPlanName:
            response.attachedPlanName || attachedPlan?.planName || null,
        };
        cancelPendingPlan();
        planCacheRef.current.clear();
        lastAutoMessageRef.current = "";
        hasAutoPlanMessageRef.current = false;
        setPlanState({ status: "idle", serviceType: "", plan: null, error: "" });
        setFormData({
          name: "",
          email: "",
          phone: "",
          inquiryType: "",
          message: "",
          website: "",
        });
        setDropdownOpen(false);
        setAiState({
          status: "idle",
          feedback: "",
          suggestion: null,
          improving: false,
          showSuggestion: false,
          lastCheckedMessage: "",
        });
        setSubmitState({
          status: "success",
          message:
            response.message ||
            "Your inquiry has been received. I'll get back to you soon.",
          resultData: submittedSummary,
        });
      } else {
        throw new Error(
          response?.error ||
            "Something went wrong while submitting your inquiry. Please try again."
        );
      }
    } catch (err) {
      setSubmitState({
        status: "error",
        message:
          err?.message ||
          "Something went wrong while submitting your inquiry. Please try again.",
        resultData: null,
      });
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleReset = () => {
    cancelPendingPlan();
    planCacheRef.current.clear();
    lastAutoMessageRef.current = "";
    hasAutoPlanMessageRef.current = false;
    setPlanState({ status: "idle", serviceType: "", plan: null, error: "" });
    setFormData({
      name: "",
      email: "",
      phone: "",
      inquiryType: "",
      message: "",
      website: "",
    });
    setDropdownOpen(false);
    setAiState({
      status: "idle",
      feedback: "",
      suggestion: null,
      improving: false,
      showSuggestion: false,
      lastCheckedMessage: "",
    });
    setSubmitState({
      status: "idle",
      message: "",
      resultData: null,
    });
  };

  const emailFailedAfterSave =
    submitState.resultData?.emailStatus === "failed";

  return (
    <div ref={root} className="contact-form-extension" data-story-extra>
      {submitState.status === "success" ? (
        <div className="contact-result-card success" role="status">
          <h3 className="contact-result-heading">Inquiry Received.</h3>
          <p className="contact-result-body">
            {submitState.message}{" "}
            {submitState.resultData?.submittedEmail ? (
              <>
                Expect a reply at <em>{submitState.resultData.submittedEmail}</em>
                {submitState.resultData?.submittedName
                  ? `, ${submitState.resultData.submittedName}`
                  : ""}
                .
              </>
            ) : null}
          </p>
          {emailFailedAfterSave && (
            <p className="contact-email-warning">
              Note: Your inquiry was saved safely, though the automatic email
              notification could not be sent right now.
            </p>
          )}
          <div className="contact-result-meta">
            <span>
              Submission ID:{" "}
              <strong>{submitState.resultData?.submissionId || "Recorded"}</strong>
            </span>
            <span>
              Date &amp; Time:{" "}
              <strong>{submitState.resultData?.timestamp || "Just now"}</strong>
            </span>
            <span>
              Inquiry Type:{" "}
              <strong>
                {submitState.resultData?.submittedInquiryType ||
                  submitState.resultData?.inquiryType ||
                  "General inquiry"}
              </strong>
            </span>
            {submitState.resultData?.submittedPlanName && (
              <span>
                Proposal Attached:{" "}
                <strong>{submitState.resultData.submittedPlanName}</strong>
              </span>
            )}
            <span>
              Status:{" "}
              <strong className="contact-meta-status">
                {submitState.resultData?.submissionStatus || "New"}
              </strong>
            </span>
          </div>
          <div className="contact-result-actions">
            <button
              type="button"
              onClick={handleReset}
              className="ai-btn-sm"
              aria-label="Send another inquiry"
            >
              Send another inquiry ↗
            </button>
          </div>
        </div>
      ) : (
        <form
          className="contact-form"
          onSubmit={handleSubmit}
          noValidate
          aria-busy={isSubmitting}
        >
          {/* Honeypot field for bot protection */}
          <input
            type="text"
            name="website"
            value={formData.website}
            onChange={handleChange}
            tabIndex={-1}
            autoComplete="off"
            className="contact-honeypot"
            aria-hidden="true"
          />

          {/* Row 1: Full Name and Email Address */}
          <div className="contact-form-grid">
            <label htmlFor="contact-name">
              Full name *
              <input
                id="contact-name"
                name="name"
                value={formData.name}
                onChange={handleChange}
                autoComplete="name"
                required
                maxLength={100}
                placeholder="What should I call you?"
                disabled={isSubmitting}
              />
            </label>
            <label htmlFor="contact-email">
              Email address *
              <input
                id="contact-email"
                name="email"
                type="email"
                value={formData.email}
                onChange={handleChange}
                autoComplete="email"
                required
                maxLength={254}
                placeholder="Where the reply should land"
                disabled={isSubmitting}
              />
            </label>
          </div>

          {/* Row 2: Phone Number (optional) */}
          <div className="contact-form-grid contact-form-grid-single">
            <label htmlFor="contact-phone">
              Phone number (optional)
              <input
                id="contact-phone"
                name="phone"
                type="tel"
                value={formData.phone}
                onChange={handleChange}
                autoComplete="tel"
                maxLength={25}
                placeholder="e.g. +91 98765 43210"
                disabled={isSubmitting}
              />
            </label>
          </div>

          {/* Row 3: Theme-Matched Interactive Inquiry Type Dropdown */}
          <fieldset className="inquiry-type-fieldset" disabled={isSubmitting}>
            <legend className="inquiry-type-legend">
              <span id="inquiry-type-label">What are we talking about? *</span>
              <span className="inquiry-type-hint">
                {selectedCategory ? "Click to change" : "Choose one"}
              </span>
            </legend>
            <div
              ref={dropdownContainerRef}
              className={`inquiry-dropdown${dropdownOpen ? " is-open" : ""}`}
            >
              <button
                ref={triggerRef}
                type="button"
                id="inquiry-type-trigger"
                aria-labelledby="inquiry-type-label inquiry-type-trigger-text"
                aria-haspopup="listbox"
                aria-expanded={dropdownOpen}
                aria-controls="inquiry-type-listbox"
                onClick={handleToggleDropdown}
                onKeyDown={handleTriggerKeyDown}
                disabled={isSubmitting}
                className={`inquiry-dropdown-trigger${selectedCategory ? " has-selection" : ""}${dropdownOpen ? " is-open" : ""}${submitState.status === "error" && !formData.inquiryType ? " has-error" : ""}`}
              >
                <span className="inquiry-dropdown-value">
                  <span className="inquiry-type-icon" aria-hidden="true">
                    <SelectedIcon size={17} strokeWidth={1.9} />
                  </span>
                  <span id="inquiry-type-trigger-text" className="inquiry-type-copy">
                    <span
                      className={`inquiry-type-title${!selectedCategory ? " is-placeholder" : ""}`}
                    >
                      {selectedCategory
                        ? selectedCategory.label
                        : "Select an inquiry topic"}
                    </span>
                    <span className="inquiry-type-desc">
                      {selectedCategory
                        ? selectedCategory.description
                        : "Website, UI/UX, video, graphic design, freelance & more"}
                    </span>
                  </span>
                </span>
                <span className="inquiry-dropdown-chevron" aria-hidden="true">
                  <ChevronDown size={16} strokeWidth={2.1} />
                </span>
              </button>

              {dropdownOpen && (
                <div className="inquiry-dropdown-menu">
                  <div
                    id="inquiry-type-listbox"
                    className="inquiry-dropdown-grid"
                    role="listbox"
                    aria-labelledby="inquiry-type-label"
                  >
                    {INQUIRY_CATEGORIES.map((category, index) => {
                      const Icon = CATEGORY_ICONS[category.icon] || Layers;
                      const isSelected = formData.inquiryType === category.value;

                      return (
                        <button
                          key={category.value}
                          ref={(el) => {
                            optionRefs.current[index] = el;
                          }}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          tabIndex={activeOptionIndex === index ? 0 : -1}
                          onClick={() => handleSelectInquiryType(category.value)}
                          onKeyDown={(e) => handleOptionKeyDown(e, index)}
                          onMouseEnter={() => setActiveOptionIndex(index)}
                          className={`inquiry-type-card inquiry-dropdown-option${isSelected ? " selected" : ""}`}
                          disabled={isSubmitting}
                        >
                          <span className="inquiry-type-icon" aria-hidden="true">
                            <Icon size={16} strokeWidth={1.85} />
                          </span>
                          <span className="inquiry-type-copy">
                            <span className="inquiry-type-title">{category.label}</span>
                            <span className="inquiry-type-desc">
                              {category.description}
                            </span>
                          </span>
                          <span className="inquiry-type-check" aria-hidden="true">
                            {isSelected && <Check size={12} strokeWidth={2.75} />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </fieldset>

          {/* Dynamic AI-Generated Service Proposal / Subscription */}
          <ServicePlanProposal
            serviceLabel={selectedCategory?.label || formData.inquiryType}
            status={planState.status}
            plan={planState.plan}
            errorMessage={planState.error}
            disabled={isSubmitting}
            onUpdatePlan={handleUpdateServicePlan}
            onRegenerate={() =>
              requestServicePlan(formData.inquiryType, { forceRefresh: true })
            }
          />

          {/* Row 4: Message */}
          <label htmlFor="contact-message">
            Message *
            <textarea
              id="contact-message"
              name="message"
              value={formData.message}
              onChange={handleChange}
              onBlur={handleDescriptionBlur}
              required
              minLength={10}
              maxLength={3000}
              rows={5}
              placeholder="Share the idea, goals, or timeline. A rough brief is completely fine."
              disabled={isSubmitting}
            />
          </label>

          {aiState.status === "validating" && (
            <div className="ai-status-indicator analyzing" aria-live="polite">
              <span className="spinner-dot" /> Reviewing inquiry details...
            </div>
          )}

          {aiState.status === "relevant" && (
            <div className="ai-status-indicator relevant" aria-live="polite">
              <span>✓</span> {aiState.feedback || "Ready to submit"}
            </div>
          )}

          {aiState.status === "unavailable" && (
            <div className="ai-status-indicator analyzing" aria-live="polite">
              {aiState.feedback ||
                "Automated review is unavailable right now. You can still submit your inquiry directly."}
            </div>
          )}

          {aiState.status === "needs_clarification" && (
            <div className="ai-feedback-box clarification" aria-live="polite">
              <div className="ai-feedback-header">
                <span className="text-lavender-electric">Clarification note</span>
                <button
                  type="button"
                  onClick={handleImproveDescription}
                  disabled={aiState.improving}
                  className="ai-btn-sm"
                  title="Refine clarity while preserving your exact meaning"
                >
                  {aiState.improving ? "Refining..." : "Refine message"}
                </button>
              </div>
              <p className="ai-feedback-message">
                {aiState.feedback ||
                  "Could you tell me a little more about what you're looking to build?"}
              </p>

              {aiState.showSuggestion && aiState.suggestion && (
                <div className="ai-suggestion-preview">
                  <p className="text-xs font-semibold text-offwhite mb-1">
                    Suggested revision:
                  </p>
                  <p className="text-sm italic text-secondary">
                    &ldquo;{aiState.suggestion}&rdquo;
                  </p>
                  <div className="ai-suggestion-actions">
                    <button
                      type="button"
                      onClick={handleApplySuggestion}
                      className="ai-btn-sm primary"
                    >
                      Apply revision ↗
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAiState((prev) => ({ ...prev, showSuggestion: false }))
                      }
                      className="ai-btn-sm"
                    >
                      Keep original
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {aiState.status === "spam" && (
            <div className="ai-feedback-box warning" role="alert">
              <div className="ai-feedback-header text-red-400">
                Notice: Inquiry Scope
              </div>
              <p className="ai-feedback-message text-offwhite-muted">
                {aiState.feedback ||
                  "This form is dedicated to project collaborations and creative work."}
              </p>
            </div>
          )}

          {submitState.status === "error" && (
            <div className="contact-result-card error" role="alert">
              <p className="contact-error-title">Submission notice:</p>
              <p className="contact-error-body">{submitState.message}</p>
              <div className="contact-error-actions">
                <button
                  type="submit"
                  className="ai-btn-sm primary"
                  disabled={isSubmitting}
                >
                  Retry submission ↗
                </button>
              </div>
            </div>
          )}

          <div className="contact-form-action">
            <button
              type="submit"
              className="contact-submit-btn"
              disabled={isSubmitting}
              aria-describedby="inquiry-workflow"
            >
              {isSubmitting ? (
                <>
                  <span className="spinner-dot" aria-hidden="true" />
                  <span>Sending inquiry...</span>
                </>
              ) : (
                <>
                  <span>Submit inquiry</span>
                  <span className="contact-submit-arrow" aria-hidden="true">
                    ↗
                  </span>
                </>
              )}
            </button>
            <p id="inquiry-workflow">
              One step saves your inquiry and notifies Sarthak directly.
              <br />
              Direct Gmail, phone, WhatsApp, and social links sit just below.
            </p>
          </div>

          <p className="contact-privacy-note">
            Privacy notice: Your name, contact details, and inquiry message are collected solely to
            review and respond to your message. No credentials are exposed in the browser.
          </p>
        </form>
      )}
    </div>
  );
}
