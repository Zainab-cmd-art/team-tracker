// Small DOM, date, format and UI helpers shared by every page. No dependencies.

// ---------------------------------------------------------------- DOM

const BOOL_PROPS = new Set(['checked', 'disabled', 'hidden', 'required', 'selected', 'multiple', 'autofocus', 'readOnly']);

/** Creates an element. Strings become text nodes, so user content is never parsed as HTML. */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let value;
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sv == null) continue;
          if (sk.startsWith('--')) el.style.setProperty(sk, String(sv));
          else el.style[sk] = sv;
        }
      } else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') value = v;
      else if (BOOL_PROPS.has(k)) el[k] = Boolean(v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  if (value !== undefined) el.value = String(value);
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
export function s(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, String(v));
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === true) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

export const cls = (...names) => names.filter(Boolean).join(' ');

export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// ---------------------------------------------------------------- events

const listeners = new Map();
export function on(name, fn) {
  if (!listeners.has(name)) listeners.set(name, new Set());
  listeners.get(name).add(fn);
  return () => listeners.get(name).delete(fn);
}
export function emit(name, data) {
  for (const fn of listeners.get(name) || []) fn(data);
}

// ---------------------------------------------------------------- API

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body, quiet401 = false } = {}) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new ApiError(0, 'Can’t reach the server. Check your connection, then try again.');
  }
  const data = (res.headers.get('content-type') || '').includes('application/json') ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    if (res.status === 401 && !quiet401) emit('unauthorized');
    throw new ApiError(res.status, data?.error || `The server answered with an error (${res.status}).`);
  }
  return data;
}

export function qs(params) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.set(k, String(v));
  return u.toString();
}

// ---------------------------------------------------------------- routing

export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, search = ''] = raw.split('?');
  return { path: path || 'dashboard', query: Object.fromEntries(new URLSearchParams(search)) };
}
export function hashFor(path, query = {}) {
  const q = qs(query);
  return `#/${path}${q ? `?${q}` : ''}`;
}
export function navigate(path, query) {
  const next = hashFor(path, query);
  if (location.hash === next) emit('refresh');
  else location.hash = next;
}

// ---------------------------------------------------------------- dates (local time, YYYY-MM-DD strings)

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function parseYmd(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export const isYmd = (str) => typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str) && ymd(parseYmd(str)) === str;
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const todayYmd = () => ymd(new Date());
export const startOfWeek = (d) => addDays(d, -((d.getDay() + 6) % 7)); // weeks start on Monday
export const tzOffset = () => -new Date().getTimezoneOffset();
export const isWeekend = (str) => [0, 6].includes(parseYmd(str).getDay());
export function eachDay(from, to) {
  const out = [];
  for (let d = parseYmd(from); ymd(d) <= to; d = addDays(d, 1)) out.push(ymd(d));
  return out;
}
export function daysFrom(a, b) {
  return Math.round((parseYmd(b) - parseYmd(a)) / 864e5);
}
/** The working day before `str` (Friday for a Monday). */
export function previousWorkday(str) {
  let d = addDays(parseYmd(str), -1);
  while ([0, 6].includes(d.getDay())) d = addDays(d, -1);
  return ymd(d);
}

const F_WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const F_MD = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const F_MDY = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const F_FULL = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const F_MONTH = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const RTF = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

export const fmtWeekday = (str) => F_WEEKDAY.format(parseYmd(str));
export const fmtDayFull = (str) => F_FULL.format(parseYmd(str));
export const fmtMonth = (str) => F_MONTH.format(parseYmd(str));
export function fmtDate(str) {
  const d = parseYmd(str);
  return d.getFullYear() === new Date().getFullYear() ? F_MD.format(d) : F_MDY.format(d);
}
export function fmtRange(from, to) {
  try {
    return F_MDY.formatRange(parseYmd(from), parseYmd(to));
  } catch {
    return `${F_MD.format(parseYmd(from))} – ${F_MDY.format(parseYmd(to))}`;
  }
}
export function fmtAgo(isoString) {
  const seconds = (Date.parse(isoString) - Date.now()) / 1000;
  const abs = Math.abs(seconds);
  if (abs < 60) return 'just now';
  if (abs < 3600) return RTF.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return RTF.format(Math.round(seconds / 3600), 'hour');
  if (abs < 7 * 86400) return RTF.format(Math.round(seconds / 86400), 'day');
  return fmtDate(ymd(new Date(isoString)));
}
/** "Due today", "Due tomorrow", "Due Dec 18", or "3 days overdue". */
export function fmtDue(due, done = false) {
  const days = daysFrom(todayYmd(), due);
  if (done) return `Due ${fmtDate(due)}`;
  if (days < 0) return days === -1 ? '1 day overdue' : `${-days} days overdue`;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `Due ${fmtDate(due)}`;
}

// ---------------------------------------------------------------- durations (stored as minutes)

const NUM1 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
/** 450 -> "7.5" (hours, for totals and tables). */
export const fmtHours = (minutes) => NUM1.format(Math.round((minutes || 0) / 6) / 10);
/** 100 -> "1h 40m" (for single entries). */
export function fmtDuration(minutes) {
  const m = Math.round(minutes || 0);
  const hrs = Math.floor(m / 60);
  const rest = m % 60;
  if (!hrs) return `${rest}m`;
  return rest ? `${hrs}h ${rest}m` : `${hrs}h`;
}
export function fmtClock(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(sec / 3600)}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
}
/** Reads "1.5", "1,5", "1:30", "1h 30m", "90m" or "45 min" as minutes. Returns null if it can't. */
export function parseDuration(input) {
  const str = String(input ?? '').trim().toLowerCase().replace(',', '.');
  if (!str) return null;
  let m = str.match(/^(\d{1,2}):([0-5]\d)$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = str.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)?$/);
  if (m) return Math.round(parseFloat(m[1]) * 60);
  m = str.match(/^(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)\s*)?(?:(\d+)\s*(?:m|min|mins|minutes?))?$/);
  if (m && (m[1] || m[2])) return Math.round(parseFloat(m[1] || '0') * 60) + Number(m[2] || 0);
  return null;
}

// ---------------------------------------------------------------- color

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** White or near-black, whichever reads better on `hex`. */
export function inkOn(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return '#ffffff';
  const L = luminance(hex);
  return 1.05 / (L + 0.05) >= 3.6 ? '#ffffff' : '#0b0b0b';
}

// ---------------------------------------------------------------- icons

const ICONS = {
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  'chevron-left': '<path d="M15 18l-6-6 6-6"/>',
  'chevron-right': '<path d="M9 18l6-6-6-6"/>',
  'chevron-down': '<path d="M6 9l6 6 6-6"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  alert: '<path d="M12 3.5L2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  ban: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  logout: '<path d="M14 4h5v16h-5M10 16l4-4-4-4M14 12H4"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  board: '<rect x="3.5" y="4" width="4.5" height="16" rx="1"/><rect x="10" y="4" width="4.5" height="11" rx="1"/><rect x="16.5" y="4" width="4" height="13" rx="1"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  flag: '<path d="M6 21V4h11l-2.5 4.5L17 13H6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  card: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M9.5 2.5v3h5v-3"/><path d="M8.5 10.5h7M8.5 14h7M8.5 17.5h4"/>',
};
export function icon(name, size = 16) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon');
  svg.innerHTML = ICONS[name] || ''; // fixed markup from this file only
  return svg;
}

// ---------------------------------------------------------------- tooltip

let tipEl = null;
function placeTip(x, y) {
  const r = tipEl.getBoundingClientRect();
  let left = x + 14;
  let top = y + 16;
  if (left + r.width > innerWidth - 8) left = x - r.width - 14;
  if (top + r.height > innerHeight - 8) top = y - r.height - 12;
  tipEl.style.left = `${Math.max(8, left)}px`;
  tipEl.style.top = `${Math.max(8, top)}px`;
}
export function hideTip() {
  tipEl?.classList.remove('is-shown');
}
/** Shows `content()` beside the pointer, and below the element on keyboard focus. */
export function tip(el, content) {
  const show = (x, y) => {
    const c = typeof content === 'function' ? content() : content;
    if (!c) return;
    if (!tipEl) tipEl = h('div', { class: 'tip', role: 'tooltip' });
    // An open modal sits in the top layer, so the tooltip has to live inside it to be seen.
    const host = el.closest('dialog') || document.body;
    if (tipEl.parentNode !== host) host.append(tipEl);
    clear(tipEl);
    append(tipEl, [c]);
    tipEl.classList.add('is-shown');
    placeTip(x, y);
  };
  el.addEventListener('pointerenter', (e) => show(e.clientX, e.clientY));
  el.addEventListener('pointermove', (e) => tipEl?.classList.contains('is-shown') && placeTip(e.clientX, e.clientY));
  el.addEventListener('pointerleave', hideTip);
  el.addEventListener('focus', () => {
    const r = el.getBoundingClientRect();
    show(r.left + r.width / 2, r.bottom);
  });
  el.addEventListener('blur', hideTip);
  return el;
}
document.addEventListener('scroll', hideTip, true);

// ---------------------------------------------------------------- toasts

export function toast(message, { action, tone } = {}) {
  // Inside the open modal if there is one, or the backdrop would cover it.
  const layer = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  let host = [...layer.children].find((c) => c.classList.contains('toasts'));
  if (!host) host = layer.appendChild(h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
  const el = h(
    'div',
    { class: cls('toast', tone && `toast-${tone}`) },
    h('span', {}, message),
    action &&
      h('button', {
        class: 'toast-action',
        type: 'button',
        onClick: () => {
          dismiss();
          action.onClick();
        },
      }, action.label),
  );
  host.append(el);
  // Stays while the pointer is on it, so there is always time to press Undo.
  const life = action ? 10000 : 4000;
  let timer = setTimeout(dismiss, life);
  el.addEventListener('pointerenter', () => clearTimeout(timer));
  el.addEventListener('pointerleave', () => {
    clearTimeout(timer);
    timer = setTimeout(dismiss, 2500);
  });
  function dismiss() {
    clearTimeout(timer);
    el.remove();
  }
}

// ---------------------------------------------------------------- dialogs

let dialogCount = 0;
/** Opens a modal <dialog>. Returns { el, close }. */
export function modal({ title, body, footer, size = 'm', onClose }) {
  const id = `dlg-${++dialogCount}`;
  const dlg = h(
    'dialog',
    { class: `modal modal-${size}`, 'aria-labelledby': id },
    h('header', { class: 'modal-head' },
      h('h2', { id }, title),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onClick: () => close() }, icon('x', 18))),
    h('div', { class: 'modal-body' }, body),
    footer && h('footer', { class: 'modal-foot' }, footer),
  );
  document.body.append(dlg);
  dlg.addEventListener('close', () => {
    dlg.remove();
    hideTip();
    onClose?.();
  });
  dlg.showModal();
  function close() {
    if (dlg.open) dlg.close();
  }
  return { el: dlg, close };
}

export function confirmDialog({ title, message, confirmLabel, danger = false }) {
  return new Promise((resolve) => {
    let ok = false;
    const m = modal({
      title,
      size: 's',
      body: h('p', { class: 'modal-text' }, message),
      footer: [
        h('button', { class: 'btn', type: 'button', onClick: () => m.close() }, 'Cancel'),
        h('button', {
          class: cls('btn', danger ? 'btn-danger-solid' : 'btn-primary'),
          type: 'button',
          onClick: () => {
            ok = true;
            m.close();
          },
        }, confirmLabel),
      ],
      onClose: () => resolve(ok),
    });
    m.el.querySelector('.modal-foot .btn:last-child').focus();
  });
}

// ---------------------------------------------------------------- popovers

let openPopover = null;
/** A small panel under `anchor` that closes on Escape or an outside click. */
export function popover(anchor, content, { align = 'end', onClose } = {}) {
  openPopover?.close();
  const el = h('div', { class: 'popover' }, content);
  document.body.append(el);
  const r = anchor.getBoundingClientRect();
  el.style.top = `${r.bottom + 8}px`;
  if (align === 'end') el.style.right = `${Math.max(8, document.documentElement.clientWidth - r.right)}px`;
  else el.style.left = `${Math.max(8, r.left)}px`;
  anchor.setAttribute('aria-expanded', 'true');
  const onDown = (e) => {
    if (!el.contains(e.target) && !anchor.contains(e.target)) close();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      close();
      anchor.focus();
    }
  };
  setTimeout(() => document.addEventListener('pointerdown', onDown));
  document.addEventListener('keydown', onKey);
  function close() {
    if (!el.isConnected) return;
    el.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onDown);
    document.removeEventListener('keydown', onKey);
    if (openPopover?.el === el) openPopover = null;
    onClose?.();
  }
  openPopover = { el, close };
  el.querySelector('select, input, textarea, button')?.focus();
  return openPopover;
}
export const closePopover = () => openPopover?.close();

// ---------------------------------------------------------------- forms

export function field(label, control, { hint, className } = {}) {
  return h('label', { class: cls('field', className) },
    h('span', { class: 'field-label' }, label),
    control,
    hint && h('span', { class: 'field-hint' }, hint));
}

export function checkField(label, input, hint) {
  return h('label', { class: 'check' },
    input,
    h('span', { class: 'check-text' },
      h('span', { class: 'check-label' }, label),
      hint && h('span', { class: 'field-hint' }, hint)));
}

/** options: [{ value, label }] or [{ group, options: [...] }] */
export function selectEl(options, value, props = {}) {
  const opt = (o) => h('option', { value: String(o.value ?? '') }, o.label);
  const el = h('select', props, options.map((o) => (o.group ? h('optgroup', { label: o.group }, o.options.map(opt)) : opt(o))));
  el.value = value == null ? '' : String(value);
  return el;
}

export function formError() {
  return h('p', { class: 'form-error', role: 'alert', hidden: true });
}
export function showError(el, err) {
  el.textContent = err?.message || String(err);
  el.hidden = false;
}

export const sum = (list, pickFn = (x) => x) => list.reduce((acc, x) => acc + (pickFn(x) || 0), 0);
