// 首班接收全部现有内容，之后每班各存一份。仅下列内容由产品统一管理。
const sharedFields = { overview: ['handouts'], courses: ['links'], price: ['pay', 'special'] };
export const isClass = (v) =>
  ['寒假班', '暑假班', '冲刺班', '小班'].includes(v.info?.format) || v.info?.stem?.includes('-1VN');
export const labelRun = (r) => r.num + ' ' + r.name;
export const linkedUnit = (link, run) => link.members[run];
export const linkFor = (g, id, run) => g.links?.find((l) => linkedUnit(l, run) === id);
export function materials(overview) {
  const rows = overview.handouts;
  return rows
    .filter((t) => t.isGroup)
    .flatMap((t) =>
      rows
        .filter((r) => !r.isGroup && r.cols[1] === t.id)
        .map((r) => ({ ...r, kind: t.id, cols: [r.cols[0], t.cols[0]] })),
    );
}

export function appendRun(doc, r, sourceId) {
  const next = structuredClone(doc);
  const first = !doc.runs.length;
  if (!first && !doc.runs.some((t) => t.id === sourceId)) throw Error('请选择来源批次。');
  for (const [k, group] of Object.entries(next)) {
    if (k === 'runs' || k === 'info') continue;
    if (first) {
      const shared = {};
      if (k === 'courses') group.links = [];
      if (k === 'price') {
        group.pay ??= group.rows.map((row) => row[3] || '');
        group.rows = group.rows.map((row) => row.slice(0, 3));
      }
      for (const f of sharedFields[k] || [])
        if (f in group) {
          shared[f] = group[f];
          delete group[f];
        }
      next[k] = { ...shared, byRun: { [r.id]: group } };
    } else {
      const local = structuredClone(group.byRun[sourceId]);
      // 复制当前可见时长，不把新班加入原班的合班关系。
      if (k === 'courses') local.units = structuredClone(effective(doc, sourceId).courses.units);
      group.byRun[r.id] = local;
    }
  }
  next.runs.push(r);
  return next;
}
export function effective(doc, id) {
  if (!doc.runs.length) return doc;
  if (!doc.runs.some((r) => r.id === id)) id = doc.runs[0].id;
  const out = { ...doc };
  for (const k of Object.keys(doc)) {
    if (!doc[k]?.byRun) continue;
    const { byRun, ...shared } = doc[k];
    out[k] = { ...byRun[id], ...shared };
  }
  out.price.rows = out.price.rows.map((row, i) => [...row, out.price.pay[i] || '']);
  out.courses.units = out.courses.units.map((u) => {
    const l = linkFor(doc.courses, u.id, id);
    return l ? { ...u, cols: [u.cols[0], l.hours] } : u;
  });
  return out;
}
export function edited(doc, k, id, patch) {
  const group = doc[k];
  if (!group.byRun) {
    if (k === 'price' && patch.pay) {
      patch.rows = group.rows.map((r, i) => [...r.slice(0, 3), patch.pay[i]]);
      delete patch.pay;
    }
    return { ...group, ...patch };
  }
  const local = { ...group.byRun[id] },
    out = { ...group };
  if (k === 'price' && patch.rows) {
    patch.pay = patch.rows.map((r) => r[3]);
    patch.rows = patch.rows.map((r) => r.slice(0, 3));
  }
  if (k === 'courses' && patch.units)
    patch.units = patch.units.map((u) => {
      const original = local.units.find((o) => o.id === u.id);
      if (!original || !linkFor(group, u.id, id)) return u;
      return { ...u, cols: [u.cols[0], original.cols[1]] };
    });
  for (const [name, value] of Object.entries(patch)) {
    if (sharedFields[k]?.includes(name)) out[name] = value;
    else local[name] = value;
  }
  out.byRun = { ...group.byRun, [id]: local };
  return out;
}
// 板块保存、取消只处理当前班和该板块明确标出共用的部分。
export function section(doc, k, id) {
  const group = doc[k];
  if (k === 'runs') return group.find((r) => r.id === id);
  if (!group.byRun) return group;
  const { byRun, ...shared } = group;
  return { ...shared, local: byRun[id] };
}
export function replaceSection(dest, k, src, id) {
  if (k === 'runs') return dest.runs.map((r) => (r.id === id ? src.runs.find((t) => t.id === id) : r));
  const g = src[k];
  if (!g.byRun) return g;
  return { ...g, byRun: { ...dest[k].byRun, [id]: g.byRun[id] } };
}
// 独立新建的同名课只作为合班候选。保存的是实际选中的课程标识，后续改名不改变合班。
export function matchUnit(doc, run, unit, other) {
  const units = doc.courses.byRun[other].units;
  const linked = linkFor(doc.courses, unit.id, run);
  const id = linked?.members[other] || unit.id;
  if (units.some((u) => u.id === id)) return id;
  const label = unit.cols[0].trim();
  if (!label) return;
  const same = (rows) => rows.filter((u) => u.cols[0].trim() === label);
  const matches = same(units);
  if (matches.length === 1 && same(doc.courses.byRun[run].units).length === 1) return matches[0].id;
}
export function updateLinks(doc, groups) {
  const old = doc.courses,
    links = [];
  for (const l of old.links || []) {
    const kept = l.ids.filter((i) => !groups.some((g) => g.members[i] === l.members[i]));
    if (kept.length >= 2)
      links.push(
        kept.length === l.ids.length
          ? l
          : { ...l, ids: kept, members: Object.fromEntries(kept.map((k) => [k, l.members[k]])) },
      );
  }
  return { ...old, links: [...links, ...groups] };
}
export function classify(doc) {
  const p = doc.price;
  const known = new Set(doc.runs.map((r) => r.id));
  for (const r of doc.runs) if (!r.name.trim()) throw Error('请填写 ' + r.num + ' 的批次名称。');
  const amounts = [...(p.pay || []), ...Object.values(p.special || {}).flat()];
  if (amounts.some((v) => v && !/^\d{1,8}(?:\.\d{1,2})?$/.test(v)))
    throw Error('学费和教师到手价请填写非负金额，最多两位小数。');
  const seen = new Set();
  for (const l of doc.courses.links || []) {
    if (l.ids.length < 2) throw Error('合班至少需要两个批次。');
    for (const id of l.ids) {
      if (!known.has(id) || !effective(doc, id).courses.units.some((u) => u.id === l.members[id]))
        throw Error('请先在「子课程」中解除合班，再移除这门课。');
      const key = l.members[id] + '/' + id;
      if (seen.has(key)) throw Error('同一批次的一门课只能参加一组合班。');
      seen.add(key);
    }
  }
}
export function allUnits(doc) {
  if (!doc.runs.length) return doc.courses.units;
  const list = new Map();
  for (const r of doc.runs)
    for (const row of doc.courses.byRun[r.id].units) if (!list.has(row.id)) list.set(row.id, row);
  return Array.from(list.values());
}
