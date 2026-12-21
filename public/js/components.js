import {
  h, cls, icon, tip, inkOn, navigate, isYmd, parseYmd, ymd, addDays, startOfWeek, todayYmd,
  fmtRange, fmtMonth, fmtHours,
} from './lib.js';
import { state } from './state.js';

export const STATUS = [
  { key: 'todo', label: 'To do' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'review', label: 'Review' },
  { key: 'blocked', label: 'Blocked' },
  { key: 'done', label: 'Done' },
];
export const statusLabel = (key) => STATUS.find((s) => s.key === key)?.label || key;
export const PRIORITY = [
  { key: 'urgent', label: 'Urgent' },
  { key: 'high', label: 'High' },
  { key: 'medium', label: 'Medium' },
  { key: 'low', label: 'Low' },
];
export const priorityLabel = (key) => PRIORITY.find((p) => p.key === key)?.label || key;

/** Same fixed order as the server: member and project colors. */
export const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const COLOR_NAMES = ['Blue', 'Orange', 'Aqua', 'Yellow', 'Pink', 'Green', 'Violet', 'Red'];

/** The palette color fewest of `items` use yet. */
export function leastUsedColor(items) {
  let best = PALETTE[0];
  let bestCount = Infinity;
  for (const c of PALETTE) {
    const n = items.filter((x) => x.color === c).length;
    if (n < bestCount) {
      best = c;
      bestCount = n;
    }
  }
  return best;
}

let pickerCount = 0;
export function colorPicker(value) {
  const name = `color-${++pickerCount}`;
  const group = h('div', { class: 'colors', role: 'radiogroup', 'aria-label': 'Color' },
    PALETTE.map((c, i) =>
      h('label', { class: 'color-opt', title: COLOR_NAMES[i] },
        h('input', { type: 'radio', name, value: c, checked: c === value }),
        h('span', { class: 'color-dot', style: { background: c } }),
        h('span', { class: 'sr-only' }, COLOR_NAMES[i]))));
  group.getValue = () => group.querySelector('input:checked')?.value || value;
  return group;
}

export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function avatar(user, size = 'md') {
  if (!user) {
    return h('span', { class: `avatar avatar-${size} avatar-empty`, title: 'Unassigned' }, icon('user', size === 'xs' ? 11 : 13));
  }
  return h('span', {
    class: `avatar avatar-${size}`,
    style: { background: user.color, color: inkOn(user.color) },
    title: user.name,
    'aria-hidden': 'true',
  }, initials(user.name));
}

export const swatch = (color, extra) => h('span', { class: cls('swatch', extra), style: { background: color || 'var(--rule-strong)' }, 'aria-hidden': 'true' });

export function projectTag(project) {
  return h('span', { class: 'ptag' }, swatch(project.color), h('span', { class: 'ptag-name' }, project.name));
}

export function statusPill(status) {
  return h('span', { class: `pill st-${status}` }, h('span', { class: 'pill-dot', 'aria-hidden': 'true' }), statusLabel(status));
}

export function priorityMark(priority) {
  if (priority !== 'high' && priority !== 'urgent') return null;
  return h('span', { class: `prio prio-${priority}` }, icon('flag', 12), priorityLabel(priority));
}

export function pageHead(title, ...actions) {
  return h('div', { class: 'page-head' }, h('h1', {}, title), h('div', { class: 'page-actions' }, actions));
}

let sectionCount = 0;
export function section(title, body, { action, className } = {}) {
  const id = `sec-${++sectionCount}`;
  return h('section', { class: cls('section', className), 'aria-labelledby': id },
    h('div', { class: 'section-head' }, h('h2', { id }, title), action),
    body);
}

export function empty(text, action) {
  return h('div', { class: 'empty' }, h('p', {}, text), action);
}

export function iconBtn(name, label, onClick, className) {
  const b = h('button', { class: cls('icon-btn', className), type: 'button', 'aria-label': label, onClick }, icon(name, 16));
  tip(b, label);
  return b;
}

// ---------------------------------------------------------------- periods

/** The week (Mon–Sun) or month that `?period=` and `?date=` point at. */
export function readPeriod(query) {
  const mode = query.period === 'month' ? 'month' : 'week';
  const anchor = isYmd(query.date) ? parseYmd(query.date) : new Date();
  let from, to, prevFrom, prevTo, prevDate, nextDate;
  if (mode === 'week') {
    const s = startOfWeek(anchor);
    from = ymd(s);
    to = ymd(addDays(s, 6));
    prevFrom = ymd(addDays(s, -7));
    prevTo = ymd(addDays(s, -1));
    prevDate = prevFrom;
    nextDate = ymd(addDays(s, 7));
  } else {
    const y = anchor.getFullYear();
    const m = anchor.getMonth();
    from = ymd(new Date(y, m, 1));
    to = ymd(new Date(y, m + 1, 0));
    prevFrom = ymd(new Date(y, m - 1, 1));
    prevTo = ymd(new Date(y, m, 0));
    prevDate = prevFrom;
    nextDate = ymd(new Date(y, m + 1, 1));
  }
  const today = todayYmd();
  return {
    mode,
    from,
    to,
    prevFrom,
    prevTo,
    prevDate,
    nextDate,
    noun: mode,
    containsToday: from <= today && today <= to,
    isFuture: from > today,
    label: mode === 'week' ? fmtRange(from, to) : fmtMonth(from),
  };
}

export function periodControls(period, route, query) {
  const go = (patch) => navigate(route, { ...query, ...patch });
  return h('div', { class: 'period' },
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Period' },
      ['week', 'month'].map((m) =>
        h('button', {
          class: 'seg-btn',
          type: 'button',
          'aria-pressed': String(period.mode === m),
          onClick: () => go({ period: m === 'month' ? 'month' : '' }),
        }, m === 'week' ? 'Week' : 'Month'))),
    h('div', { class: 'stepper' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Previous ${period.noun}`, onClick: () => go({ date: period.prevDate }) }, icon('chevron-left', 18)),
      h('span', { class: 'period-label', 'aria-live': 'polite' }, period.label),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Next ${period.noun}`, onClick: () => go({ date: period.nextDate }) }, icon('chevron-right', 18))),
    !period.containsToday &&
      h('button', { class: 'btn btn-sm', type: 'button', onClick: () => go({ date: '' }) }, period.mode === 'week' ? 'This week' : 'This month'));
}

// ---------------------------------------------------------------- select options

export function projectOptions(currentId, noneLabel = 'No project') {
  return [
    { value: '', label: noneLabel },
    ...state.projects.filter((p) => !p.archived || p.id === currentId).map((p) => ({ value: p.id, label: p.archived ? `${p.name} (archived)` : p.name })),
  ];
}

/** What time can be logged against: your tasks first, then each project's tasks and its general work. */
export function workOptions(tasks, { current } = {}) {
  const me = state.user.id;
  const taskOpt = (t) => ({ value: `t:${t.id}`, label: t.title });
  const groups = [{ value: '', label: 'No task or project' }];
  if (current?.task_id && !tasks.some((t) => t.id === current.task_id)) {
    groups.push({ group: 'This entry', options: [{ value: `t:${current.task_id}`, label: current.task_title || 'Task' }] });
  }
  const mine = tasks.filter((t) => t.assignee_id === me);
  if (mine.length) groups.push({ group: 'My tasks', options: mine.map(taskOpt) });
  const others = tasks.filter((t) => t.assignee_id !== me);
  const projects = state.projects.filter((p) => !p.archived || p.id === current?.project_id);
  for (const p of projects) {
    groups.push({
      group: p.name,
      options: [{ value: `p:${p.id}`, label: `${p.name}: general work` }, ...others.filter((t) => t.project_id === p.id).map(taskOpt)],
    });
  }
  const loose = others.filter((t) => !t.project_id || !projects.some((p) => p.id === t.project_id));
  if (loose.length) groups.push({ group: 'Other tasks', options: loose.map(taskOpt) });
  return groups;
}
export const workValue = (x) => (x?.task_id ? `t:${x.task_id}` : x?.project_id ? `p:${x.project_id}` : '');
export function parseWork(value) {
  if (!value) return { task_id: null, project_id: null };
  const [kind, id] = value.split(':');
  return kind === 't' ? { task_id: Number(id), project_id: null } : { task_id: null, project_id: Number(id) };
}

// ---------------------------------------------------------------- figures

/** Hours per day, bucketed for the time card's color steps. */
export function heatLevel(minutes) {
  if (!minutes) return 0;
  if (minutes < 120) return 1;
  if (minutes < 240) return 2;
  if (minutes < 360) return 3;
  if (minutes < 480) return 4;
  return 5;
}

/** Logged time against capacity: blue while within it, red once over. */
export function meter(minutes, capacity) {
  if (!capacity) return h('span', { class: 'muted small' }, 'No capacity set');
  const pct = Math.round((minutes / capacity) * 100);
  const over = pct > 100;
  const el = h('div', { class: cls('meter', over && 'is-over'), tabindex: '0', 'aria-label': `${pct}% of ${fmtHours(capacity)} hours capacity` },
    h('span', { class: 'meter-track' }, h('span', { class: 'meter-fill', style: { width: `${Math.min(100, pct)}%` } })),
    h('span', { class: 'meter-label' }, over && icon('alert', 12), `${pct}%`));
  tip(el, () => [h('strong', {}, `${fmtHours(minutes)}h of ${fmtHours(capacity)}h`), h('span', {}, over ? `${fmtHours(minutes - capacity)}h over capacity` : `${fmtHours(capacity - minutes)}h left`)]);
  return el;
}
