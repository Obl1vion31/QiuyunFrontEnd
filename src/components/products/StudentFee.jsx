import React, { useLayoutEffect, useState } from 'react';
import { Fold } from '../BusinessFold';
import { Add } from './Review';
import { Money } from './BatchUI';
import { check, good, planError } from './validate.js';
import { payLabels, uid } from './model.js';
import { display, planContents } from './composition.js';
import './student-fee.css';

const money = (x) => Number(x).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const pending = <span className="doc-flag">待补</span>;
const flip = (items, id) => (items.includes(id) ? items.filter((x) => x !== id) : [...items, id]);
const list = (items) => items.join('、') || '无';
function difference(reference, price) {
  if (!good(price) || !good(reference)) return '—';
  const delta = Math.round(Number(price) * 100) - Math.round(Number(reference) * 100);
  return (
    <span className="wp-difference">
      {delta === 0 ? '相同' : (delta < 0 ? '低 ' : '高 ') + money(Math.abs(delta) / 100)}
    </span>
  );
}

function Amount({ editing, label, value, change }) {
  const [typing, setTyping] = useState(false);
  if (!editing) return <div className="wp-number">{good(value) ? money(value) : pending}</div>;
  return (
    <div className="wp-cash" onBlur={() => setTyping(false)}>
      <Money
        label={label}
        v={!typing && good(value) ? money(value) : value}
        change={(v) => {
          setTyping(true);
          change(v);
        }}
      />
    </div>
  );
}

function Plan({ x, plan, index, open, toggle, update }) {
  const { value: v, editing, table, doc, run } = x;
  const options = editing && plan;
  const number = '方案 ' + (index + 2);
  const name = plan ? plan.cols[0].trim() || number : '完整方案';
  const quote = plan ? plan.quote : v.perPerson;
  const { included, hours, courses, services, excluded } = planContents(
    table,
    plan,
    doc.overview.byRun?.[run] || doc.overview,
  );
  const err = plan?.cols[0].trim() ? planError(plan, v.plans) : check(quote);
  const change = (i, value) => update({ quote: quote.map((v, j) => (i === j ? value : v)) });
  const input = (i) => (
    <Amount
      editing={editing}
      label={(plan ? number + ' ' : '') + payLabels[i]}
      value={quote[i]}
      change={(val) => change(i, val)}
    />
  );
  const id = 'pricing-' + (plan ? 'plan-' + plan.id : 'base');
  const remove = async () => {
    if (
      await window.businessConfirm('只移除当前报价中的「' + name + '」，完整方案保留。', {
        title: '删除购买方案？',
        confirmLabel: '删除方案',
        cancelLabel: '取消',
        danger: true,
      })
    )
      update(null);
  };
  return (
    <div className="wp-plan">
      <div className="wp-grid wp-values">
        <div className="wp-name">
          <button
            className="wp-toggle"
            aria-label={(open ? '收起' : '展开') + name}
            type="button"
            onClick={toggle}
            aria-expanded={open}
            aria-controls={id}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="m6 3 5 5-5 5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {!options && <strong>{name}</strong>}
          </button>
          {options && (
            <div className="wp-input">
              <input
                placeholder="待补"
                value={plan.cols[0]}
                maxLength={40}
                aria-label={number + ' 方案名称'}
                onChange={(e) => update({ cols: [e.target.value] })}
              />
            </div>
          )}
        </div>
        <div className="wp-hours">{hours === null ? pending : display(hours)}</div>
        {input(0)}
        <div className="wp-dim">{plan ? difference(v.perPerson[0], quote[0]) : '基准'}</div>
        {input(1)}
        {input(2)}
      </div>
      {err && (
        <div className="field-err wp-error" role="alert">
          {name} · {err}
        </div>
      )}
      <Fold open={open} id={id}>
        <div className="wp-detail">
          <div className="wp-subrow">
            <strong>教学阶段</strong>
            {options && table.steps.length > 0 ? (
              <div className="wp-checks">
                {table.steps.map((s, i) => (
                  <label key={s.id}>
                    <input
                      type="checkbox"
                      aria-label={i === 0 ? number + ' 教学阶段' : undefined}
                      checked={plan.stages.includes(s.id)}
                      onChange={() => update({ stages: flip(plan.stages, s.id) })}
                    />
                    {s.cols[0]} <span>{display(table.stages[i])}</span>
                  </label>
                ))}
                {!included.length && pending}
              </div>
            ) : (
              <span>
                {table.steps.length
                  ? included.length
                    ? list(included.map((s) => s.cols[0]))
                    : pending
                  : '整门课程'}
              </span>
            )}
            {options && (
              <button className="pc-text run-danger wp-del" type="button" onClick={remove}>
                删除方案
              </button>
            )}
          </div>
          {!!table.hours.length && (
            <div className="wp-subrow">
              <strong>授课内容</strong>
              <span>{list(courses)}</span>
            </div>
          )}
          {!!services.length && (
            <div className="wp-subrow">
              <strong>配套服务</strong>
              {options ? (
                <div className="wp-checks">
                  {services.map((s) => (
                    <label key={s.id}>
                      <input
                        type="checkbox"
                        checked={s.selected}
                        onChange={() => update({ omit: flip(plan.omit, s.id) })}
                      />
                      {s.label}
                    </label>
                  ))}
                </div>
              ) : (
                <span>{list(services.filter((s) => s.selected).map((s) => s.label))}</span>
              )}
            </div>
          )}
          {!!excluded.length && (
            <div className="wp-subrow wp-exclude">
              <strong>不包含</strong>
              <span>{list(excluded)}</span>
            </div>
          )}
        </div>
      </Fold>
    </div>
  );
}
export function StudentFee({ x }) {
  const { doc, run, value: v, set, editing, table, planTarget } = x;
  const { plans = [] } = v,
    runName = doc.runs.find((r) => r.id === run)?.name;
  const [opened, open] = useState('');
  useLayoutEffect(() => {
    const match = /^方案 (\d+) /.exec(planTarget || '');
    if (match) open('plan-' + plans[Number(match[1]) - 2]?.id);
  }, [planTarget]);
  function add() {
    const id = uid(),
      p = { id, cols: [''], stages: table.steps.map((s) => s.id), omit: [], quote: ['', '', ''] };
    set({ plans: [...plans, p] });
    requestAnimationFrame(() => {
      open('plan-' + id);
      document
        .getElementById('pricing-plan-' + id)
        ?.closest('.wp-plan')
        ?.querySelector('.wp-name input')
        ?.focus();
    });
  }
  function update(plan, patch) {
    if (!plan) {
      set({ perPerson: patch.quote });
      return;
    }
    set({
      plans:
        patch === null
          ? plans.filter((o) => o !== plan)
          : plans.map((o) => (o === plan ? { ...plan, ...patch } : o)),
    });
  }
  return (
    <div className="class-pay student-fee wp">
      <div className="pay-label">
        学生报价 <span>元 / 人{runName ? ' · 仅' + runName : ''}</span>
        {editing && <Add onClick={add}>购买方案</Add>}
      </div>
      <div className="wp-scroll">
        <div className="wp-table">
          <div className="wp-grid wp-header">
            <div>购买方案</div>
            <div>授课时长</div>
            <div>最高对外价</div>
            <div>标价差额</div>
            <div>{v.bill.includes('优惠价为早鸟价') ? '优惠价（早鸟）' : '优惠价'}</div>
            <div>底价</div>
          </div>
          {[null, ...plans].map((p, i) => {
            const key = p ? 'plan-' + p.id : 'base';
            return (
              <Plan
                key={key}
                x={x}
                plan={p}
                index={i - 1}
                open={opened === key}
                toggle={() => open(opened === key ? '' : key)}
                update={(patch) => update(p, patch)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
