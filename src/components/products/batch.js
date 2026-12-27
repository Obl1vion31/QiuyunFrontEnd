// 首班接收全部现有内容，之后每班各存一份。仅下列内容由产品统一管理。
const sharedFields = {
  overview: ['handouts'],
  courses: ['links'],
  price: ['pay', 'special'],
};
// 旧档案只保存了顺序号。读取时补上班别代码，不重写历史快照。
export function runCode(r) {
  if (!r) return '';
  if (r.code != null) return r.code;
  if (/^基础(大)?班$/.test(r.name)) return 'BASIC';
  if (/^过\s*(con|考)\s*(大)?班$/i.test(r.name)) return 'CON';
  return 'C' + r.num;
}
export const labelRun = (r) => r.name + ' · ' + runCode(r);
export function numberSuffix(run, year) {
  const code = runCode(run);
  return (code ? '-' + code : '') + '-' + (year || '年份');
}
export function validatePlan(doc) {
  const codes = new Set();
  for (const r of doc.runs.length ? doc.runs : [doc.info]) {
    if (r.planned && !/^[1-9]\d{0,2}$/.test(r.planned))
      throw Error('计划开班数请填 1 至 999 的整数，未确定可留空。');
    if (r === doc.info) continue;
    const code = runCode(r);
    if (!/^[A-Z][A-Z0-9]{0,19}$/.test(code))
      throw Error('班别代码请用大写英文字母开头，可加数字，最多 20 位。');
    if (codes.has(code)) throw Error('班别代码 ' + code + ' 已使用，请换一个。');
    codes.add(code);
  }
}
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

// 保留逐份选择的记录，整类关联在读取时展开，增删或移动资料后立即生效。
export function selectedBooks(overview, stage) {
  const ids = new Set(stage.books);
  return materials(overview).filter((h) => ids.has(h.id) || ids.has(h.kind));
}

export function appendRun(doc, r, sourceId) {
  const next = structuredClone(doc);
  const first = !doc.runs.length;
  if (!first && !doc.runs.some((t) => t.id === sourceId)) throw Error('请选择来源班别。');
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
  if (first && next.info.planned) {
    r = { ...r, planned: next.info.planned };
    delete next.info.planned;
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
    // 分阶段时保留各班自己的分配，更新版本前核对共用时长。
    return l && (!u.kind || u.scope === 'none') ? { ...u, cols: [u.cols[0], l.hours] } : u;
  });
  return out;
}
export function edited(doc, k, id, patch) {
  const group = doc[k];
  // 只有明确选择「没有」才保存标记。添加内容后再删空，应重新核对。
  function merge(local, changes) {
    const next = { ...local, ...changes };
    if (k === 'study' && (next.stages.length || !next.unsegmented)) delete next.unsegmented;
    if (k === 'courses' && (next.units.length || !next.noItems)) delete next.noItems;
    return next;
  }
  if (!group.byRun) {
    if (k === 'price' && patch.pay) {
      patch.rows = group.rows.map((r, i) => [...r.slice(0, 3), patch.pay[i]]);
      delete patch.pay;
    }
    return merge(group, patch);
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
      if (!original || !linkFor(group, u.id, id) || (u.kind && u.scope !== 'none')) return u;
      return original.kind && original.scope !== 'none' ? u : { ...u, cols: [u.cols[0], original.cols[1]] };
    });
  for (const [name, value] of Object.entries(patch)) {
    if (sharedFields[k]?.includes(name)) out[name] = value;
    else local[name] = value;
  }
  out.byRun = { ...group.byRun, [id]: merge(local) };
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
  const units = doc.courses.byRun[other].units.filter((u) => u.kind !== '配套');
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
          : {
              ...l,
              ids: kept,
              members: Object.fromEntries(kept.map((k) => [k, l.members[k]])),
            },
      );
  }
  return { ...old, links: [...links, ...groups] };
}
export function classify(doc) {
  const p = doc.price;
  const known = new Set(doc.runs.map((r) => r.id));
  for (const r of doc.runs) if (!r.name.trim()) throw Error('请填写 ' + r.num + ' 的班别名称。');
  const amounts = [...(p.pay || []), ...Object.values(p.special || {}).flat()];
  if (amounts.some((v) => v && !/^\d{1,8}(?:\.\d{1,2})?$/.test(v)))
    throw Error('学费和教师到手价请填写非负金额，最多两位小数。');
  const seen = new Set();
  for (const l of doc.courses.links || []) {
    if (l.ids.length < 2) throw Error('合班至少需要两个班别。');
    for (const id of l.ids) {
      if (!known.has(id) || !effective(doc, id).courses.units.some((u) => u.id === l.members[id]))
        throw Error('请先在「产品组成」中解除合班，再移除这门课。');
      const key = l.members[id] + '/' + id;
      if (seen.has(key)) throw Error('同一班别的一门课只能参加一组合班。');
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

// 删除是独立的草稿操作，客户端只指定班别 ID，服务端从当前草稿计算影响范围。
export function removeRun(doc, id) {
  if (doc.runs.length === 1) {
    const single = structuredClone(effective(doc, id));
    if (doc.runs[0].planned) single.info.planned = doc.runs[0].planned;
    single.runs = [];
    delete single.courses.links;
    delete single.price.pay;
    return single;
  }
  const next = structuredClone(doc);
  next.runs = next.runs.filter((r) => r.id !== id);
  for (const group of Object.values(next)) if (group.byRun) delete group.byRun[id];
  const keep = [];
  for (const link of next.courses.links) {
    if (link.ids.includes(id)) {
      link.ids = link.ids.filter((i) => i !== id);
      delete link.members[id];
      if (link.ids.length === 1) {
        const remaining = link.ids[0];
        const u = next.courses.byRun[remaining].units.find((unit) => unit.id === link.members[remaining]);
        if (u && (!u.kind || u.scope === 'none')) u.cols[1] = link.hours;
        continue;
      }
    }
    keep.push(link);
  }
  next.courses.links = keep;
  const known = new Set(allUnits(next).map((u) => u.id));
  for (const k of Object.keys(next.price.special)) if (!known.has(k)) delete next.price.special[k];
  return next;
}
