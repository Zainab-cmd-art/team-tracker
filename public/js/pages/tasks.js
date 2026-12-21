import {
  h, cls, api, clear, icon, tip, toast, modal, confirmDialog, field, selectEl, formError, showError,
  debounce, hashFor, emit, fmtHours, fmtDuration, fmtDue, fmtDate, todayYmd, ymd, addDays, parseDuration,
} from '../lib.js';
import { state, isAdmin, userById, projectById, activeUsers, canEditTask } from '../state.js';
import {
  STATUS, PRIORITY, statusLabel, priorityLabel, pageHead, empty, avatar, projectTag, statusPill, priorityMark, projectOptions,
} from '../components.js';
import { startTimer } from '../timer.js';
import { openEntryModal } from './timelog.js';

const LANES = ['todo', 'in_progress', 'review', 'blocked', 'done'];
const LANE_EMPTY = {
  todo: 'Nothing waiting.',
  in_progress: 'Nothing in progress.',
  review: 'Nothing waiting for review.',
  blocked: 'Nothing blocked.',
  done: 'Nothing finished in the last two weeks.',
};
let dragId = null;

export async function renderTasks(main, query, isCurrent) {
  const { tasks } = await api('/api/tasks');
  if (!isCurrent()) return;

  const f = {
    q: query.q || '',
    assignee: query.assignee || '',
    project: query.project || '',
    status: query.status || '',
    view: query.view === 'list' ? 'list' : 'board',
  };
  const content = h('div', { class: 'tasks-content' });

  const search = h('input', {
    type: 'search',
    placeholder: 'Search tasks',
    'aria-label': 'Search tasks',
    value: f.q,
    onInput: debounce(() => {
      f.q = search.value.trim();
      sync();
    }, 120),
  });
  const assignee = selectEl(
    [
      { value: '', label: 'Everyone' },
      { value: 'me', label: 'Assigned to me' },
      { value: 'none', label: 'Unassigned' },
      ...activeUsers().map((u) => ({ value: u.id, label: u.name })),
    ],
    f.assignee,
    { 'aria-label': 'Assignee', onChange: () => { f.assignee = assignee.value; sync(); } },
  );
  const project = selectEl(
    [
      { value: '', label: 'All projects' },
      { value: 'none', label: 'No project' },
      ...state.projects.map((p) => ({ value: p.id, label: p.archived ? `${p.name} (archived)` : p.name })),
    ],
    f.project,
    { 'aria-label': 'Project', onChange: () => { f.project = project.value; sync(); } },
  );
  const status = selectEl(
    [{ value: '', label: 'Any status' }, ...STATUS.map((s) => ({ value: s.key, label: s.label }))],
    f.status,
    { 'aria-label': 'Status', onChange: () => { f.status = status.value; sync(); } },
  );
  const viewButtons = ['board', 'list'].map((v) =>
    h('button', {
      class: 'seg-btn',
      type: 'button',
      'aria-pressed': String(f.view === v),
      onClick: () => {
        f.view = v;
        viewButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(['board', 'list'][i] === v)));
        sync();
      },
    }, icon(v, 14), v === 'board' ? 'Board' : 'List'));

  function sync() {
    history.replaceState(null, '', hashFor('tasks', {
      q: f.q,
      assignee: f.assignee,
      project: f.project,
      status: f.view === 'list' ? f.status : '',
      view: f.view === 'list' ? 'list' : '',
    }));
    status.hidden = f.view !== 'list';
    const shown = tasks.filter((t) => matches(t, f));
    clear(content).append(f.view === 'board' ? board(shown, tasks, sync) : list(shown));
  }

  clear(main).append(
    pageHead('Tasks', h('button', { class: 'btn btn-primary', type: 'button', onClick: () => openTaskModal(null) }, icon('plus', 14), 'New task')),
    h('div', { class: 'toolbar' },
      h('div', { class: 'search' }, icon('search', 15), search),
      assignee,
      project,
      status,
      h('div', { class: 'toolbar-end' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'View' }, viewButtons))),
    content,
  );
  sync();
}

function matches(t, f) {
  if (f.q) {
    const q = f.q.toLowerCase();
    if (!t.title.toLowerCase().includes(q) && !(t.description || '').toLowerCase().includes(q)) return false;
  }
  if (f.assignee === 'me' && t.assignee_id !== state.user.id) return false;
  if (f.assignee === 'none' && t.assignee_id != null) return false;
  if (f.assignee && !['me', 'none'].includes(f.assignee) && t.assignee_id !== Number(f.assignee)) return false;
  if (f.project === 'none' && t.project_id != null) return false;
  if (f.project && f.project !== 'none' && t.project_id !== Number(f.project)) return false;
  if (f.view === 'list' && f.status && t.status !== f.status) return false;
  return true;
}

const isOverdue = (t) => t.status !== 'done' && t.due_date && t.due_date < todayYmd();

// ---------------------------------------------------------------- board

function board(shown, all, rerender) {
  const cutoff = ymd(addDays(new Date(), -14));
  return h('div', { class: 'board' }, LANES.map((st) => {
    let items = shown.filter((t) => t.status === st);
    let older = 0;
    if (st === 'done') {
      items.sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || ''));
      const recent = items.filter((t) => !t.completed_at || ymd(new Date(t.completed_at)) >= cutoff);
      older = items.length - recent.length;
      items = recent;
    }
    const lane = h('section', { class: `lane st-${st}`, 'aria-label': statusLabel(st) },
      h('header', { class: 'lane-head' },
        h('span', { class: `swatch st-${st}`, 'aria-hidden': 'true' }),
        h('h2', {}, statusLabel(st)),
        h('span', { class: 'lane-count' }, String(items.length))),
      h('div', { class: 'lane-body' }, items.length ? items.map(taskCard) : h('p', { class: 'lane-empty' }, LANE_EMPTY[st])),
      older > 0 && h('a', { class: 'lane-more', href: hashFor('tasks', { view: 'list', status: 'done' }) }, `${older} older in the list view`));

    lane.addEventListener('dragover', (e) => {
      if (dragId == null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      lane.classList.add('is-drop');
    });
    lane.addEventListener('dragleave', (e) => {
      if (!lane.contains(e.relatedTarget)) lane.classList.remove('is-drop');
    });
    lane.addEventListener('drop', (e) => {
      e.preventDefault();
      lane.classList.remove('is-drop');
      const task = all.find((t) => t.id === dragId);
      dragId = null;
      if (task && task.status !== st) moveTask(task, st, rerender);
    });
    return lane;
  }));
}

async function moveTask(task, status, rerender) {
  if (!canEditTask(task)) {
    toast('You can move tasks assigned to you, tasks you created, and unassigned tasks.', { tone: 'error' });
    return;
  }
  const before = { status: task.status, completed_at: task.completed_at };
  task.status = status;
  task.completed_at = status === 'done' ? new Date().toISOString() : null;
  rerender();
  try {
    const r = await api(`/api/tasks/${task.id}`, { method: 'PATCH', body: { status } });
    Object.assign(task, r.task);
    rerender();
  } catch (err) {
    Object.assign(task, before);
    rerender();
    toast(err.message, { tone: 'error' });
  }
}

function taskCard(t) {
  const p = projectById(t.project_id);
  const a = userById(t.assignee_id);
  const overdue = isOverdue(t);
  const card = h('div', {
    class: cls('task-card', overdue && 'is-overdue'),
    role: 'button',
    tabindex: '0',
    draggable: 'true',
    'aria-label': `${t.title}. ${statusLabel(t.status)}. ${a ? a.name : 'Unassigned'}${overdue ? '. Overdue' : ''}`,
  },
  h('div', { class: 'tc-top' }, p ? projectTag(p) : h('span', { class: 'ptag ptag-none' }, 'No project'), priorityMark(t.priority)),
  h('h3', { class: 'tc-title' }, t.title),
  h('div', { class: 'tc-meta' },
    avatar(a, 'xs'),
    t.due_date && h('span', { class: cls('tc-due', overdue && 'is-overdue') }, overdue && icon('alert', 12), fmtDue(t.due_date, t.status === 'done')),
    h('span', { class: 'tc-hours' },
      t.estimate_minutes ? `${fmtHours(t.logged_minutes)} / ${fmtHours(t.estimate_minutes)}h` : t.logged_minutes ? `${fmtHours(t.logged_minutes)}h` : '')),
  t.estimate_minutes ? progressBar(t.logged_minutes, t.estimate_minutes) : null);

  card.addEventListener('click', () => openTaskModal(t));
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openTaskModal(t);
    }
  });
  card.addEventListener('dragstart', (e) => {
    dragId = t.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(t.id));
    card.classList.add('is-dragging');
  });
  card.addEventListener('dragend', () => {
    dragId = null;
    card.classList.remove('is-dragging');
    document.querySelectorAll('.lane.is-drop').forEach((l) => l.classList.remove('is-drop'));
  });
  return card;
}

function progressBar(logged, estimate) {
  const pct = Math.round((logged / estimate) * 100);
  const el = h('div', { class: cls('progress', pct > 100 && 'is-over') },
    h('span', { class: 'progress-fill', style: { width: `${Math.min(100, pct)}%` } }));
  tip(el, () => [
    h('strong', {}, `${pct}% of the estimate`),
    h('span', {}, `${fmtHours(logged)}h logged of ${fmtHours(estimate)}h`),
  ]);
  return el;
}

// ---------------------------------------------------------------- list

const STATUS_RANK = { in_progress: 0, review: 1, blocked: 2, todo: 3, done: 4 };
const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };

function list(tasks) {
  if (!tasks.length) return empty('No tasks match these filters.');
  const sorted = [...tasks].sort((a, b) => {
    if (a.status === 'done' || b.status === 'done') {
      if (a.status !== b.status) return a.status === 'done' ? 1 : -1;
      return (b.completed_at || '').localeCompare(a.completed_at || '');
    }
    const due = (a.due_date || '9999').localeCompare(b.due_date || '9999');
    if (due) return due;
    return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || STATUS_RANK[a.status] - STATUS_RANK[b.status];
  });
  const cols = ['Task', 'Assignee', 'Project', 'Status', 'Priority', 'Due', 'Logged', 'Estimate'];
  return h('div', { class: 'table-wrap' },
    h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, cols.map((c, i) => h('th', { scope: 'col', class: i >= 6 ? 'num' : null }, c)))),
      h('tbody', {}, sorted.map((t) => {
        const a = userById(t.assignee_id);
        const p = projectById(t.project_id);
        const overdue = isOverdue(t);
        const over = t.estimate_minutes && t.logged_minutes > t.estimate_minutes;
        return h('tr', { class: 'row-link', onClick: () => openTaskModal(t) },
          h('td', { class: 'cell-title' }, h('button', {
            class: 'link',
            type: 'button',
            onClick: (e) => {
              e.stopPropagation();
              openTaskModal(t);
            },
          }, t.title)),
          h('td', {}, h('span', { class: 'who' }, avatar(a, 'xs'), a ? a.name : 'Unassigned')),
          h('td', {}, p ? projectTag(p) : h('span', { class: 'muted' }, 'None')),
          h('td', {}, statusPill(t.status)),
          h('td', {}, priorityLabel(t.priority)),
          h('td', { class: cls(overdue && 'danger-text') }, t.due_date ? (overdue ? fmtDue(t.due_date) : fmtDate(t.due_date)) : ''),
          h('td', { class: cls('num', over && 'danger-text') }, t.logged_minutes ? `${fmtHours(t.logged_minutes)}h` : ''),
          h('td', { class: 'num' }, t.estimate_minutes ? `${fmtHours(t.estimate_minutes)}h` : ''));
      }))));
}

// ---------------------------------------------------------------- task dialog

/** Opens a task to view or edit it, or a blank one (task = null) to create. */
export function openTaskModal(task) {
  const isNew = !task;
  const t = task
    ? { ...task }
    : { title: '', description: '', status: 'todo', priority: 'medium', assignee_id: isAdmin() ? null : state.user.id, project_id: null, estimate_minutes: null, due_date: null };
  const editable = isNew || canEditTask(t);

  const assigneeChoices = isAdmin()
    ? [{ value: '', label: 'Unassigned' }, ...activeUsers().map((u) => ({ value: u.id, label: u.name }))]
    : [{ value: '', label: 'Unassigned' }, { value: state.user.id, label: `${state.user.name} (you)` }];
  if (t.assignee_id && !assigneeChoices.some((o) => o.value === t.assignee_id)) {
    assigneeChoices.push({ value: t.assignee_id, label: userById(t.assignee_id)?.name || 'Someone else' });
  }

  const f = {
    title: h('input', { type: 'text', required: true, maxlength: '200', value: t.title }),
    description: h('textarea', { rows: '4', maxlength: '5000', placeholder: 'Details, links, what done looks like' }, t.description || ''),
    status: selectEl(STATUS.map((s) => ({ value: s.key, label: s.label })), t.status),
    priority: selectEl(PRIORITY.map((p) => ({ value: p.key, label: p.label })), t.priority),
    assignee: selectEl(assigneeChoices, t.assignee_id ?? ''),
    project: selectEl(projectOptions(t.project_id), t.project_id ?? ''),
    estimate: h('input', { type: 'text', inputmode: 'decimal', placeholder: 'e.g. 6', value: t.estimate_minutes ? fmtHours(t.estimate_minutes) : '' }),
    due: h('input', { type: 'date', value: t.due_date || '' }),
  };
  if (!editable) for (const el of Object.values(f)) el.disabled = true;

  const err = formError();
  const formId = `task-form-${Date.now()}`;
  const form = h('form', { id: formId, class: 'form', onSubmit: save },
    !editable && h('p', { class: 'notice' }, 'This task belongs to someone else, so you can see it but not change it.'),
    field('Title', f.title),
    field('Description', f.description),
    h('div', { class: 'form-row' }, field('Status', f.status), field('Priority', f.priority)),
    h('div', { class: 'form-row' }, field('Assignee', f.assignee), field('Project', f.project)),
    h('div', { class: 'form-row' }, field('Estimate (hours)', f.estimate, { hint: 'Like 6, 1.5 or 1:30' }), field('Due date', f.due)),
    err);

  const m = modal({
    title: isNew ? 'New task' : 'Task',
    size: isNew ? 'm' : 'l',
    body: isNew ? form : h('div', { class: 'task-modal' }, form, taskSide(t)),
    footer: [
      !isNew && isAdmin() && h('button', { class: 'btn btn-danger foot-start', type: 'button', onClick: remove }, icon('trash', 14), 'Delete'),
      h('button', { class: 'btn', type: 'button', onClick: () => m.close() }, editable ? 'Cancel' : 'Close'),
      editable && h('button', { class: 'btn btn-primary', type: 'submit', form: formId }, isNew ? 'Create task' : 'Save task'),
    ],
  });
  if (isNew) f.title.focus();

  async function save(e) {
    e.preventDefault();
    err.hidden = true;
    const est = f.estimate.value.trim();
    const estimate = est ? parseDuration(est) : null;
    if (est && estimate == null) {
      showError(err, { message: 'Write the estimate in hours, like 6, 1.5 or 1:30.' });
      return;
    }
    const body = {
      title: f.title.value,
      description: f.description.value,
      status: f.status.value,
      priority: f.priority.value,
      assignee_id: f.assignee.value ? Number(f.assignee.value) : null,
      project_id: f.project.value ? Number(f.project.value) : null,
      estimate_minutes: estimate,
      due_date: f.due.value || null,
    };
    try {
      if (isNew) await api('/api/tasks', { method: 'POST', body });
      else await api(`/api/tasks/${t.id}`, { method: 'PATCH', body });
      m.close();
      toast(isNew ? 'Task created.' : 'Task saved.');
      emit('tasks');
    } catch (x) {
      showError(err, x);
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: 'Delete this task?',
      message: t.logged_minutes
        ? `“${t.title}” has ${fmtHours(t.logged_minutes)}h logged. Those entries stay in the time log under the project, without the task.`
        : `“${t.title}” will be deleted. This can’t be undone.`,
      confirmLabel: 'Delete task',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/tasks/${t.id}`, { method: 'DELETE' });
      m.close();
      toast('Task deleted.');
      emit('tasks');
    } catch (x) {
      showError(err, x);
    }
  }
}

function taskSide(t) {
  const box = h('aside', { class: 'task-side', 'aria-label': 'Time on this task' }, h('h3', {}, 'Time'), h('p', { class: 'muted small' }, 'Loading…'));
  const load = async () => {
    try {
      const { task, entries } = await api(`/api/tasks/${t.id}`);
      const running = state.timer?.task_id === task.id;
      clear(box).append(
        h('h3', {}, 'Time'),
        h('div', { class: 'side-total' },
          h('span', { class: 'side-big' }, `${fmtHours(task.logged_minutes)}h`),
          h('span', { class: 'muted' }, task.estimate_minutes ? `of ${fmtHours(task.estimate_minutes)}h estimated` : 'logged')),
        task.estimate_minutes ? progressBar(task.logged_minutes, task.estimate_minutes) : null,
        h('div', { class: 'side-actions' },
          running
            ? h('span', { class: 'pill st-in_progress' }, h('span', { class: 'pill-dot' }), 'Your timer is on this task')
            : h('button', {
                class: 'btn btn-sm',
                type: 'button',
                onClick: async () => {
                  try {
                    await startTimer({ task_id: task.id });
                    toast('Timer started.');
                    load();
                  } catch (x) {
                    toast(x.message, { tone: 'error' });
                  }
                },
              }, icon('play', 12), 'Start timer'),
          h('button', {
            class: 'btn btn-sm',
            type: 'button',
            onClick: () => openEntryModal(null, {
              task_id: task.id,
              task_title: task.title,
              project_id: task.project_id,
              // Admins usually log for the person doing the work.
              user_id: isAdmin() && task.assignee_id ? task.assignee_id : state.user.id,
            }, { onSaved: load }),
          }, icon('plus', 12), 'Log time')),
        entries.length
          ? h('ul', { class: 'side-entries' }, entries.slice(0, 100).map((e) =>
              h('li', {},
                h('span', { class: 'side-date' }, fmtDate(e.date)),
                h('span', {}, isAdmin() ? userById(e.user_id)?.name || '' : ''),
                h('span', { class: 'side-dur' }, fmtDuration(e.minutes)),
                e.note && h('span', { class: 'side-note' }, e.note))))
          : h('p', { class: 'muted small' }, isAdmin() ? 'No time logged on this task yet.' : 'You haven’t logged time on this task yet.'));
    } catch (x) {
      clear(box).append(h('h3', {}, 'Time'), h('p', { class: 'form-error' }, x.message));
    }
  };
  load();
  return box;
}
