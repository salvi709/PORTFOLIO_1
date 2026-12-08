import React, { useRef, useState } from "react";
import { profileConfig, buildMailtoHref } from "../../config/profileConfig";
import useContentRefresh from "../../hooks/useContentRefresh";
import {
  validateDescription,
  improveDescription,
  submitInquiry,
} from "../../lib/contactApi";

const INQUIRY_TYPES = [
  "Freelance opportunity",
  "Website development",
  "UI/UX design",
  "Video editing",
  "Collaboration",
  "Internship opportunity",
  "General inquiry",
  "Other",
];

export default function ContactForm() {
  const root = useRef(null);
  useContentRefresh(root);

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    inquiryType: "",
    subject: "",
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

  const inFlightRef = useRef(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));

    if (submitState.status === "error") {
      setSubmitState({ status: "idle", message: "", resultData: null });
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

  const handleDescriptionBlur = async () => {
    const msg = formData.message.trim();
    if (
      msg.length < 5 ||
      msg === aiState.lastCheckedMessage ||
      aiState.status === "validating"
    ) {
      return;
    }

    setAiState((prev) => ({ ...prev, status: "validating" }));

    try {
      const result = await validateDescription({
        message: msg,
        inquiryType: formData.inquiryType,
      });

      const classification = result.classification || "RELEVANT";
      const statusMap = {
        RELEVANT: "relevant",
        NEEDS_CLARIFICATION: "needs_clarification",
        SPAM_OR_IRRELEVANT: "spam",
      };

      setAiState({
        status: statusMap[classification] || "relevant",
        feedback:
          result.feedback ||
          (classification === "RELEVANT"
            ? "Inquiry looks relevant and clear."
            : "Could you tell me a little more about what you're looking to build?"),
        suggestion: result.suggestion || null,
        improving: false,
        showSuggestion: false,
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
        inquiryType: formData.inquiryType,
      });

      if (res && res.improvedText) {
        setAiState((prev) => ({
          ...prev,
          improving: false,
          suggestion: res.improvedText,
          showSuggestion: true,
        }));
      }
    } catch {
      setAiState((prev) => ({
        ...prev,
        improving: false,
        feedback:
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

    if (inFlightRef.current || submitState.status === "submitting") return;

    const name = formData.name.trim();
    const email = formData.email.trim();
    const phone = formData.phone.trim();
    const inquiryType = formData.inquiryType || "General inquiry";
    const subject = formData.subject.trim();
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

    if (!subject || subject.length < 2) {
      setSubmitState({
        status: "error",
        message: "Please enter a brief subject for your inquiry.",
        resultData: null,
      });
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
      message: "Validating and saving your inquiry...",
      resultData: null,
    });

    try {
      let currentAiValidation = null;
      if (aiState.status === "idle" || aiState.lastCheckedMessage !== message) {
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

      const response = await submitInquiry({
        name,
        email,
        phone,
        inquiryType,
        subject,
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
        setFormData({
          name: "",
          email: "",
          phone: "",
          inquiryType: "",
          subject: "",
          message: "",
          website: "",
        });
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
            "Thank you for reaching out! Your inquiry has been received successfully. I'll get back to you soon.",
          resultData: submittedSummary,
        });
      } else {
        throw new Error(
          response?.error ||
            "Something went wrong while submitting your inquiry. Please try again."
        );
      }
    } catch (err) {
      console.warn("Inquiry submission issue:", err?.message || err);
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

  const getPrefilledMailtoHref = () => {
    const cleanInquiryType = formData.inquiryType || "General inquiry";
    const cleanSubject = formData.subject.trim();
    const subjectLine = cleanSubject
      ? `New Portfolio Inquiry - ${cleanInquiryType} (${cleanSubject})`
      : `New Portfolio Inquiry - ${cleanInquiryType}`;
    const body = [
      "NEW PORTFOLIO INQUIRY",
      "",
      "Hello Sarthak,",
      "",
      "You have received a new inquiry through your portfolio website.",
      "",
      "CLIENT DETAILS",
      `Name: ${formData.name.trim() || "Not provided"}`,
      `Email: ${formData.email.trim() || "Not provided"}`,
      `Phone: ${formData.phone.trim() || "Not provided"}`,
      "",
      "INQUIRY DETAILS",
      `Service: ${cleanInquiryType}`,
      `Message: ${formData.message.trim() || "(Write your inquiry here)"}`,
      "",
      "Regards,",
      formData.name.trim() || "Portfolio Visitor",
    ].join("\n");

    return buildMailtoHref({ subject: subjectLine, body });
  };

  const handleReset = () => {
    setFormData({
      name: "",
      email: "",
      phone: "",
      inquiryType: "",
      subject: "",
      message: "",
      website: "",
    });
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
              <strong className="text-lavender-electric">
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
        <form className="contact-form" onSubmit={handleSubmit} noValidate>
          {/* Honeypot field for bot protection */}
          <input
            type="text"
            name="website"
            value={formData.website}
            onChange={handleChange}
            tabIndex={-1}
            autoComplete="off"
            style={{ display: "none" }}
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
                disabled={submitState.status === "submitting"}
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
                disabled={submitState.status === "submitting"}
              />
            </label>
          </div>

          {/* Row 2: Phone Number (optional) and Inquiry Type */}
          <div className="contact-form-grid">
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
                disabled={submitState.status === "submitting"}
              />
            </label>
            <label htmlFor="contact-type">
              Inquiry type
              <select
                id="contact-type"
                name="inquiryType"
                value={formData.inquiryType}
                onChange={handleChange}
                disabled={submitState.status === "submitting"}
              >
                <option value="">Choose the closest fit</option>
                {INQUIRY_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Row 3: Subject */}
          <label htmlFor="contact-subject">
            Subject *
            <input
              id="contact-subject"
              name="subject"
              value={formData.subject}
              onChange={handleChange}
              required
              maxLength={140}
              placeholder="e.g. Portfolio website build, UI/UX internship, or video edit"
              disabled={submitState.status === "submitting"}
            />
          </label>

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
              disabled={submitState.status === "submitting"}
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
                  {aiState.improving ? "Refining..." : "✨ Improve message"}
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
              <p className="text-sm text-red-300 font-medium mb-2">
                Submission notice:
              </p>
              <p className="text-xs text-secondary mb-3">{submitState.message}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  className="ai-btn-sm primary"
                  disabled={submitState.status === "submitting"}
                >
                  Retry submission ↗
                </button>
                <a href={getPrefilledMailtoHref()} className="ai-btn-sm">
                  Email via Gmail instead ↗
                </a>
                <a href={profileConfig.phoneHref} className="ai-btn-sm">
                  Call {profileConfig.phone} ↗
                </a>
              </div>
            </div>
          )}

          <div className="contact-form-action mt-6">
            <button
              type="submit"
              disabled={submitState.status === "submitting"}
              aria-describedby="sheets-workflow"
            >
              {submitState.status === "submitting" ? (
                <>
                  <span className="spinner-dot" /> Sending inquiry...
                </>
              ) : (
                <>
                  Send inquiry <span aria-hidden="true">↗</span>
                </>
              )}
            </button>
            <p id="sheets-workflow">
              Submitted directly to Sarthak&apos;s inquiry spreadsheet with server-side validation.
              <br />
              Or reach out directly via Gmail or phone below.
            </p>
          </div>

          <p className="contact-privacy-note">
            Privacy notice: Your name, contact details, and inquiry message are collected solely to
            review and respond to your message. No third-party tracking or credential exposure.
          </p>
        </form>
      )}
    </div>
  );
}
