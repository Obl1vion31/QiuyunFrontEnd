import React from 'react';

export function InfoButton({ label, buttonRef, helpId, opened, onClick, isPopover = false }) {
  return (
    <button
      type="button"
      className="q-info"
      title={isPopover ? undefined : label}
      data-popover-trigger={isPopover ? '' : undefined}
      aria-describedby={isPopover ? helpId : undefined}
      ref={buttonRef}
      aria-label={label}
      aria-controls={helpId}
      aria-expanded={opened}
      onClick={onClick}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        width="19"
        height="19"
        fill="none"
        stroke="currentColor"
      >
        <circle cx="10" cy="10" r="8" strokeWidth="1.5" />
        <path d="M10 9v5" strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="10" cy="6.3" r="1.05" fill="currentColor" stroke="none" />
      </svg>
    </button>
  );
}
