import React, { useRef, useState } from 'react';
import { Dialog } from './Dialog';
import { importProduct } from './product-json.js';
import { productPrompt, promptText } from './product-prompt.js';

export function PromptGuide() {
  const [message, setMessage] = useState('');
  const area = useRef(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(promptText);
      setMessage('已复制提问说明');
    } catch {
      setMessage('请选中下方文字手动复制');
      requestAnimationFrame(() => area.current?.select());
    }
  }
  return (
    <div className="pc-json">
      <div className="json-line">
        <h3>把产品交给老师补充</h3>
        <button type="button" className="pc-btn" onClick={copy}>
          复制 AI 提问说明
        </button>
      </div>
      <p>
        先保存草稿，在「更多」里点「复制产品
        JSON」。有草稿时复制最新保存的草稿，否则复制生效版。文件含学生报价和销售底价，请核对接收人。教师到手价及占比不会带出。
      </p>
      <p>
        把 JSON 和下面的说明发给老师。收到回复后，点「更多」里的「JSON
        导入」，核对后存为草稿。更新版本前都可以继续改。
      </p>
      <span role="status">{message}</span>
      {message.startsWith('请') && (
        <textarea readOnly ref={area} onFocus={(e) => e.target.select()} value={promptText} />
      )}
      {productPrompt.map(([title, body]) => (
        <section key={title}>
          <h3>{title}</h3>
          <p>{body}</p>
        </section>
      ))}
    </div>
  );
}
export function Exchange({ base, ctx, busy, save, onClose, fallback }) {
  const [raw, setRaw] = useState(''),
    [err, fail] = useState(''),
    [preview, set] = useState(null);
  const [reading, read] = useState(false);
  const lock = useRef(false),
    box = useRef(null);
  const code = base.info.stem + '-' + ctx.year;
  const reset = () => {
    box.current?.closest('.pc-body')?.scrollTo(0, 0);
    fail('');
  };
  function load(s) {
    setRaw(s);
    set(null);
    reset();
  }
  async function open(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    read(true);
    try {
      if (file.size > 4 * 1024 * 1024) throw Error();
      load(await file.text());
    } catch {
      fail('文件未读入。请选小于 4 MB 的 JSON 文件，或直接粘贴文字。');
    } finally {
      read(false);
    }
  }
  async function apply() {
    if (lock.current || reading || busy) return;
    reset();
    if (preview) {
      lock.current = true;
      try {
        await save(preview.doc);
      } catch (e) {
        fail(e.message);
      } finally {
        lock.current = false;
      }
      return;
    }
    try {
      const value = JSON.parse(raw.trim());
      const result = importProduct(base, value, ctx);
      if (!result.changes.length) return fail('没有新的改动。空白、待补和教师到手价都会跳过。');
      set({
        ...result,
        warning: !value.产品编号
          ? '文件没有产品编号，请确认这份内容属于当前产品。'
          : !value.校对码
            ? '文件没有校对码，请核对原内容是否有变化。'
            : '',
      });
    } catch (e) {
      fail(
        e instanceof SyntaxError
          ? '没能读懂这段 JSON。请只粘贴从 { 到 } 的内容，用英文双引号，检查逗号和括号。'
          : e.message,
      );
    }
  }
  return (
    <Dialog
      secondary
      title={fallback ? '复制产品 JSON' : preview ? '核对导入内容' : 'JSON 导入'}
      subtitle={base.info.series + ' ' + base.info.format + '  ·  ' + code}
      width={880}
      onClose={onClose}
      busy={busy || reading}
      dirty={!fallback && !!raw.trim()}
      onApply={fallback ? undefined : apply}
      disabled={!raw.trim() || busy || reading}
      submit={busy ? '保存中…' : preview ? '确认并保存草稿' : '预览改动'}
      footer={
        err ? (
          <span className="json-error" role="alert">
            {err}
          </span>
        ) : busy ? (
          '正在保存，请稍候。'
        ) : fallback ? (
          '浏览器未允许复制。请选中内容后按 Ctrl + C。'
        ) : (
          '只保存为草稿，生效版保持不变。'
        )
      }
    >
      <div className="pc-json" ref={box}>
        {fallback ? (
          <>
            <p>包含学生报价和底价，不含教师到手价及占比。</p>
            <textarea autoFocus readOnly onFocus={(e) => e.target.select()} value={fallback} />
          </>
        ) : !preview ? (
          <>
            <div className="json-line">
              <label htmlFor="product-json">粘贴老师或 AI 返回的 JSON</label>
              <label className="pc-btn json-file">
                {reading ? '读取中…' : '选择 JSON 文件'}
                <input type="file" accept=".json,application/json" disabled={reading} onChange={open} />
              </label>
            </div>
            <textarea
              id="product-json"
              value={raw}
              autoFocus
              disabled={reading}
              onChange={(e) => load(e.target.value)}
              spellCheck="false"
              placeholder={'例如，补充一本新讲义\n{\n  "课件资料": [{"类型": "讲义", "资料": ["复数"]}]\n}'}
            />
            <p>只填这次要补的内容。已有资料逐份更新，其他内容保留。空白、待补和教师到手价都会跳过。</p>
          </>
        ) : (
          <>
            <div className="json-line">
              <strong>
                新增 {preview.changes.filter((c) => c.added).length} 项　修改{' '}
                {preview.changes.filter((c) => !c.added).length} 项
              </strong>
              <button
                className="pc-btn"
                type="button"
                disabled={busy}
                onClick={() => {
                  reset();
                  set(null);
                }}
              >
                返回修改
              </button>
            </div>
            {preview.warning && <p className="json-tip">{preview.warning}</p>}
            {!!preview.impacts.length && (
              <div className="json-effects">
                <strong>这些阶段的资料会跟着更新</strong>
                {preview.impacts.map((t, i) => (
                  <p key={i}>{t}</p>
                ))}
              </div>
            )}
            {!!preview.warnings.length && (
              <p className="json-tip">可先存草稿，更新版本前请核对课时。{preview.warnings.join(' ')}</p>
            )}
            <table>
              <thead>
                <tr>
                  <th className="json-position">填写位置</th>
                  <th>原内容</th>
                  <th>导入后</th>
                </tr>
              </thead>
              <tbody>
                {preview.changes.map(({ field, before, after, added }, i) => (
                  <tr key={i}>
                    <th>{field}</th>
                    <td>{added ? '新增' : before}</td>
                    <td>{after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </Dialog>
  );
}
