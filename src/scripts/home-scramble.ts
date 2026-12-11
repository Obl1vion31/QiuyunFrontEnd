const highlightName = 'home-cover-replacing';
const tickMs = 38;
const slots = [
  { key: 'wordmark', last: true },
  { key: 'context', suffix: ' WORKSPACE' },
  { key: 'eyebrow' },
  { key: 'role' },
  { key: 'mission', brief: true },
  { key: 'note', brief: true, limit: 12 },
  { key: 'boundary', brief: true, limit: 12 },
  { key: 'goal', last: true, brief: true },
  { key: 'rail-label', brief: true },
  { key: 'rail-current', brief: true },
  { key: 'stage', brief: true },
  { key: 'hint', last: true, brief: true },
] satisfies ScrambleSlot[];

interface ScrambleSlot {
  key: string;
  last?: boolean;
  suffix?: string;
  brief?: boolean;
  limit?: number;
}

function readText(owner: Element | undefined, slot: ScrambleSlot) {
  const element = owner?.querySelector(':scope > a') ?? owner;
  const node = slot.last ? element?.lastChild : element?.firstChild;
  if (!element || !(node instanceof Text)) return null;
  const trimmed = node.data.trim();
  const suffix = slot.suffix ?? '';
  const text = suffix && trimmed.endsWith(suffix) ? trimmed.slice(0, -suffix.length) : trimmed;
  return { element, node, text, offset: node.data.indexOf(text) };
}

function changingSlice(before: string, after: string, limit = Infinity) {
  let begin = 0;
  let end = after.length;
  let beforeEnd = before.length;
  while (begin < end && before[begin] === after[begin]) begin++;
  while (end > begin && beforeEnd > begin && before[beforeEnd - 1] === after[end - 1]) {
    end--;
    beforeEnd--;
  }
  return { begin, end: Math.min(end, begin + limit) };
}

function placeLetters(owner: NonNullable<ReturnType<typeof readText>>, begin: number, end: number, brief: boolean) {
  const { element, node, text, offset } = owner;
  const style = getComputedStyle(element);
  const lineHeight = Number.parseFloat(style.lineHeight);
  const line = document.createElement('span');
  line.className = 'home-scramble-line';
  line.toggleAttribute('data-brief', brief);
  Object.assign(line.style, {
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    color: style.color,
  });
  const range = document.createRange();
  const letters: { glyph: HTMLSpanElement; character: string; alphabet: string }[] = [];
  let cursor = offset + begin;
  for (const character of text.slice(begin, end)) {
    const start = cursor;
    cursor += character.length;
    if (character === ' ') continue;
    range.setStart(node, start);
    range.setEnd(node, cursor);
    const rect = range.getBoundingClientRect();
    const glyph = document.createElement('span');
    glyph.className = 'home-scramble-letter';
    glyph.style.left = rect.left + 'px';
    glyph.style.top = rect.top + (Number.isFinite(lineHeight) ? (rect.height - lineHeight) / 2 : 0) + 'px';
    glyph.style.width = rect.width + 'px';
    line.append(glyph);
    letters.push({ glyph, character, alphabet: /\p{Script=Han}/u.test(character) ? '乂丨彡丿十' : 'KX7+/·H2' });
  }
  range.setStart(node, offset + begin);
  range.setEnd(node, offset + end);
  return { line, range, letters, brief };
}

export function scrambleHomeText(previous: HTMLElement, current: HTMLElement) {
  if (!CSS.highlights || typeof Highlight === 'undefined') return;
  const layer = document.createElement('span');
  layer.className = 'home-cover-scramble';
  layer.setAttribute('aria-hidden', 'true');
  const changes: ReturnType<typeof placeLetters>[] = [];
  for (const slot of slots) {
    const selector = '[data-workspace-scramble="' + slot.key + '"]';
    const oldLabels = previous.querySelectorAll(selector);
    const newLabels = current.querySelectorAll(selector);
    for (const [index, label] of newLabels.entries()) {
      const after = readText(label, slot);
      if (!after?.text) continue;
      const { begin, end } = changingSlice(readText(oldLabels[index], slot)?.text ?? '', after.text, slot.limit);
      if (begin === end) continue;
      const change = placeLetters(after, begin, end, slot.brief ?? false);
      changes.push(change);
      layer.append(change.line);
    }
  }
  if (changes.length === 0) return;

  // Preserve the accessible label and its layout while replacing only the changing glyphs.
  const highlight = new Highlight(...changes.map(change => change.range));
  CSS.highlights.set(highlightName, highlight);
  document.body.append(layer);
  return {
    draw(elapsed: number, duration: number) {
      const step = Math.floor(elapsed / tickMs);
      for (const [index, { line, range, letters, brief }] of changes.entries()) {
        const progress = elapsed / (brief ? duration * .68 : duration);
        if (progress >= 1) {
          if (highlight.delete(range)) line.remove();
          continue;
        }
        for (const [letterIndex, { glyph, character, alphabet }] of letters.entries()) {
          const changing = progress < .15 + .8 * (letterIndex + 1) / letters.length;
          const value = changing ? alphabet[(index * 2 + letterIndex * 7 + step * 3) % alphabet.length] : character;
          if (glyph.textContent !== value) glyph.textContent = value;
          glyph.toggleAttribute('data-changing', changing);
        }
      }
    },
    clear() {
      CSS.highlights.delete(highlightName);
      layer.remove();
    },
  };
}
