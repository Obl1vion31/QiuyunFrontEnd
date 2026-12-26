import React from 'react';

// 收起时先停用内部控件，保留内容供高度过渡和再次展开使用。
export function Fold({ open, id, children }: { open: boolean; id?: string; children: React.ReactNode }) {
  return (
    <div className="pc-collapse" data-open={open} id={id}>
      <div inert={!open}>{children}</div>
    </div>
  );
}
