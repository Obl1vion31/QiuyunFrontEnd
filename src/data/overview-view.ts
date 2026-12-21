// 旧组织图链接可能只带部门、布局或所选岗位。首页入口不带这些参数。
export function overviewView(url: URL) {
  return (
    url.searchParams.get('view') ||
    (['group', 'mode', 'layout', 'focus', 'job'].some((key) => url.searchParams.has(key))
      ? 'organization'
      : 'products')
  );
}
