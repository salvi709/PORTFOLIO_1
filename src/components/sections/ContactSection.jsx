import React, { useRef, useState } from "react";
import { Mail, Phone } from "lucide-react";
import { profileConfig } from "../../config/profileConfig";
import SectionHeader from "../common/SectionHeader";
import useMagnetic from "../../hooks/useMagnetic";
import WhatsAppIcon from "../common/WhatsAppIcon";
import ContactForm from "./ContactForm";

function LinkedInIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
    </svg>
  );
}

export default function ContactSection() {
  const emailRef = useRef(null);
  const phoneRef = useRef(null);
  useMagnetic(emailRef);
  useMagnetic(phoneRef);
  const [status, setStatus] = useState("");

  const copyText = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value);
      setStatus(`${label} copied.`);
    } catch {
      setStatus(`Copy unavailable. Use the direct ${label.toLowerCase()} link instead.`);
    }
  };

  return (
    <section id="contact" className="portfolio-section contact-section">
      <SectionHeader
        number="12"
        category="CONTACT / OPEN TO A GOOD WHAT-IF"
        title="ODD IDEA?"
        highlightWords={["IDEA?"]}
        accentWord="Send the idea. We'll figure out the chaos."
        subtitleHighlight="figure out the chaos."
      />
      <ContactForm />

      <div className="contact-line">
        <a ref={emailRef} className="magnetic" href={profileConfig.emailHref}>
          {profileConfig.email}
          <span>↗</span>
        </a>
        <button
          type="button"
          onClick={() => copyText(profileConfig.email, "Email")}
          aria-label="Copy email address"
        >
          COPY EMAIL
        </button>
      </div>

      <div className="contact-line">
        <a ref={phoneRef} className="magnetic" href={profileConfig.phoneHref}>
          {profileConfig.phone}
          <span>↗</span>
        </a>
        <button
          type="button"
          onClick={() => copyText(profileConfig.phone, "Phone number")}
          aria-label="Copy phone number"
        >
          COPY PHONE
        </button>
      </div>

      <p className="copy-status" role="status">
        {status}
      </p>

      <div className="social-links">
        <a
          href={profileConfig.linkedinUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="social-link-item"
        >
          <LinkedInIcon />
          <span>LinkedIn ↗</span>
        </a>
        <a
          href={profileConfig.githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="social-link-item"
        >
          <GitHubIcon />
          <span>GitHub ↗</span>
        </a>
        <a href={profileConfig.emailHref} className="social-link-item">
          <Mail size={15} strokeWidth={1.9} aria-hidden="true" />
          <span>Email via Gmail ↗</span>
        </a>
        <a href={profileConfig.phoneHref} className="social-link-item">
          <Phone size={15} strokeWidth={1.9} aria-hidden="true" />
          <span>Call {profileConfig.phone} ↗</span>
        </a>
        <a
          href={profileConfig.whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="social-link-item social-link-whatsapp"
          aria-label="Let's talk on WhatsApp"
        >
          <WhatsAppIcon size={15} />
          <span>Let&apos;s talk on WhatsApp ↗</span>
        </a>
      </div>
    </section>
  );
}
