import React, { useRef, useState } from 'react';
import { ImportReview } from './Review';
import { Dialog } from './Dialog';
import { importProduct } from './product-json.js';
import { productPrompt, promptText, teacherMessage } from './product-prompt.js';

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
        先保存草稿，点「更多 → 复制产品 JSON」。选「复制给老师」，一次复制 AI 提问说明、这门课的核对清单和产品
        JSON。请老师将整段粘贴给
        AI。空白项会附上填写提示，已填项只核对遗漏和矛盾。清单包含所有班别，共用资料只列一次。AI
        将待补与待确认分开，已确认不分阶段或没有项目的跳过。老师选好负责的部分，再确认具体改动。
      </p>
      <p>
        选「只复制
        JSON」可以单独复制数据。两种方式都优先取已保存的草稿，没有草稿时取生效版。内容包含学生报价和销售底价，发送前请核对接收人。教师到手价和占比不会带出。
      </p>
      <p>
        收到回复后，在「更多」里点「JSON 导入」，只粘贴 AI 返回的
        JSON。核对后存为草稿，点「更新版本」才会生效。
      </p>
      <span role="status">{message}</span>
      {message.startsWith('请') && (
        <textarea readOnly ref={area} onFocus={(e) => e.target.select()} value={promptText} />
      )}
      <p>下方是通用说明。「复制给老师」会根据这门课的实际内容补上逐项提示和核对清单。</p>
      {productPrompt.map(([title, body]) => (
        <section key={title}>
          <h3>{title}</h3>
          <p>{body}</p>
        </section>
      ))}
    </div>
  );
}
export function CopyOptions({ product, version, onClose, onCopied }) {
  const [fallback, setFallback] = useState(null);
  const [copying, setCopying] = useState(false);
  async function copy(teacher) {
    if (copying) return;
    const value = teacher ? teacherMessage(product) : JSON.stringify(product, null, 2);
    setCopying(true);
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      setFallback({ value, teacher });
      setCopying(false);
      return;
    }
    await onCopied(teacher ? '已复制提问说明、核对清单和产品 JSON' : '已复制产品 JSON');
  }
  return (
    <Dialog
      secondary
      title="复制产品 JSON"
      subtitle={product.产品名称 + ' · ' + product.年度 + ' 年 · ' + version}
      width={560}
      onClose={onClose}
      busy={copying}
      footer="含学生报价和销售底价。教师到手价由管理员手填，不计入老师清单。"
    >
      {fallback ? (
        <div className="pc-json">
          <p>浏览器未允许自动复制。请按 Ctrl + C 或 ⌘ + C 复制下方内容。</p>
          <textarea
            aria-label={fallback.teacher ? '给老师的完整内容' : '产品 JSON'}
            autoFocus
            readOnly
            onFocus={(e) => e.target.select()}
            value={fallback.value}
          />
        </div>
      ) : (
        <div className="pc-copy-options">
          <div>
            <div>
              <strong>请老师补充资料</strong>
              <p>包含 AI 提问说明、核对清单和产品 JSON。</p>
            </div>
            <button type="button" className="pc-btn pc-primary" disabled={copying} onClick={() => copy(true)}>
              复制给老师
            </button>
          </div>
          <div>
            <div>
              <strong>自行核对数据</strong>
              <p>只包含产品数据，可直接用于 JSON 导入。</p>
            </div>
            <button type="button" className="pc-btn" disabled={copying} onClick={() => copy(false)}>
              只复制 JSON
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function Exchange({ base, ctx, busy, save, onClose }) {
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
      title={preview ? '核对导入内容' : 'JSON 导入'}
      subtitle={base.info.series + ' ' + base.info.format + '  ·  ' + code}
      width={880}
      onClose={onClose}
      busy={busy || reading}
      dirty={!!raw.trim()}
      onApply={apply}
      disabled={!raw.trim() || busy || reading}
      submit={busy ? '保存中…' : preview ? '确认并保存草稿' : '预览改动'}
      footer={
        err ? (
          <span className="json-error" role="alert">
            {err}
          </span>
        ) : busy ? (
          '正在保存，请稍候。'
        ) : (
          '只保存为草稿，生效版保持不变。'
        )
      }
    >
      <div className="pc-json" ref={box}>
        {!preview ? (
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
            <ImportReview before={base} after={preview.doc} />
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
