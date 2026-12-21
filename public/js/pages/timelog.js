import {
  h, cls, api, qs, clear, icon, toast, modal, field, selectEl, formError, showError, navigate, emit, sum,
  fmtHours, fmtDuration, fmtDayFull, todayYmd, parseDuration,
} from '../lib.js';
import { state, isAdmin, userById, projectById, activeUsers, canEditEntry } from '../state.js';
import {
  readPeriod, periodControls, pageHead, empty, avatar, projectTag, workOptions, workValue, parseWork, iconBtn,
} from '../components.js';

// Remembers the quick-log choices (day, person, task) between refreshes of the page.
let quick = null;

export async function renderTimeLog(main, query, isCurrent) {
  const period = readPeriod(query);
  const filters = {
    from: period.from,
    to: period.to,
    user: isAdmin() ? query.user || '' : '',
    project: query.project || '',
  };
  const [{ entries }, { tasks }] = await Promise.all([
    api(`/api/entries?${qs(filters)}`),
    api('/api/tasks?recent=14'),
  ]);
  if (!isCurrent()) return;

  const go = (patch) => navigate('time', { ...query, ...patch });
  const memberSel = isAdmin()
    ? selectEl(
        [{ value: '', label: 'Everyone' }, ...state.users.map((u) => ({ value: u.id, label: u.active ? u.name : `${u.name} (inactive)` }))],
        filters.user,
        { 'aria-label': 'Member', onChange: () => go({ user: memberSel.value }) },
      )
    : null;
  const projectSel = selectEl(
    [{ value: '', label: 'All projects' }, { value: 'none', label: 'No project' }, ...state.projects.map((p) => ({ value: p.id, label: p.name }))],
    filters.project,
    { 'aria-label': 'Project', onChange: () => go({ project: projectSel.value }) },
  );

  clear(main).append(
    pageHead('Time log', periodControls(period, 'time', query)),
    h('div', { class: 'toolbar' },
      memberSel,
      projectSel,
      h('div', { class: 'toolbar-end' },
        h('a', { class: 'btn', href: `/api/entries/export.csv?${qs(filters)}`, download: '' }, icon('download', 14), 'Export CSV'))),
    quickLog(tasks, period, filters),
    summary(entries),
    dayGroups(entries),
  );
}

function quickLog(tasks, period, filters) {
  const today = todayYmd();
  const defaultDate = period.containsToday ? today : period.to < today ? period.to : period.from;
  if (!quick || quick.period !== period.from) quick = { ...quick, period: period.from, date: defaultDate };

  const date = h('input', { type: 'date', required: true, value: quick.date || defaultDate });
  const who = isAdmin()
    ? selectEl(activeUsers().map((u) => ({ value: u.id, label: u.name })), quick.user || filters.user || state.user.id)
    : null;
  // First time here: start on the task you're working on, as the timer does.
  const current = tasks.find((t) => t.assignee_id === state.user.id && t.status === 'in_progress');
  const work = selectEl(workOptions(tasks), quick.work ?? (current ? `t:${current.id}` : ''));
  const hours = h('input', { type: 'text', inputmode: 'decimal', required: true, placeholder: '1.5 or 1:30', autocomplete: 'off' });
  const note = h('input', { type: 'text', maxlength: '500', placeholder: 'Optional' });
  const err = formError();
  const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Log time');

  return h('form', {
    class: 'quick',
    'aria-label': 'Log time',
    onSubmit: async (e) => {
      e.preventDefault();
      err.hidden = true;
      const minutes = parseDuration(hours.value);
      if (!minutes) {
        showError(err, { message: 'Write the hours like 1.5, 1:30 or 45m.' });
        hours.focus();
        return;
      }
      if (minutes > 1440) {
        showError(err, { message: 'One entry can be at most 24 hours.' });
        return;
      }
      quick = { period: period.from, date: date.value, user: who ? who.value : '', work: work.value };
      submit.disabled = true;
      try {
        await api('/api/entries', {
          method: 'POST',
          body: { date: date.value, minutes, note: note.value, user_id: who ? Number(who.value) : undefined, ...parseWork(work.value) },
        });
        toast(`Logged ${fmtDuration(minutes)}.`);
        emit('entries');
      } catch (x) {
        showError(err, x);
        submit.disabled = false;
      }
    },
  },
  h('h2', { class: 'quick-title' }, 'Log time'),
  h('div', { class: 'quick-fields' },
    field('Date', date, { className: 'q-date' }),
    who && field('Member', who, { className: 'q-member' }),
    field('Task', work, { className: 'q-task' }),
    field('Hours', hours, { className: 'q-hours' }),
    field('Note', note, { className: 'q-note' }),
    submit),
  err);
}

function summary(entries) {
  if (!entries.length) return null;
  return h('p', { class: 'log-summary' },
    h('strong', {}, `${fmtHours(sum(entries, (e) => e.minutes))}h`),
    ` in ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`);
}

function dayGroups(entries) {
  if (!entries.length) return empty('No time logged in this period. Use the form above to log some.');
  const byDay = new Map();
  for (const e of entries) {
    if (!byDay.has(e.date)) byDay.set(e.date, []);
    byDay.get(e.date).push(e);
  }
  return h('div', { class: 'daylog' }, [...byDay].map(([day, list]) =>
    h('section', { class: 'day', 'aria-label': fmtDayFull(day) },
      h('header', { class: 'day-head' },
        h('h3', {}, fmtDayFull(day)),
        h('span', { class: 'day-sum' }, `${fmtHours(sum(list, (e) => e.minutes))}h`)),
      h('ul', { class: cls('entries', !isAdmin() && 'is-own') }, list.map(entryRow)))));
}

function entryRow(e) {
  const u = userById(e.user_id);
  const p = projectById(e.project_id);
  return h('li', { class: 'entry' },
    isAdmin() && h('span', { class: 'entry-who' }, avatar(u, 'xs'), h('span', {}, u?.name || 'Former member')),
    h('span', { class: 'entry-what' },
      h('span', { class: 'entry-task' }, e.task_title || (p ? 'General work' : 'No task')),
      p && projectTag(p)),
    h('span', { class: 'entry-note' }, e.note || ''),
    h('span', { class: 'entry-dur' },
      e.source === 'timer' && h('span', { class: 'entry-src', title: 'Logged with the timer' }, icon('clock', 12)),
      fmtDuration(e.minutes)),
    h('span', { class: 'entry-actions' },
      canEditEntry(e) && [
        iconBtn('pencil', 'Edit entry', () => openEntryModal(e)),
        iconBtn('trash', 'Delete entry', () => deleteEntry(e)),
      ]));
}

async function deleteEntry(e) {
  try {
    await api(`/api/entries/${e.id}`, { method: 'DELETE' });
    emit('entries');
    toast(`Deleted ${fmtDuration(e.minutes)} from ${fmtDayFull(e.date)}.`, {
      action: {
        label: 'Undo',
        onClick: async () => {
          try {
            await api('/api/entries', {
              method: 'POST',
              body: { user_id: e.user_id, date: e.date, minutes: e.minutes, note: e.note, task_id: e.task_id, project_id: e.project_id },
            });
            emit('entries');
          } catch (x) {
            toast(x.message, { tone: 'error' });
          }
        },
      },
    });
  } catch (x) {
    toast(x.message, { tone: 'error' });
  }
}

/** Edits an entry, or logs a new one (entry = null) with `defaults` such as a task. */
export async function openEntryModal(entry, defaults = {}, { onSaved } = {}) {
  const isNew = !entry;
  const e = entry || { date: todayYmd(), minutes: null, note: '', user_id: state.user.id, task_id: null, project_id: null, ...defaults };
  let tasks = [];
  try {
    tasks = (await api('/api/tasks?recent=14')).tasks;
  } catch {
    /* the select still offers projects */
  }

  const date = h('input', { type: 'date', required: true, value: e.date });
  const who = isAdmin()
    ? selectEl(state.users.filter((u) => u.active || u.id === e.user_id).map((u) => ({ value: u.id, label: u.name })), e.user_id)
    : null;
  const work = selectEl(workOptions(tasks, { current: e }), workValue(e));
  const hours = h('input', { type: 'text', inputmode: 'decimal', required: true, placeholder: '1.5 or 1:30', autocomplete: 'off', value: e.minutes ? fmtDuration(e.minutes) : '' });
  const note = h('input', { type: 'text', maxlength: '500', value: e.note || '' });
  const err = formError();
  const formId = `entry-form-${Date.now()}`;

  const m = modal({
    title: isNew ? 'Log time' : 'Edit time entry',
    body: h('form', {
      id: formId,
      class: 'form',
      onSubmit: async (ev) => {
        ev.preventDefault();
        err.hidden = true;
        const minutes = parseDuration(hours.value);
        if (!minutes || minutes > 1440) {
          showError(err, { message: 'Write the hours like 1.5, 1:30 or 45m, up to 24 hours.' });
          return;
        }
        const body = { date: date.value, minutes, note: note.value, ...parseWork(work.value) };
        if (who) body.user_id = Number(who.value);
        try {
          if (isNew) await api('/api/entries', { method: 'POST', body });
          else await api(`/api/entries/${e.id}`, { method: 'PATCH', body });
          m.close();
          toast(isNew ? `Logged ${fmtDuration(minutes)}.` : 'Time entry saved.');
          emit('entries');
          onSaved?.();
        } catch (x) {
          showError(err, x);
        }
      },
    },
    h('div', { class: 'form-row' }, field('Date', date), who ? field('Member', who) : field('Hours', hours, { hint: 'Like 1.5, 1:30 or 45m' })),
    field('Task', work),
    who && field('Hours', hours, { hint: 'Like 1.5, 1:30 or 45m' }),
    field('Note', note),
    err),
    footer: [
      h('button', { class: 'btn', type: 'button', onClick: () => m.close() }, 'Cancel'),
      h('button', { class: 'btn btn-primary', type: 'submit', form: formId }, isNew ? 'Log time' : 'Save entry'),
    ],
  });
  hours.focus();
}
