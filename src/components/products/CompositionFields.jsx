import React from 'react';
import { applies, parse, text, taught } from './composition.js';
import { formatRevision as ver } from '../../data/products';

function Quantity({ r, v, onChange, label, flex }) {
  const times = r.unit === '次';
  return (
    <span className="qd-value">
      <input
        aria-label={label}
        inputMode={times ? 'numeric' : flex ? 'text' : 'decimal'}
        autoComplete="off"
        aria-invalid={parse(v, r.unit, flex) === false}
        value={v || ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={times ? '待补' : flex ? '如 2–4' : '待补'}
      />
      <span>{r.unit}</span>
    </span>
  );
}
export function Arrangement({ r, patch, steps, direct, choices, extra, linked, flex }) {
  const skip = r.unit === '不计量',
    times = r.unit === '次';
  const totalName = times ? '总次数' : '总时长';
  const whole = skip ? '整门课' : '只填' + totalName;
  const split = skip ? '选择具体阶段' : '按阶段填写';
  const all = steps.length === choices.length;
  const changeMode = (toDirect) => {
    if (toDirect === direct) return;
    if (toDirect) {
      const values = choices.map((s) => parse(r.parts[s.id], r.unit, flex));
      const filled = values.length && values.every(Boolean);
      const qty = filled
        ? text(
            values.reduce(([a, b], [l, h]) => [a + l, b + h], [0, 0]),
            r.unit,
          )
        : r.cols[1];
      patch({
        scope: 'none',
        picks: choices.map((s) => s.id),
        cols: [r.cols[0], skip ? '' : (linked?.hours ?? qty)],
      });
    } else {
      const picks = (r.scope === 'all' ? steps.map((s) => s.id) : r.picks).filter((id) =>
        steps.some((s) => s.id === id),
      );
      patch({ scope: picks.length === steps.length ? 'all' : 'some', picks });
    }
  };
  function choose(ids) {
    const transfer =
      !skip && ids.length === 1 && r.cols[1] && !Object.hasOwn(r.parts, ids[0]) && !choices.length;
    patch({
      scope: ids.length === steps.length ? 'all' : 'some',
      picks: ids,
      ...(transfer ? { parts: { ...r.parts, [ids[0]]: r.cols[1] } } : {}),
    });
  }
  const mode = (v, label) => (
    <label className="qd-choice">
      <input type="radio" name="assignment" checked={v === direct} onChange={() => changeMode(v)} />
      <span>{label}</span>
    </label>
  );
  return steps.length || !skip ? (
    <div className="qd-plan">
      <div className="qd-planline">
        {steps.length > 0 && (
          <div className="qd-modes" role="radiogroup" aria-label={skip ? '适用范围' : '填写方式'}>
            <strong>{skip ? '适用范围' : '填写方式'}</strong>
            <div>
              {mode(true, whole)}
              {mode(false, split)}
            </div>
          </div>
        )}
        {linked && direct && <span>合班共用 {linked.hours} 小时</span>}
        {!skip && direct && !linked && (
          <label className="qd-total">
            {totalName}
            <Quantity
              r={r}
              v={r.cols[1]}
              label="项目数量"
              flex={flex}
              onChange={(v) => patch({ cols: [r.cols[0], v], parts: {}, picks: [] })}
            />
          </label>
        )}
        {!direct && (
          <button
            className="qd-select-all"
            type="button"
            onClick={() => choose(all ? [] : steps.map((s) => s.id))}
          >
            {all ? '取消全选' : '全选阶段'}
          </button>
        )}
      </div>
      {!direct && (
        <div className="qd-steps">
          <div className="qd-stephead">
            <span>勾选要安排的阶段</span>
            {!skip && <span>{times ? '次数' : flex ? '预计时长或区间' : '预计时长'}</span>}
          </div>
          {steps.map((s, i) => {
            const id = s.id,
              title = s.cols[0] || '未命名',
              selected = applies(r, s);
            return (
              <div className="qd-step" key={id} data-checked={selected}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={(e) =>
                      choose(
                        e.target.checked
                          ? [...choices.map((s) => s.id), id]
                          : choices.filter((s) => s.id !== id).map((s) => s.id),
                      )
                    }
                  />
                  <span>第 {i + 1} 阶段</span>
                  <b>{title}</b>
                </label>
                {!skip && selected ? (
                  <Quantity
                    label={title + (times ? '次数' : '时长')}
                    r={r}
                    v={r.parts[id]}
                    flex={flex}
                    onChange={(v) => patch({ parts: { ...r.parts, [id]: v } })}
                  />
                ) : !skip ? (
                  <small>未安排</small>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      {!skip && !direct && !!r.cols[1] && (
        <small className="qd-hint">
          原来填了 {r.cols[1]} {r.unit}。请核对所选阶段的
          {times ? '次数' : '课时'}。
        </small>
      )}
      {r.unit === '小时' && extra && (
        <label className="qd-taught">
          <input type="checkbox" checked={r.count} onChange={(e) => patch({ count: e.target.checked })} />
          计入授课总时长
        </label>
      )}
    </div>
  ) : null;
}

export function Info({ m, source, steps, changed, remove }) {
  const { r, skip, direct, inputs } = m;
  const src = r.src;
  const selected = steps.flatMap((s, i) => {
    if (direct || !applies(r, s) || (!skip && inputs[i]?.[1] === 0)) return [];
    return [s.cols[0] || '第 ' + (i + 1) + ' 阶段'];
  });
  const phase = direct ? '不分阶段' : selected.join('、') || '暂无安排';
  return (
    <div className="qd-info">
      <dl>
        <div>
          <dt>项目类型</dt>
          <dd>{r.kind === '配套' ? '配套服务或产品' : '子课程'}</dd>
        </div>
        <div>
          <dt>提供方式</dt>
          <dd>{r.offer}</dd>
        </div>
        <div>
          <dt>计入授课时长</dt>
          <dd>{taught(r) ? '是' : '否'}</dd>
        </div>
        {steps.length > 0 && (
          <div>
            <dt>安排阶段</dt>
            <dd>{phase}</dd>
          </div>
        )}
      </dl>
      {remove && (
        <button type="button" className="qd-remove" onClick={remove}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2 5h16m-11 0V2.7h6V5M4 5l1 12h10l1-12m-8 3v6m4-6v6" />
          </svg>
          移除
        </button>
      )}
      <div className="qd-more">
        {src && (
          <div>
            <span>引用来源</span>
            <p>
              {src.title} · {ver(src.rev)}
              {changed ? '　已在本产品调整' : ''}
              {source?.revision > src.rev
                ? '　来源已更新到 ' + ver(source.revision) + '，本产品仍保留原来的内容。'
                : ''}
            </p>
          </div>
        )}
        <div>
          <span>备注</span>
          <p>{r.note?.trim() || '未填写'}</p>
        </div>
      </div>
    </div>
  );
}
