// Folio's writing surface: the note stays plain Markdown text, but the marks are
// drawn as what they mean (checkboxes, marker strokes, links) and never shown.
// Build with `npm run build`; the result is ../editor.js.
import { EditorState, StateField, StateEffect, RangeSet, Annotation, Prec, findClusterBreak } from '@codemirror/state';
import { EditorView, Decoration, WidgetType, keymap, placeholder, drawSelection } from '@codemirror/view';
import { history, historyKeymap, standardKeymap } from '@codemirror/commands';

const silent = Annotation.define(); // changes made by the app, not by typing
const refresh = StateEffect.define(); // links or images may have changed

const INLINE = [
  { delim: '**', re: /\*\*([^*]+)\*\*/g, cls: 'fx-bold' },
  { delim: '==', re: /==([^=]+)==/g, cls: 'fx-mark' },
  { delim: '~~', re: /~~([^~]+)~~/g, cls: 'fx-strike' },
  { delim: '__', re: /__([^_]+)__/g, cls: 'fx-under' },
  { delim: '*', re: /\*([^*]+)\*/g, cls: 'fx-em' }
];

class CheckWidget extends WidgetType {
  constructor(done) { super(); this.done = done; }
  eq(o) { return o.done === this.done; }
  toDOM() {
    const box = document.createElement('span');
    box.className = `fx-check check-box${this.done ? ' on' : ''}`;
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', String(this.done));
    box.innerHTML = this.done ? checkSvg : '';
    return box;
  }
  ignoreEvent() { return false; }
}
let checkSvg = '';

class TextWidget extends WidgetType {
  constructor(cls, text) { super(); this.cls = cls; this.text = text; }
  eq(o) { return o.cls === this.cls && o.text === this.text; }
  toDOM() {
    const el = document.createElement('span');
    el.className = this.cls;
    el.textContent = this.text;
    return el;
  }
  ignoreEvent() { return false; }
}

class ImageWidget extends WidgetType {
  constructor(id, mode, hydrate) { super(); this.id = id; this.mode = mode; this.hydrate = hydrate; }
  eq(o) { return o.id === this.id && o.mode === this.mode; }
  toDOM() {
    const wrap = document.createElement('span');
    wrap.className = 'fx-image';
    const img = document.createElement('img');
    img.dataset.mediaId = this.id;
    img.dataset.mediaMode = this.mode;
    img.alt = 'Imagen';
    wrap.append(img);
    this.hydrate(wrap);
    return wrap;
  }
  ignoreEvent() { return false; }
}

// Reads the whole note and returns what to draw, what is hidden and the paired marks
function scan(state, opts) {
  const deco = [];
  const hidden = [];
  const tokens = []; // { from, to, innerFrom, innerTo }
  const prefixes = new Map(); // line start -> end of its hidden prefix
  const hide = (from, to, widget) => {
    const d = Decoration.replace(widget ? { widget } : {}).range(from, to);
    deco.push(d);
    hidden.push(d);
  };
  const lineClass = (line, cls) => deco.push(Decoration.line({ class: cls }).range(line.from));

  const doc = state.doc;
  const fences = [];
  for (let n = 1; n <= doc.lines; n++) if (doc.line(n).text.trim().startsWith('```')) fences.push(n);
  if (fences.length % 2) fences.pop(); // still being typed
  const isFence = new Set(fences);
  let inCode = false;

  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    const text = line.text;
    if (isFence.has(n)) {
      lineClass(line, `fx-code ${inCode ? 'fx-code-end' : 'fx-code-start'}`);
      hide(line.from, line.to);
      prefixes.set(line.from, line.to);
      inCode = !inCode;
      continue;
    }
    if (inCode) { lineClass(line, 'fx-code'); continue; }
    if (/^---+\s*$/.test(text)) { hide(line.from, line.to, new TextWidget('fx-rule', '')); continue; }

    let start = 0;
    let m;
    if ((m = /^(#{1,3})\s+/.exec(text))) {
      lineClass(line, `fx-h${m[1].length}`);
      hide(line.from, line.from + (start = m[0].length));
    } else if ((m = /^(\s*)-\s*\[([ xX])\](?:\s|$)/.exec(text))) {
      const done = m[2] !== ' ';
      lineClass(line, `fx-item${done ? ' fx-done' : ''}`);
      start = m[0].length;
      hide(line.from + m[1].length, line.from + start, new CheckWidget(done));
      const due = opts.taskDate?.(text.slice(start), done);
      if (due) deco.push(Decoration.mark({ class: due.cls, inclusive: false }).range(line.from + start + due.from, line.from + start + due.to));
    } else if ((m = /^(\s*)[-*]\s+/.exec(text))) {
      lineClass(line, 'fx-item');
      start = m[0].length;
      hide(line.from + m[1].length, line.from + start, new TextWidget('fx-bullet', '•'));
    } else if ((m = /^>\s?/.exec(text))) {
      lineClass(line, 'fx-quote');
      hide(line.from, line.from + (start = m[0].length));
    }
    if (start) prefixes.set(line.from, line.from + start);

    // Mask what is already taken so marks inside links or code stay literal
    let rest = ' '.repeat(start) + text.slice(start);
    const mask = (from, to) => { rest = rest.slice(0, from) + '\u0001'.repeat(to - from) + rest.slice(to); };
    const token = (at, len, dl, cls, attrs) => {
      const from = line.from + at;
      const to = from + len;
      hide(from, from + dl);
      hide(to - dl, to);
      deco.push(Decoration.mark({ class: cls, attributes: attrs, inclusive: false }).range(from + dl, to - dl));
      tokens.push({ from, to, innerFrom: from + dl, innerTo: to - dl });
    };

    for (m of [...rest.matchAll(/!\[\[([^\]|]+)(?:\|([^\]|]+))?(?:\|([^\]|]+))?\]\]/g)]) {
      hide(line.from + m.index, line.from + m.index + m[0].length, new ImageWidget(m[1].trim(), m[3] || 'normal', opts.hydrateImages));
      mask(m.index, m.index + m[0].length);
    }
    for (m of [...rest.matchAll(/\[\[([^\]]+)\]\]/g)]) {
      const title = m[1].trim();
      const found = opts.linkExists(title);
      token(m.index, m[0].length, 2, `fx-link${found ? '' : ' fx-missing'}`, { 'data-link': title, title: found ? 'Abrir nota' : 'Esta nota aún no existe' });
      mask(m.index, m.index + m[0].length);
    }
    for (m of [...rest.matchAll(/`([^`]+)`/g)]) {
      token(m.index, m[0].length, 1, 'fx-inline-code');
      mask(m.index, m.index + m[0].length);
    }
    for (const { delim, re, cls } of INLINE) {
      for (m of [...rest.matchAll(re)]) {
        const end = m.index + m[0].length;
        token(m.index, m[0].length, delim.length, cls);
        mask(m.index, m.index + delim.length);
        mask(end - delim.length, end);
      }
    }
  }
  return {
    deco: Decoration.set(deco, true),
    hidden: RangeSet.of(hidden, true),
    tokens,
    prefixes
  };
}

function mount(textarea, opts) {
  checkSvg = opts.checkSvg;
  const marks = StateField.define({
    create: state => scan(state, opts),
    update: (value, tr) => (tr.docChanged || tr.effects.some(e => e.is(refresh)) ? scan(tr.state, opts) : value),
    provide: f => [
      EditorView.decorations.from(f, v => v.deco),
      EditorView.atomicRanges.of(view => view.state.field(f).hidden)
    ]
  });

  // The caret never rests before a hidden line prefix: typing there would break it
  const keepCaretVisible = EditorState.transactionFilter.of(tr => {
    if (tr.docChanged || !tr.selection || !tr.selection.main.empty || tr.annotation(silent)) return tr;
    const head = tr.selection.main.head;
    const line = tr.startState.doc.lineAt(head);
    const end = tr.startState.field(marks).prefixes.get(line.from);
    if (end === undefined || head >= end) return tr;
    const old = tr.startState.selection.main.head;
    const leaving = old === end && line.from > 0 && tr.isUserEvent('select') && !tr.isUserEvent('select.pointer');
    return [tr, { selection: { anchor: leaving ? line.from - 1 : end }, sequential: true }];
  });

  // Deletes text without leaving half a pair of marks behind
  function deleteRange(view, from, to) {
    const { tokens } = view.state.field(marks);
    const keep = [];
    let changed = true;
    while (changed) {
      changed = false;
      for (const t of tokens) {
        if (from <= t.innerFrom && to >= t.innerTo && (from > t.from || to < t.to)) {
          from = Math.min(from, t.from);
          to = Math.max(to, t.to);
          changed = true;
        }
      }
    }
    for (const t of tokens) {
      if (from <= t.from && to >= t.to) continue;
      if (from < t.innerFrom && to > t.from) keep.push([t.from, t.innerFrom]);
      if (from < t.to && to > t.innerTo) keep.push([t.innerTo, t.to]);
    }
    keep.sort((a, b) => a[0] - b[0]);
    const changes = [];
    let at = from;
    for (const [a, b] of keep) {
      if (a > at) changes.push({ from: at, to: a });
      at = Math.max(at, b);
    }
    if (at < to) changes.push({ from: at, to });
    if (!changes.length) return false;
    view.dispatch({ changes, selection: { anchor: changes[0].from }, scrollIntoView: true, userEvent: 'delete' });
    return true;
  }

  function erase(view, dir) {
    const { state } = view;
    const sel = state.selection.main;
    if (state.selection.ranges.length > 1) return false;
    if (!sel.empty) return deleteRange(view, sel.from, sel.to);
    const { tokens, prefixes, hidden } = state.field(marks);
    let pos = sel.head;
    const line = state.doc.lineAt(pos);
    if (dir < 0 && prefixes.get(line.from) === pos && pos > line.from) {
      if (line.text.trim().startsWith('```')) return false;
      const indent = /^\s*/.exec(line.text)[0].length;
      view.dispatch({ changes: { from: line.from + (indent < pos - line.from ? indent : 0), to: pos }, userEvent: 'delete' });
      return true;
    }
    // Step over invisible marks to the character the reader sees
    for (let moved = true; moved;) {
      moved = false;
      for (const t of tokens) {
        if (dir < 0 && (pos === t.to || pos === t.innerFrom)) { pos = pos === t.to ? t.innerTo : t.from; moved = true; }
        if (dir > 0 && (pos === t.from || pos === t.innerTo)) { pos = pos === t.from ? t.innerFrom : t.to; moved = true; }
      }
    }
    if (dir < 0 ? pos === line.from : pos === line.to) return pos === sel.head ? false : (view.dispatch({ selection: { anchor: pos } }), false);
    // Images and rules go in one piece
    let whole = null;
    hidden.between(pos, pos, (a, b) => { if (dir < 0 ? b === pos : a === pos) whole = [a, b]; });
    if (whole) return deleteRange(view, whole[0], whole[1]);
    const next = line.from + findClusterBreak(line.text, pos - line.from, dir > 0);
    return deleteRange(view, Math.min(pos, next), Math.max(pos, next));
  }

  // Home pressed at the start of the text stays there instead of moving to the line above
  const atTextStart = ({ state }) => {
    const { head, empty } = state.selection.main;
    return empty && state.field(marks).prefixes.get(state.doc.lineAt(head).from) === head;
  };

  const appKey = key => ({
    key,
    run: () => {
      let used = false;
      opts.onKey({ key, shiftKey: false, preventDefault: () => { used = true; } });
      return used;
    }
  });

  const extensions = [
    marks,
    keepCaretVisible,
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    placeholder(textarea.placeholder),
    EditorView.contentAttributes.of({
      'aria-label': 'Texto de la nota', spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences', lang: 'es'
    }),
    Prec.highest(keymap.of([
      ...['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape', 'PageDown', 'PageUp'].map(appKey),
      { key: 'Home', mac: 'Cmd-ArrowLeft', run: atTextStart },
      { key: 'Home', run: atTextStart },
      { key: 'Backspace', run: v => erase(v, -1) },
      { key: 'Delete', run: v => erase(v, 1) }
    ])),
    keymap.of([...historyKeymap, ...standardKeymap]),
    EditorView.domEventHandlers({
      mousedown(e, view) {
        const box = e.target.closest?.('.fx-check');
        if (box) {
          e.preventDefault();
          const line = view.state.doc.lineAt(view.posAtDOM(box));
          const m = /^(\s*-\s*\[)([ xX])\]/.exec(line.text);
          if (m) {
            const at = line.from + m[1].length;
            view.dispatch({ changes: { from: at, to: at + 1, insert: m[2] === ' ' ? 'x' : ' ' }, userEvent: 'input' });
          }
          return true;
        }
        const link = e.target.closest?.('.fx-link:not(.fx-missing)');
        if (link && e.button === 0 && !e.shiftKey) {
          e.preventDefault();
          opts.openLink(link.dataset.link);
          return true;
        }
        return false;
      }
    }),
    // In notebook mode the app moves the sheet, not the editor
    EditorView.scrollHandler.of(() => opts.ownsScroll()),
    EditorView.updateListener.of(u => {
      if (u.docChanged || u.selectionSet || u.geometryChanged) opts.onView(u.docChanged || u.selectionSet);
      if (u.docChanged && u.transactions.some(tr => tr.docChanged && !tr.annotation(silent))) {
        view.contentDOM.dispatchEvent(new Event('input'));
      }
    })
  ];

  const newState = doc => EditorState.create({ doc, extensions });
  const host = document.createElement('div');
  host.className = textarea.className;
  textarea.replaceWith(host);
  const view = new EditorView({ state: newState(''), parent: host });
  const el = view.contentDOM;
  el.id = textarea.id;
  host.addEventListener('mousedown', e => {
    if (e.target !== host) return;
    e.preventDefault();
    view.focus();
    view.dispatch({ selection: { anchor: view.state.doc.length } });
  });
  // The browser announces edits before the document is updated; the listener above does it after
  el.addEventListener('input', e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true);

  // Same surface as a <textarea>, so the rest of the app does not need to know
  const text = () => view.state.doc.toString();
  let noteId = null;
  Object.defineProperties(el, {
    isRich: { value: true },
    value: {
      get: text,
      set(next) {
        const old = text();
        next = String(next ?? '').replace(/\r\n?/g, '\n');
        if (next === old) return;
        let a = 0;
        while (a < old.length && a < next.length && old[a] === next[a]) a++;
        let b = 0;
        while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
        view.dispatch({ changes: { from: a, to: old.length - b, insert: next.slice(a, next.length - b) }, annotations: silent.of(true) });
      }
    },
    selectionStart: { get: () => view.state.selection.main.from },
    selectionEnd: { get: () => view.state.selection.main.to },
    setSelectionRange: {
      value(a, b) {
        const max = view.state.doc.length;
        view.dispatch({ selection: { anchor: Math.min(a, max), head: Math.min(b, max) }, scrollIntoView: true });
      }
    },
    // Measures for cutting the text into sheets, in px from its top
    textHeight: { value: () => view.lineBlockAt(view.state.doc.length).bottom },
    caretTop: {
      value() {
        const { head, assoc } = view.state.selection.main;
        const at = view.coordsAtPos(head, assoc || 1);
        return at ? (at.top + at.bottom) / 2 - view.documentTop - 4 : view.lineBlockAt(head).top;
      }
    },
    caretTo: {
      value(top) {
        const block = view.lineBlockAtHeight(top + 4);
        const box = view.contentDOM.getBoundingClientRect();
        const pos = view.posAtCoords({ x: box.left + 2, y: view.documentTop + top + 12 }, false) ?? block.from;
        view.dispatch({ selection: { anchor: Math.max(block.from, Math.min(pos, block.to)), assoc: 1 } });
      }
    },
    // Text can be cut between any two rows; a line with an image moves whole
    breakBefore: {
      value(from, limit) {
        const block = view.lineBlockAtHeight(limit - 1);
        const whole = block.bottom > limit + 1 && block.top > from && view.state.doc.sliceString(block.from, block.to).includes('![[');
        return whole ? block.top : limit;
      }
    },
    // Each note gets its own undo history
    openNote: {
      value(id, body) {
        if (id !== noteId) {
          noteId = id;
          view.setState(newState(String(body || '').replace(/\r\n?/g, '\n')));
        } else {
          el.value = body;
          view.dispatch({ effects: refresh.of(null) });
        }
      }
    }
  });
  return el;
}

window.FolioEditor = { mount };
