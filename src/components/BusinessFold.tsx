import React from 'react';

// 收起时先停用内部控件，保留内容供高度过渡和再次展开使用。
export function Fold({ open, id, children }: { open: boolean; id?: string; children: React.ReactNode }) {
  // React 18 会忽略布尔值的 inert，使用原生属性的空字符串写法。
  const inactive = open ? {} : { inert: '' };
  return (
    <div className="business-fold" data-open={open} id={id}>
      <div {...inactive}>{children}</div>
    </div>
  );
}
