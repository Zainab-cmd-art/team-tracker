import {
  h, clear, api, on, icon, toast, popover, modal, field, formError, showError, parseHash, hashFor, debounce,
} from './lib.js';
import { state, isAdmin, loadBootstrap } from './state.js';
import { avatar } from './components.js';
import { mountTimer } from './timer.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderTasks } from './pages/tasks.js';
import { renderTimeLog } from './pages/timelog.js';
import { renderTeam, renderProjects } from './pages/team.js';

const app = document.getElementById('app');

const PAGES = {
  dashboard: { label: 'Dashboard', render: renderDashboard },
  tasks: { label: 'Tasks', render: renderTasks },
  time: { label: 'Time log', render: renderTimeLog },
  team: { label: 'Team', render: renderTeam, admin: true },
  projects: { label: 'Projects', render: renderProjects, admin: true },
};

let current = null;
let routeToken = 0;

// ---------------------------------------------------------------- theme

const THEMES = ['system', 'light', 'dark'];
const THEME_NAMES = { system: 'Match system', light: 'Light', dark: 'Dark' };
function getTheme() {
  try {
    const t = localStorage.getItem('tt-theme');
    return THEMES.includes(t) ? t : 'system';
  } catch {
    return 'system';
  }
}
function setTheme(theme) {
  try {
    localStorage.setItem('tt-theme', theme);
  } catch {
    /* private mode */
  }
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

// ---------------------------------------------------------------- boot

async function boot() {
  try {
    const s = await api('/api/session', { quiet401: true });
    state.appName = s.appName;
    document.title = s.appName;
    if (!s.user) {
      renderLogin();
      return;
    }
    await startApp();
  } catch (err) {
    renderFatal(err);
  }
}

async function startApp() {
  await loadBootstrap();
  current = null;
  renderShell();
  await route();
}

function renderFatal(err) {
  clear(app).append(
    h('div', { class: 'login' },
      h('div', { class: 'login-card' },
        h('h1', {}, 'The tracker didn’t load'),
        h('p', { class: 'muted' }, err.message),
        h('button', { class: 'btn btn-primary', type: 'button', onClick: () => location.reload() }, 'Reload'))));
}

// ---------------------------------------------------------------- sign in

function renderLogin(message) {
  const email = h('input', { type: 'email', name: 'email', autocomplete: 'username', required: true, spellcheck: 'false' });
  const password = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true });
  const err = formError();
  if (message) showError(err, { message });
  const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Sign in');
  const form = h('form', {
    class: 'form',
    onSubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      err.hidden = true;
      try {
        await api('/api/login', { method: 'POST', body: { email: email.value, password: password.value }, quiet401: true });
        await startApp();
      } catch (x) {
        showError(err, x);
        submit.disabled = false;
        password.select();
      }
    },
  }, field('Email', email), field('Password', password), err, submit);

  clear(app).append(
    h('div', { class: 'login' },
      h('div', { class: 'login-card' },
        h('div', { class: 'brand brand-lg' }, h('span', { class: 'brand-mark' }, icon('card', 22)), h('span', { class: 'brand-name' }, state.appName)),
        h('h1', {}, 'Sign in'),
        h('p', { class: 'muted' }, 'Use the email and password your admin set up for you.'),
        form)));
  document.title = state.appName;
  email.focus();
}

async function logout() {
  try {
    await api('/api/logout', { method: 'POST', body: {} });
  } catch {
    /* signed out either way */
  }
  state.user = null;
  state.timer = null;
  renderLogin();
}

// ---------------------------------------------------------------- shell

function renderShell() {
  const nav = h('nav', { class: 'nav', 'aria-label': 'Main' },
    Object.entries(PAGES)
      .filter(([, p]) => !p.admin || isAdmin())
      .map(([key, p]) => h('a', { class: 'nav-link', href: `#/${key}`, dataset: { route: key } }, p.label)));
  const timerSlot = h('div', { class: 'timer-slot' });
  const userBtn = h('button', {
    class: 'user-btn',
    type: 'button',
    'aria-label': `Account: ${state.user.name}`,
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    onClick: () => openUserMenu(userBtn),
  }, avatar(state.user, 'sm'), icon('chevron-down', 14));
  const main = h('main', { id: 'main', class: 'page', tabindex: '-1' });

  clear(app).append(
    h('button', { class: 'skip', type: 'button', onClick: () => main.focus() }, 'Skip to content'),
    h('header', { class: 'topbar' },
      h('a', { class: 'brand', href: '#/dashboard' }, h('span', { class: 'brand-mark' }, icon('card', 18)), h('span', { class: 'brand-name' }, state.appName)),
      nav,
      h('div', { class: 'topbar-end' }, timerSlot, userBtn)),
    main);
  mountTimer(timerSlot);
}

function openUserMenu(anchor) {
  const item = (iconName, label, onClick) =>
    h('button', { class: 'menu-item', role: 'menuitem', type: 'button', onClick }, icon(iconName), label);
  const pop = popover(anchor,
    h('div', { class: 'menu', role: 'menu' },
      h('div', { class: 'menu-head' },
        h('strong', {}, state.user.name),
        h('span', { class: 'muted small' }, state.user.email),
        h('span', { class: 'muted small' }, isAdmin() ? 'Admin' : 'Member')),
      item('key', 'Change password', () => {
        pop.close();
        openPasswordDialog();
      }),
      item('moon', `Theme: ${THEME_NAMES[getTheme()]}`, () => {
        const next = THEMES[(THEMES.indexOf(getTheme()) + 1) % THEMES.length];
        setTheme(next);
        pop.close();
        toast(`Theme: ${THEME_NAMES[next]}`);
      }),
      item('logout', 'Sign out', () => {
        pop.close();
        logout();
      })));
}

function openPasswordDialog() {
  const current = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const next = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '8' });
  const err = formError();
  const formId = `pw-${Date.now()}`;
  const m = modal({
    title: 'Change password',
    size: 's',
    body: h('form', {
      id: formId,
      class: 'form',
      onSubmit: async (e) => {
        e.preventDefault();
        try {
          await api('/api/me/password', { method: 'POST', body: { current: current.value, next: next.value } });
          m.close();
          toast('Password changed. You were signed out on your other devices.');
        } catch (x) {
          showError(err, x);
        }
      },
    }, field('Current password', current), field('New password', next, { hint: 'At least 8 characters.' }), err),
    footer: [
      h('button', { class: 'btn', type: 'button', onClick: () => m.close() }, 'Cancel'),
      h('button', { class: 'btn btn-primary', type: 'submit', form: formId }, 'Change password'),
    ],
  });
  current.focus();
}

// ---------------------------------------------------------------- routing

async function route() {
  if (!state.user) return;
  const { path, query } = parseHash();
  const page = PAGES[path];
  if (!page || (page.admin && !isAdmin())) {
    location.replace(hashFor('dashboard'));
    return;
  }
  const main = document.getElementById('main');
  if (!main) return;
  const token = ++routeToken;
  const samePage = current === path;
  current = path;
  for (const a of document.querySelectorAll('.nav-link')) {
    if (a.dataset.route === path) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  // Keep the old view on screen, dimmed, while the new data loads.
  main.classList.add('is-loading');
  if (!samePage) {
    clear(main);
    window.scrollTo(0, 0);
  }
  try {
    await page.render(main, query, () => token === routeToken);
  } catch (err) {
    if (token !== routeToken || err.status === 401) return;
    clear(main).append(
      h('div', { class: 'empty' },
        h('p', {}, err.message),
        h('button', { class: 'btn', type: 'button', onClick: () => route() }, 'Try again')));
  } finally {
    if (token === routeToken) main.classList.remove('is-loading');
  }
}

const refresh = debounce(() => route(), 60);
window.addEventListener('hashchange', () => route());
on('refresh', refresh);
on('entries', () => ['dashboard', 'time', 'tasks'].includes(current) && refresh());
on('tasks', () => ['dashboard', 'tasks', 'time'].includes(current) && refresh());
on('timer', () => current === 'dashboard' && refresh());
on('unauthorized', () => {
  if (!state.user) return;
  state.user = null;
  renderLogin('Your session ended. Sign in again to continue.');
});

boot();
