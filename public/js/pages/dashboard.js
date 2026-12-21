import {
  h, cls, api, qs, icon, tip, clear, sum, hashFor,
  fmtHours, fmtDuration, fmtDayFull, fmtWeekday, fmtAgo, fmtDue,
  eachDay, isWeekend, parseYmd, ymd, addDays, daysFrom, todayYmd, tzOffset, previousWorkday,
} from '../lib.js';
import { state, isAdmin, userById, projectById } from '../state.js';
import {
  readPeriod, periodControls, pageHead, section, empty, avatar, swatch, heatLevel, meter, statusLabel,
} from '../components.js';
import { openTaskModal } from './tasks.js';

const HEAT_LABELS = ['None', 'Under 2h', '2–4h', '4–6h', '6–8h', '8h or more'];
const LONG_DAY = 10 * 60;

export async function renderDashboard(main, query, isCurrent) {
  const period = readPeriod(query);
  // Mid-period, compare against the same point of the previous period, not all of it.
  let prevTo = period.prevTo;
  if (period.containsToday) {
    const cut = ymd(addDays(parseYmd(period.prevFrom), daysFrom(period.from, todayYmd())));
    if (cut < prevTo) prevTo = cut;
  }
  const data = await api(`/api/dashboard?${qs({
    from: period.from,
    to: period.to,
    prev_from: period.prevFrom,
    prev_to: prevTo,
    today: todayYmd(),
    tz: tzOffset(),
  })}`);
  if (!isCurrent()) return;

  clear(main).append(
    pageHead(isAdmin() ? 'Team dashboard' : 'My dashboard', periodControls(period, 'dashboard', query)),
    figures(data, period),
    timeCard(data, period),
    h('div', { class: 'cols' }, projectsBlock(data, period), statusBlock(data, period)),
    h('div', { class: 'cols' }, attentionBlock(data, period), activityBlock(data)),
  );
}

// ---------------------------------------------------------------- headline figures

function figures(d, period) {
  const t = d.totals;
  const pct = t.capacity_minutes ? Math.round((t.minutes / t.capacity_minutes) * 100) : null;
  let trend = '';
  if (t.prev_minutes != null) {
    const against = period.containsToday ? `this point last ${period.noun}` : `the previous ${period.noun}`;
    if (!t.prev_minutes) trend = `Nothing logged by ${against}`;
    else {
      const delta = Math.round(((t.minutes - t.prev_minutes) / t.prev_minutes) * 100);
      trend = `${delta > 0 ? '↑' : delta < 0 ? '↓' : '='} ${Math.abs(delta)}% vs ${against}`;
    }
  }
  const finished = period.containsToday ? `this ${period.noun}` : `that ${period.noun}`;
  return h('section', { class: 'figures', 'aria-label': 'Summary' },
    figure('Hours logged', fmtHours(t.minutes), 'h', trend),
    figure('Capacity used', pct == null ? '–' : String(pct), pct == null ? '' : '%',
      t.capacity_minutes ? `of ${fmtHours(t.capacity_minutes)}h for the ${period.noun}` : 'No capacity set', { danger: pct > 100 }),
    figure('In progress', String(t.in_progress + t.review), '', t.review ? `${t.review} waiting for review` : 'None waiting for review'),
    figure('Done', String(t.done_in_period), '', `tasks finished ${finished}`),
    figure('Overdue', String(t.overdue), '', t.blocked ? `${t.blocked} blocked` : 'None blocked', { danger: t.overdue > 0 }));
}

function figure(label, value, unit, sub, { danger } = {}) {
  return h('div', { class: cls('figure', danger && 'is-danger') },
    h('div', { class: 'figure-label' }, danger && icon('alert', 13), label),
    h('div', { class: 'figure-value' }, value, unit && h('span', { class: 'figure-unit' }, unit)),
    sub && h('div', { class: 'figure-sub' }, sub));
}

// ---------------------------------------------------------------- the time card

function timeCard(d, period) {
  const days = eachDay(period.from, period.to);
  const month = period.mode === 'month';
  const today = todayYmd();
  const hasLongDay = d.members.some((m) => Object.values(m.days).some((v) => v > LONG_DAY));

  const head = h('tr', {},
    h('th', { scope: 'col', class: 'col-member' }, 'Member'),
    days.map((day) => h('th', {
      scope: 'col',
      class: cls('col-day', isWeekend(day) && 'is-weekend', day === today && 'is-today'),
      title: fmtDayFull(day),
    }, month
      ? monthDayLabel(day, today)
      : [h('span', { class: 'day-name' }, fmtWeekday(day)), h('span', { class: 'day-num' }, String(parseYmd(day).getDate()))])),
    h('th', { scope: 'col', class: 'col-total' }, 'Total'),
    h('th', { scope: 'col', class: 'col-cap' }, 'Capacity'),
    h('th', { scope: 'col', class: 'col-tasks' }, 'Tasks'));

  const rows = d.members.map((m) => memberRow(m, days, period, today));
  const foot = d.members.length > 1 ? teamRow(d, days, month) : null;

  const legend = h('div', { class: 'legend', 'aria-hidden': 'true' },
    h('span', { class: 'legend-title' }, 'Hours per day'),
    HEAT_LABELS.map((label, level) => h('span', { class: 'legend-item' }, h('span', { class: `heat-key heat-${level}` }), label)),
    hasLongDay && h('span', { class: 'legend-item' }, h('span', { class: 'long-key' }), 'Over 10h'));

  const body = d.members.length
    ? h('div', { class: 'grid-scroll' },
        h('table', { class: cls('timecard', month && 'is-month') },
          h('caption', { class: 'sr-only' }, `Hours logged per day, ${period.label}`),
          h('thead', {}, head),
          h('tbody', {}, rows),
          foot && h('tfoot', {}, foot)))
    : empty(isAdmin() ? 'No one is on the dashboard yet. Add your team to start tracking hours.' : 'You’re not on the dashboard.',
        isAdmin() && h('a', { class: 'btn btn-primary', href: hashFor('team') }, 'Add your team'));

  return h('section', { class: 'card timecard-card', 'aria-labelledby': 'tc-title' },
    h('div', { class: 'card-head' },
      h('div', {},
        h('h2', { id: 'tc-title' }, 'Time card'),
        h('p', { class: 'muted small' }, period.label)),
      d.members.length > 0 && legend),
    body);
}

/** In the month strip, only Mondays, the 1st and today carry a number; the rest stay quiet. */
function monthDayLabel(day, today) {
  const d = parseYmd(day);
  const shown = d.getDay() === 1 || d.getDate() === 1 || day === today;
  return h('span', { class: 'day-num' }, shown ? String(d.getDate()) : h('span', { class: 'sr-only' }, String(d.getDate())));
}

function memberRow(m, days, period, today) {
  const month = period.mode === 'month';
  const name = h('th', { scope: 'row', class: 'col-member' },
    h('a', {
      class: 'member',
      href: hashFor('time', { user: isAdmin() ? m.id : '', period: month ? 'month' : '', date: period.from }),
      title: `See ${m.name}’s time log`,
    },
    avatar(m, 'md'),
    h('span', { class: 'member-text' },
      h('span', { class: 'member-name' }, m.name),
      m.timer
        ? h('span', { class: 'member-live' }, h('span', { class: 'live-dot', 'aria-hidden': 'true' }), h('span', {}, `On ${m.timer.task_title || m.timer.note || 'a timer'}`))
        : h('span', { class: 'member-title' }, m.title || ' '))));

  const cells = days.map((day) => {
    const minutes = m.days[day] || 0;
    const level = heatLevel(minutes);
    const chip = h('span', { class: cls('heat', `heat-${level}`, minutes > LONG_DAY && 'is-long', day > today && 'is-future') },
      month ? h('span', { class: 'sr-only' }, minutes ? `${fmtHours(minutes)} hours` : 'none') : minutes ? fmtHours(minutes) : '');
    tip(chip, () => [
      h('strong', {}, minutes ? `${fmtHours(minutes)}h` : 'No time logged'),
      h('span', {}, `${m.name}, ${fmtDayFull(day)}`),
      minutes > LONG_DAY && h('span', { class: 'tip-warn' }, 'Long day: over 10 hours'),
    ]);
    return h('td', { class: cls('col-day', isWeekend(day) && 'is-weekend', day === today && 'is-today') }, chip);
  });

  const tasks = h('td', { class: 'col-tasks' },
    h('span', { class: 'tasks-open' }, `${m.open} open`),
    m.overdue > 0 && h('span', { class: 'tasks-overdue' }, icon('alert', 12), `${m.overdue} overdue`));

  return h('tr', {},
    name,
    cells,
    h('td', { class: 'col-total' }, fmtHours(m.minutes)),
    h('td', { class: 'col-cap' }, meter(m.minutes, m.capacity_minutes)),
    tasks);
}

function teamRow(d, days, month) {
  const perDay = (day) => sum(d.members, (m) => m.days[day] || 0);
  return h('tr', {},
    h('th', { scope: 'row', class: 'col-member' }, h('span', { class: 'team-label' }, 'Team')),
    month
      ? h('td', { colspan: String(days.length), class: 'col-day' })
      : days.map((day) => {
          const v = perDay(day);
          return h('td', { class: cls('col-day', isWeekend(day) && 'is-weekend') }, h('span', { class: 'day-total' }, v ? fmtHours(v) : ''));
        }),
    h('td', { class: 'col-total' }, fmtHours(d.totals.minutes)),
    h('td', { class: 'col-cap' }, meter(d.totals.minutes, d.totals.capacity_minutes)),
    h('td', { class: 'col-tasks' }, h('span', { class: 'tasks-open' }, `${sum(d.members, (m) => m.open)} open`)));
}

// ---------------------------------------------------------------- projects and tasks

function projectsBlock(d, period) {
  const rows = d.by_project;
  const total = sum(rows, (r) => r.minutes);
  const max = Math.max(1, ...rows.map((r) => r.minutes));
  const body = rows.length
    ? h('ol', { class: 'rank' }, rows.map((r) => {
        const name = r.name || 'No project';
        const share = total ? Math.round((r.minutes / total) * 100) : 0;
        const row = h('li', { class: 'rank-row' },
          h('a', { class: 'rank-name', href: hashFor('time', { project: r.project_id ?? 'none', period: period.mode === 'month' ? 'month' : '', date: period.from }) },
            swatch(r.color), h('span', { class: 'rank-label' }, name)),
          h('span', { class: 'rank-track' },
            h('span', { class: 'rank-bar', style: { '--r': r.minutes / max } }),
            h('span', { class: 'rank-value' }, `${fmtHours(r.minutes)}h`)));
        tip(row, () => [h('strong', {}, `${fmtHours(r.minutes)}h`), h('span', {}, `${name}: ${share}% of the time logged`)]);
        return row;
      }))
    : empty(period.isFuture ? 'This period hasn’t started yet.' : `No time logged this ${period.noun}.`);
  return section('Hours by project', body);
}

const STATUS_ORDER = ['todo', 'in_progress', 'review', 'blocked', 'done'];

function statusBlock(d, period) {
  const t = d.totals;
  const counts = { todo: t.todo, in_progress: t.in_progress, review: t.review, blocked: t.blocked, done: t.done_in_period };
  const label = (k) => (k === 'done' ? `Done ${period.containsToday ? 'this' : 'that'} ${period.noun}` : statusLabel(k));
  const total = sum(STATUS_ORDER, (k) => counts[k]);
  const title = isAdmin() ? 'Tasks by status' : 'My tasks by status';
  if (!total) {
    return section(title, empty('No tasks yet.', h('a', { class: 'btn', href: hashFor('tasks') }, 'Go to tasks')));
  }
  const bar = h('div', { class: 'segbar', role: 'img', 'aria-label': STATUS_ORDER.map((k) => `${label(k)}: ${counts[k]}`).join(', ') },
    STATUS_ORDER.filter((k) => counts[k] > 0).map((k) => {
      const part = h('span', { class: `seg-part st-${k}`, style: { flexGrow: String(counts[k]) } });
      tip(part, () => [h('strong', {}, String(counts[k])), h('span', {}, label(k))]);
      return part;
    }));
  const list = h('ul', { class: 'status-list' },
    STATUS_ORDER.map((k) =>
      h('li', {},
        h('a', { href: hashFor('tasks', { view: 'list', status: k, assignee: isAdmin() ? '' : 'me' }) },
          h('span', { class: `swatch st-${k}`, 'aria-hidden': 'true' }),
          h('span', { class: 'status-name' }, label(k)),
          h('span', { class: 'status-count' }, String(counts[k]))))));
  return section(title, [bar, list]);
}

// ---------------------------------------------------------------- attention and activity

function attentionBlock(d, period) {
  const items = [];
  for (const t of d.overdue) items.push(taskItem(t, 'overdue'));
  for (const t of d.blocked) if (!d.overdue.some((o) => o.id === t.id)) items.push(taskItem(t, 'blocked'));
  for (const m of d.members) {
    if (m.capacity_minutes && m.minutes > m.capacity_minutes) {
      items.push(memberItem(m, 'over', `At ${Math.round((m.minutes / m.capacity_minutes) * 100)}% of capacity ${period.containsToday ? 'this' : 'that'} ${period.noun}`));
    }
  }
  if (isAdmin() && period.containsToday) {
    const prev = previousWorkday(todayYmd());
    for (const m of d.members) {
      // Someone added since the previous workday hasn't had a chance to log anything yet.
      const quiet = m.last_date ? m.last_date < prev : !m.joined || m.joined < prev;
      if (m.capacity_hours > 0 && !m.timer && quiet) {
        items.push(memberItem(m, 'quiet', m.last_date ? `No time logged since ${fmtDayFull(m.last_date)}` : 'No time logged yet'));
      }
    }
  }
  return section('Needs attention',
    items.length ? h('ul', { class: 'attention' }, items) : empty('Nothing needs attention. No tasks are overdue or blocked.'));
}

function taskItem(t, kind) {
  const who = userById(t.assignee_id);
  const project = projectById(t.project_id);
  return h('li', { class: `att att-${kind}` },
    h('span', { class: 'att-icon' }, icon(kind === 'blocked' ? 'ban' : 'alert', 16)),
    h('div', { class: 'att-body' },
      h('button', { class: 'link att-title', type: 'button', onClick: () => openTaskModal(t) }, t.title),
      h('span', { class: 'att-meta' },
        h('span', {}, who ? who.name : 'Unassigned'),
        project && h('span', {}, project.name))),
    h('span', { class: 'att-tag' }, kind === 'overdue' ? fmtDue(t.due_date) : 'Blocked'));
}

function memberItem(m, kind, text) {
  return h('li', { class: `att att-${kind}` },
    h('span', { class: 'att-icon' }, icon(kind === 'over' ? 'alert' : 'clock', 16)),
    h('div', { class: 'att-body' },
      h('a', { class: 'link att-title', href: hashFor('time', { user: m.id }) }, m.name),
      h('span', { class: 'att-meta' }, h('span', {}, text))),
    h('span', { class: 'att-tag' }, kind === 'over' ? 'Over capacity' : 'Quiet'));
}

function activityBlock(d) {
  const me = state.user.id;
  const body = d.recent.length
    ? h('ul', { class: 'activity' }, d.recent.map((e) => {
        const u = userById(e.user_id);
        const what = e.task_title || projectById(e.project_id)?.name || e.note || 'No task';
        return h('li', {},
          avatar(u, 'sm'),
          h('div', { class: 'act-body' },
            h('div', { class: 'act-line' }, h('strong', {}, e.user_id === me ? 'You' : u?.name || 'Someone'), ` logged ${fmtDuration(e.minutes)}`),
            h('div', { class: 'act-what' }, what)),
          h('time', { class: 'act-when', datetime: e.created_at, title: new Date(e.created_at).toLocaleString() }, fmtAgo(e.created_at)));
      }))
    : empty('No time logged yet.');
  return section('Latest time logged', body);
}
