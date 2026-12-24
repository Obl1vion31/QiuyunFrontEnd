import React from 'react';

/** 产品目录用原生拖放，规划表用指针拖动，两处使用同一个投放目标。 */
export default function TrashSquare({ children, ...attrs }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className="trash-square" {...attrs}>
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3.2 6.5h17.6M9 6V3.7h6V6M5.4 7l.9 12.3a1.6 1.6 0 0 0 1.6 1.5h8.2a1.6 1.6 0 0 0 1.6-1.5L18.6 7M10 10.5v6.2m4-6.2v6.2" />
      </svg>
      {children}
    </div>
  );
}
