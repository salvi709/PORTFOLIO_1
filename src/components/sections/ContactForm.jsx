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
  draftInquiryMessage,
  validateDescription,
  improveDescription,
  submitInquiry,
} from "../../lib/contactApi";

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

const AUTO_CHECK_DEBOUNCE_MS = 1200;

function isClearlyInvalidMessage(raw) {
  const text = String(raw || "").trim();
  if (text.length < 10) return true;
  const lower = text.toLowerCase();
  const spamPatterns = [
    /viagra|casino|crypto|forex|loan|seo ranking|backlinks|whatsapp\s*\+/i,
    /https?:\/\/[^\s]+(?:\.ru|\.xyz|\.top|\.click)/i,
  ];
  if (spamPatterns.some((re) => re.test(lower))) return true;
  if (/([a-z0-9])\1{6,}/i.test(lower)) return true;
  if (lower.length > 18 && !lower.includes(" ") && !lower.includes("\n")) return true;

  const lettersOnly = lower.replace(/[^a-z]/g, "");
  if (lettersOnly.length < 3) return true;

  const tokens = lower.split(/\s+/).filter(Boolean);
  if (
    tokens.length <= 2 &&
    /(?:asdf|sdfg|dfgh|fghj|ghjk|hjkl|qwer|wert|erty|rtyu|tyui|yuio|uiop|zxcv|xcvb|cvbn|vbnm)/i.test(
      lower
    ) &&
    lettersOnly.length >= 6
  ) {
    return true;
  }
  if (
    tokens.some((tok) => {
      const clean = tok.replace(/[^a-z]/g, "");
      return clean.length >= 8 && !/[aeiouy]/i.test(clean);
    })
  ) {
    return true;
  }
  return false;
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

  const [draftState, setDraftState] = useState({
    status: "idle", // 'idle' | 'loading' | 'ready' | 'pending_apply' | 'error'
    source: "", // '' | 'service' | 'improve' | 'regenerate'
    serviceType: "",
    feedback: "",
    error: "",
    canUndo: false,
  });

  const draftCacheRef = useRef(new Map());
  const draftRequestIdRef = useRef(0);
  const draftAbortRef = useRef(null);
  const draftDebounceRef = useRef(null);
  const messageRef = useRef("");
  const isTextareaFocusedRef = useRef(false);
  const pendingEditRef = useRef(null);
  const lastAutoMessageRef = useRef("");
  const lastCheckedSourceRef = useRef("");
  const previousMessageRef = useRef("");
  const inFlightRef = useRef(false);
  const isSubmitting = submitState.status === "submitting";

  useEffect(() => {
    messageRef.current = formData.message;
  }, [formData.message]);

  useEffect(() => {
    return () => {
      if (draftDebounceRef.current) clearTimeout(draftDebounceRef.current);
      if (draftAbortRef.current) draftAbortRef.current.abort();
    };
  }, []);

  const cancelPendingDraft = () => {
    if (draftDebounceRef.current) {
      clearTimeout(draftDebounceRef.current);
      draftDebounceRef.current = null;
    }
    if (draftAbortRef.current) {
      draftAbortRef.current.abort();
      draftAbortRef.current = null;
    }
    draftRequestIdRef.current += 1;
  };

  const resetDraftTracking = () => {
    cancelPendingDraft();
    draftCacheRef.current.clear();
    pendingEditRef.current = null;
    lastAutoMessageRef.current = "";
    lastCheckedSourceRef.current = "";
    previousMessageRef.current = "";
    setDraftState({
      status: "idle",
      source: "",
      serviceType: "",
      feedback: "",
      error: "",
      canUndo: false,
    });
  };

  const clearAiFeedback = () => {
    setAiState({
      status: "idle",
      feedback: "",
      suggestion: null,
      improving: false,
      showSuggestion: false,
      lastCheckedMessage: "",
    });
  };

  const applyPendingEdit = (editObj = pendingEditRef.current) => {
    if (!editObj || !editObj.improvedText) return false;
    const currentRaw = messageRef.current;
    if (currentRaw.trim() !== editObj.sourceText) {
      pendingEditRef.current = null;
      return false;
    }
    pendingEditRef.current = null;
    const nextText = editObj.improvedText;
    const changed = nextText !== editObj.sourceText;
    if (changed) {
      previousMessageRef.current = currentRaw;
      setFormData((prev) => ({ ...prev, message: nextText }));
    }
    lastAutoMessageRef.current = nextText;
    lastCheckedSourceRef.current = nextText;
    clearAiFeedback();
    setDraftState({
      status: "ready",
      source: "improve",
      serviceType: formData.inquiryType,
      feedback:
        editObj.feedback ||
        (changed
          ? "Message polished — feel free to edit it."
          : "Message looks clear — ready to submit."),
      error: "",
      canUndo: changed,
    });
    return true;
  };

  const requestAutoMessage = (
    serviceType,
    { forceRefresh = false, variation = false, forceEmptyContext = false } = {}
  ) => {
    if (!serviceType) {
      cancelPendingDraft();
      pendingEditRef.current = null;
      setDraftState({
        status: "idle",
        source: "",
        serviceType: "",
        feedback: "",
        error: "",
        canUndo: false,
      });
      return;
    }

    cancelPendingDraft();
    pendingEditRef.current = null;

    const currentDraft = messageRef.current;
    const trimmedCurrent = currentDraft.trim();
    const hasUserText =
      !forceEmptyContext &&
      trimmedCurrent.length > 0 &&
      currentDraft !== lastAutoMessageRef.current;

    if (!forceRefresh && !hasUserText && draftCacheRef.current.has(serviceType)) {
      const cachedMessage = draftCacheRef.current.get(serviceType);
      lastAutoMessageRef.current = cachedMessage;
      lastCheckedSourceRef.current = cachedMessage;
      previousMessageRef.current = "";
      setFormData((prev) => ({ ...prev, message: cachedMessage }));
      clearAiFeedback();
      setDraftState({
        status: "ready",
        source: "service",
        serviceType,
        feedback: "Draft ready — feel free to edit it.",
        error: "",
        canUndo: false,
      });
      return;
    }

    const requestId = draftRequestIdRef.current;
    setDraftState({
      status: "loading",
      source: variation ? "regenerate" : hasUserText ? "improve" : "service",
      serviceType,
      feedback: "",
      error: "",
      canUndo: false,
    });

    draftDebounceRef.current = setTimeout(async () => {
      draftDebounceRef.current = null;
      const controller = new AbortController();
      draftAbortRef.current = controller;

      try {
        const res = await draftInquiryMessage({
          inquiryType: serviceType,
          message: hasUserText ? trimmedCurrent : "",
          variation,
          signal: controller.signal,
        });

        if (draftRequestIdRef.current !== requestId) return;

        if (res?.ok && res.message) {
          const nextMessage = res.message.trim();
          previousMessageRef.current =
            hasUserText || (variation && currentDraft) ? currentDraft : "";
          if (!hasUserText && !variation) {
            draftCacheRef.current.set(serviceType, nextMessage);
          }
          lastAutoMessageRef.current = nextMessage;
          lastCheckedSourceRef.current = nextMessage;
          setFormData((prev) => ({ ...prev, message: nextMessage }));
          clearAiFeedback();
          setDraftState({
            status: "ready",
            source: variation ? "regenerate" : hasUserText ? "improve" : "service",
            serviceType,
            feedback: hasUserText
              ? "Message polished — feel free to edit it."
              : variation
                ? "Generated a new version — feel free to edit it."
                : "Draft ready — feel free to edit it.",
            error: "",
            canUndo: Boolean(previousMessageRef.current),
          });
        } else {
          setDraftState({
            status: "error",
            source: variation ? "regenerate" : hasUserText ? "improve" : "service",
            serviceType,
            feedback: "",
            error:
              res?.error ||
              "Could not draft a message right now. You can write your message manually below.",
            canUndo: false,
          });
        }
      } catch (err) {
        if (err?.cancelled || draftRequestIdRef.current !== requestId) return;
        setDraftState({
          status: "error",
          source: variation ? "regenerate" : hasUserText ? "improve" : "service",
          serviceType,
          feedback: "",
          error:
            err?.message ||
            "Could not draft a message right now. You can write your message manually below.",
          canUndo: false,
        });
      } finally {
        if (draftAbortRef.current === controller) {
          draftAbortRef.current = null;
        }
      }
    }, forceRefresh ? 0 : 250);
  };

  const handleUndoDraft = () => {
    const restored = previousMessageRef.current;
    previousMessageRef.current = "";
    pendingEditRef.current = null;
    lastAutoMessageRef.current = "";
    lastCheckedSourceRef.current = restored.trim();
    setFormData((prev) => ({ ...prev, message: restored }));
    clearAiFeedback();
    setDraftState({
      status: "idle",
      source: "",
      serviceType: "",
      feedback: "",
      error: "",
      canUndo: false,
    });
  };

  const handleRegenerateDraft = () => {
    if (!formData.inquiryType || isSubmitting || draftState.status === "loading") return;
    requestAutoMessage(formData.inquiryType, {
      forceRefresh: true,
      variation: true,
      forceEmptyContext: true,
    });
  };

  const handleRetryDraft = () => {
    if (draftState.source === "improve" && messageRef.current.trim().length >= 3) {
      void runAutoImprove(messageRef.current.trim(), {
        applyImmediately: !isTextareaFocusedRef.current,
      });
      return;
    }
    if (formData.inquiryType) {
      requestAutoMessage(formData.inquiryType, { forceRefresh: true });
    }
  };

  const runAutoImprove = async (
    trimmedMessage,
    { applyImmediately = true } = {}
  ) => {
    if (
      !trimmedMessage ||
      trimmedMessage.length < 3 ||
      inFlightRef.current ||
      isSubmitting
    ) {
      return;
    }

    cancelPendingDraft();
    pendingEditRef.current = null;
    const requestId = draftRequestIdRef.current;
    const controller = new AbortController();
    draftAbortRef.current = controller;
    const rawOriginal = messageRef.current;
    const serviceContext = formData.inquiryType || "General inquiry";

    setDraftState({
      status: "loading",
      source: "improve",
      serviceType: formData.inquiryType,
      feedback: "",
      error: "",
      canUndo: false,
    });

    try {
      const res = await improveDescription({
        message: trimmedMessage,
        inquiryType: serviceContext,
        signal: controller.signal,
      });

      if (draftRequestIdRef.current !== requestId) return;
      // Never overwrite if the visitor typed newer text while the request was running
      if (messageRef.current.trim() !== trimmedMessage) return;

      const improved = String(res?.improvedText || "").trim();
      const feedback =
        res?.feedback ||
        (res?.editStatus === "clear"
          ? "Message looks clear — ready to submit."
          : res?.editStatus === "rewritten"
            ? "Rewritten as a relevant inquiry — please review or edit it."
            : res?.editStatus === "neutral"
              ? "Drafted a short starter inquiry — feel free to add details."
              : "Message polished — feel free to edit it.");

      if (!improved) {
        setDraftState({
          status: "error",
          source: "improve",
          serviceType: formData.inquiryType,
          feedback: "",
          error:
            res?.error ||
            "Could not check your message right now. Please enter a clear, relevant inquiry manually.",
          canUndo: false,
        });
        return;
      }

      if (improved === trimmedMessage || res?.editStatus === "clear") {
        lastCheckedSourceRef.current = trimmedMessage;
        setDraftState({
          status: "ready",
          source: "improve",
          serviceType: formData.inquiryType,
          feedback,
          error: "",
          canUndo: false,
        });
        return;
      }

      const editObj = {
        sourceText: trimmedMessage,
        improvedText: improved,
        editStatus: res?.editStatus || "improved",
        feedback,
      };

      // If visitor is actively typing/focused inside textarea, hold safely until Apply or blur
      if (!applyImmediately && isTextareaFocusedRef.current) {
        pendingEditRef.current = editObj;
        setDraftState({
          status: "pending_apply",
          source: "improve",
          serviceType: formData.inquiryType,
          feedback:
            res?.editStatus === "rewritten" || res?.editStatus === "neutral"
              ? "Suggested rewrite ready — click Apply or finish editing."
              : "Polished version ready — click Apply or finish editing.",
          error: "",
          canUndo: false,
        });
        return;
      }

      previousMessageRef.current = rawOriginal;
      lastCheckedSourceRef.current = improved;
      lastAutoMessageRef.current = improved;
      setFormData((prev) => ({ ...prev, message: improved }));
      clearAiFeedback();
      setDraftState({
        status: "ready",
        source: "improve",
        serviceType: formData.inquiryType,
        feedback,
        error: "",
        canUndo: true,
      });
    } catch (err) {
      if (err?.cancelled || draftRequestIdRef.current !== requestId) return;
      setDraftState({
        status: "error",
        source: "improve",
        serviceType: formData.inquiryType,
        feedback: "",
        error:
          err?.message ||
          "Could not check your message right now. Please enter a clear, relevant inquiry manually.",
        canUndo: false,
      });
    } finally {
      if (draftAbortRef.current === controller) {
        draftAbortRef.current = null;
      }
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));

    if (submitState.status === "error") {
      setSubmitState({ status: "idle", message: "", resultData: null });
    }

    if (name === "message") {
      // Cancel any pending/in-flight check so outdated responses never overwrite newer input
      cancelPendingDraft();
      pendingEditRef.current = null;

      const trimmed = value.trim();
      if (!trimmed) {
        lastAutoMessageRef.current = "";
        lastCheckedSourceRef.current = "";
        previousMessageRef.current = "";
        setDraftState({
          status: "idle",
          source: "",
          serviceType: "",
          feedback: "",
          error: "",
          canUndo: false,
        });
      } else {
        if (draftState.status !== "idle" && value !== lastAutoMessageRef.current) {
          setDraftState({
            status: "idle",
            source: "",
            serviceType: "",
            feedback: "",
            error: "",
            canUndo: false,
          });
        }
        // Debounced automatic check for manually typed/pasted messages
        if (
          trimmed.length >= 3 &&
          value !== lastAutoMessageRef.current &&
          trimmed !== lastCheckedSourceRef.current
        ) {
          draftDebounceRef.current = setTimeout(() => {
            draftDebounceRef.current = null;
            if (messageRef.current.trim() !== trimmed) return;
            void runAutoImprove(trimmed, {
              applyImmediately: !isTextareaFocusedRef.current,
            });
          }, AUTO_CHECK_DEBOUNCE_MS);
        }
      }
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
      requestAutoMessage(value);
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

  const handleDescriptionFocus = () => {
    isTextareaFocusedRef.current = true;
  };

  const handleDescriptionBlur = async () => {
    isTextareaFocusedRef.current = false;
    const msg = formData.message.trim();
    if (inFlightRef.current || isSubmitting) return;

    // Safely apply any edit that completed while the visitor was focused inside the textarea
    if (pendingEditRef.current && pendingEditRef.current.sourceText === msg) {
      applyPendingEdit(pendingEditRef.current);
      return;
    }

    if (
      msg.length < 3 ||
      draftState.status === "loading" ||
      (lastAutoMessageRef.current && formData.message === lastAutoMessageRef.current) ||
      (lastCheckedSourceRef.current && msg === lastCheckedSourceRef.current)
    ) {
      return;
    }

    await runAutoImprove(msg, { applyImmediately: true });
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

    if (!message) {
      setSubmitState({
        status: "error",
        message: "Please write a short inquiry message or select a service to generate one.",
        resultData: null,
      });
      return;
    }

    cancelPendingDraft();
    inFlightRef.current = true;
    setSubmitState({
      status: "submitting",
      message: "Checking and sending your inquiry...",
      resultData: null,
    });

    try {
      const isUntouchedServiceDraft =
        (draftState.status === "ready" || draftState.source === "service" || draftState.source === "regenerate") &&
        Boolean(lastAutoMessageRef.current) &&
        formData.message === lastAutoMessageRef.current;

      const locallyInvalid = isClearlyInvalidMessage(message);

      // If a matching polish is already pending, apply it and ask the visitor to review once
      if (
        pendingEditRef.current &&
        pendingEditRef.current.sourceText === message &&
        locallyInvalid
      ) {
        applyPendingEdit(pendingEditRef.current);
        setSubmitState({
          status: "error",
          message:
            "I updated your message into a clearer inquiry above. Please review it and click Submit again.",
          resultData: null,
        });
        return;
      }

      let currentAiValidation = null;
      if (isUntouchedServiceDraft && !locallyInvalid) {
        currentAiValidation = {
          classification: "RELEVANT",
          feedback: "Short inquiry drafted from selected service.",
        };
      } else {
        const needsCheck =
          locallyInvalid ||
          aiState.status === "spam" ||
          aiState.status === "idle" ||
          aiState.lastCheckedMessage !== message;

        let check = null;
        if (needsCheck && !locallyInvalid) {
          check = await validateDescription({ message, inquiryType });
        }

        const isUnsuitable =
          locallyInvalid ||
          check?.classification === "SPAM_OR_IRRELEVANT" ||
          (check?.classification === "NEEDS_CLARIFICATION" && message.length < 20);

        if (isUnsuitable) {
          // Automatically attempt to rewrite/improve unsuitable text with Groq before blocking
          try {
            const rewrite = await improveDescription({
              message,
              inquiryType,
            });
            const improved = String(rewrite?.improvedText || "").trim();
            if (improved && !isClearlyInvalidMessage(improved)) {
              previousMessageRef.current = formData.message;
              lastAutoMessageRef.current = improved;
              lastCheckedSourceRef.current = improved;
              pendingEditRef.current = null;
              setFormData((prev) => ({ ...prev, message: improved }));
              clearAiFeedback();
              setDraftState({
                status: "ready",
                source: "improve",
                serviceType: inquiryType,
                feedback:
                  rewrite?.feedback ||
                  "Updated into a relevant inquiry — review and click Submit again.",
                error: "",
                canUndo: true,
              });
              setSubmitState({
                status: "error",
                message:
                  "Your message was updated into a clear, relevant inquiry above. Please review it and click Submit again to send.",
                resultData: null,
              });
              return;
            }
          } catch {
            // Fall through to friendly blocking error when Groq is unavailable
          }

          setSubmitState({
            status: "error",
            message:
              "Please enter a meaningful, relevant inquiry describing what you need help with before submitting.",
            resultData: null,
          });
          return;
        }

        if (check) {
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
      }

      const response = await submitInquiry({
        name,
        email,
        phone,
        inquiryType,
        message,
        honeypot: formData.website,
        aiValidation: currentAiValidation,
      });

      if (response && response.ok) {
        const submittedSummary = {
          ...response,
          submittedName: name,
          submittedEmail: email,
          submittedInquiryType: response.inquiryType || inquiryType,
        };
        resetDraftTracking();
        setFormData({
          name: "",
          email: "",
          phone: "",
          inquiryType: "",
          message: "",
          website: "",
        });
        setDropdownOpen(false);
        clearAiFeedback();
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
    resetDraftTracking();
    setFormData({
      name: "",
      email: "",
      phone: "",
      inquiryType: "",
      message: "",
      website: "",
    });
    setDropdownOpen(false);
    clearAiFeedback();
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

          {/* Row 4: Message */}
          <label htmlFor="contact-message">
            Message *
            <textarea
              id="contact-message"
              name="message"
              value={formData.message}
              onChange={handleChange}
              onFocus={handleDescriptionFocus}
              onBlur={handleDescriptionBlur}
              required
              minLength={10}
              maxLength={3000}
              rows={5}
              placeholder="Share the idea, goals, or timeline. A rough brief is completely fine."
              disabled={isSubmitting}
            />
          </label>

          {draftState.status === "loading" && (
            <div className="ai-status-indicator analyzing" aria-live="polite">
              <span className="spinner-dot" />{" "}
              {draftState.source === "improve"
                ? "Checking your message..."
                : draftState.source === "regenerate"
                  ? "Generating another version..."
                  : "Drafting a short inquiry message..."}
            </div>
          )}

          {draftState.status === "pending_apply" && (
            <div className="ai-status-indicator needs-clarification" aria-live="polite">
              <span>{draftState.feedback || "Polished version ready."}</span>
              <button
                type="button"
                onClick={() => applyPendingEdit(pendingEditRef.current)}
                className="ai-btn-sm primary"
                disabled={isSubmitting}
              >
                Apply
              </button>
            </div>
          )}

          {draftState.status === "ready" && (
            <div className="ai-status-indicator relevant" aria-live="polite">
              <span>✓</span>{" "}
              <span>
                {draftState.feedback ||
                  (draftState.source === "improve"
                    ? "Message polished — feel free to edit it."
                    : "Draft ready — feel free to edit it.")}
              </span>
              {draftState.canUndo && (
                <button
                  type="button"
                  onClick={handleUndoDraft}
                  className="ai-btn-sm"
                  disabled={isSubmitting}
                >
                  Undo
                </button>
              )}
              {formData.inquiryType && (
                <button
                  type="button"
                  onClick={handleRegenerateDraft}
                  className="ai-btn-sm"
                  disabled={isSubmitting}
                >
                  Regenerate
                </button>
              )}
            </div>
          )}

          {draftState.status === "idle" && formData.inquiryType && (
            <div className="ai-status-indicator analyzing" aria-live="polite">
              <span>Want a quick draft for {selectedCategory?.label || formData.inquiryType}?</span>
              <button
                type="button"
                onClick={handleRegenerateDraft}
                className="ai-btn-sm"
                disabled={isSubmitting}
              >
                Regenerate
              </button>
            </div>
          )}

          {draftState.status === "error" && (
            <div className="ai-status-indicator analyzing" aria-live="polite">
              <span>{draftState.error}</span>
              <button
                type="button"
                onClick={handleRetryDraft}
                className="ai-btn-sm"
                disabled={isSubmitting}
              >
                Retry
              </button>
            </div>
          )}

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
