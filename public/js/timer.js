import {
  h, clear, api, on, emit, icon, toast, popover, field, selectEl, formError, showError,
  fmtClock, fmtDuration, tzOffset,
} from './lib.js';
import { state, projectById } from './state.js';
import { workOptions, parseWork } from './components.js';

const elapsedSeconds = (t) => (Date.now() - Date.parse(t.started_at)) / 1000;
export const timerLabel = (t) => t.task_title || projectById(t.project_id)?.name || t.note || 'No task';

export async function startTimer({ task_id = null, project_id = null, note = '' } = {}) {
  const r = await api('/api/timer/start', { method: 'POST', body: { task_id, project_id, note, tz: tzOffset() } });
  state.timer = r.timer;
  if (r.stopped) toast(`Logged ${fmtDuration(r.stopped.minutes)} from your previous timer.`);
  emit('timer');
  if (r.stopped) emit('entries');
  if (r.movedTask) emit('tasks');
}

export async function stopTimer() {
  const r = await api('/api/timer/stop', { method: 'POST', body: { tz: tzOffset() } });
  state.timer = null;
  emit('timer');
  if (r.entry) {
    toast(`Logged ${fmtDuration(r.entry.minutes)}${r.entry.task_title ? ` to ${r.entry.task_title}` : ''}.`);
    emit('entries');
  } else {
    toast('Timer stopped. It ran for under a minute, so nothing was logged.');
  }
}

async function discardTimer() {
  await api('/api/timer/discard', { method: 'POST', body: {} });
  state.timer = null;
  emit('timer');
  toast('Timer discarded. Nothing was logged.');
}

async function openStart(anchor) {
  let tasks;
  try {
    tasks = (await api('/api/tasks?open=1')).tasks;
  } catch (err) {
    toast(err.message, { tone: 'error' });
    return;
  }
  const work = selectEl(workOptions(tasks), '');
  const mineNow = tasks.find((t) => t.assignee_id === state.user.id && t.status === 'in_progress');
  if (mineNow) work.value = `t:${mineNow.id}`;
  const note = h('input', { type: 'text', maxlength: 500, placeholder: 'Optional' });
  const err = formError();
  const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, icon('play', 14), 'Start timer');
  const pop = popover(anchor,
    h('form', {
      class: 'pop-form',
      onSubmit: async (e) => {
        e.preventDefault();
        submit.disabled = true;
        try {
          await startTimer({ ...parseWork(work.value), note: note.value });
          pop.close();
        } catch (x) {
          showError(err, x);
          submit.disabled = false;
        }
      },
    },
    h('h3', { class: 'pop-title' }, 'What are you working on?'),
    field('Task', work),
    field('Note', note),
    err,
    h('div', { class: 'pop-actions' }, submit)));
}

function openRunning(anchor) {
  const t = state.timer;
  const started = new Date(t.started_at);
  const pop = popover(anchor,
    h('div', { class: 'pop-form' },
      h('h3', { class: 'pop-title' }, timerLabel(t)),
      h('p', { class: 'muted small' }, `Started at ${started.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}${t.note ? `. ${t.note}` : ''}`),
      h('div', { class: 'pop-actions' },
        h('button', {
          class: 'btn btn-danger',
          type: 'button',
          onClick: async () => {
            pop.close();
            try {
              await discardTimer();
            } catch (x) {
              toast(x.message, { tone: 'error' });
            }
          },
        }, 'Discard'),
        h('button', {
          class: 'btn btn-primary',
          type: 'button',
          onClick: async () => {
            pop.close();
            try {
              await stopTimer();
            } catch (x) {
              toast(x.message, { tone: 'error' });
            }
          },
        }, icon('stop', 12), 'Stop and log'))));
}

function updateTitle() {
  document.title = state.timer ? `${fmtClock(elapsedSeconds(state.timer))} ${timerLabel(state.timer)}` : state.appName;
}

let unmount = null;

/** The timer in the top bar: a Start button, or the running clock with Stop. */
export function mountTimer(slot) {
  unmount?.();
  const render = () => {
    clear(slot);
    const t = state.timer;
    if (!t) {
      const start = h('button', { class: 'btn timer-start', type: 'button', 'aria-haspopup': 'dialog', onClick: () => openStart(start) }, icon('play', 12), 'Start timer');
      slot.append(start);
    } else {
      const label = h('button', { class: 'timer-label', type: 'button', 'aria-haspopup': 'dialog', title: timerLabel(t), onClick: () => openRunning(label) },
        h('span', { class: 'timer-clock' }, fmtClock(elapsedSeconds(t))),
        h('span', { class: 'timer-task' }, timerLabel(t)));
      slot.append(
        h('div', { class: 'timer is-running' },
          h('span', { class: 'live-dot', 'aria-hidden': 'true' }),
          label,
          h('button', {
            class: 'btn btn-stop',
            type: 'button',
            onClick: async (e) => {
              e.currentTarget.disabled = true;
              try {
                await stopTimer();
              } catch (x) {
                toast(x.message, { tone: 'error' });
                render();
              }
            },
          }, icon('stop', 12), 'Stop')));
    }
    updateTitle();
  };
  const off = on('timer', render);
  render();
  const tick = setInterval(() => {
    if (!state.timer) return;
    const clock = slot.querySelector('.timer-clock');
    if (clock) clock.textContent = fmtClock(elapsedSeconds(state.timer));
    updateTitle();
  }, 1000);
  unmount = () => {
    off();
    clearInterval(tick);
  };
}
