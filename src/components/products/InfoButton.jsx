import React, { useId } from 'react';

export function InfoButton({ label, boundary, children }) {
  const helpId = useId();
  return (
    <div data-business-popover="" data-popover-kind="reference" data-popover-boundary={boundary}>
      <button
        type="button"
        className="q-info"
        data-popover-trigger=""
        aria-label={label}
        aria-describedby={helpId}
        aria-controls={helpId}
        aria-expanded="false"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor">
          <circle cx="10" cy="10" r="8" strokeWidth="1.5" />
          <path d="M10 9v5" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="10" cy="6.3" r="1.05" fill="currentColor" stroke="none" />
        </svg>
      </button>
      <div id={helpId} popover="auto" data-popover-panel="" role="tooltip" className="lc-help">
        <strong>{label}</strong>
        {children}
      </div>
    </div>
  );
}
