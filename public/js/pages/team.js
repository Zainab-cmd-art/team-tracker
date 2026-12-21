import {
  h, cls, api, qs, clear, icon, toast, modal, confirmDialog, field, checkField, selectEl, formError, showError,
  emit, hashFor, fmtHours, ymd,
} from '../lib.js';
import { state, refreshUsers, refreshProjects } from '../state.js';
import { pageHead, empty, avatar, swatch, colorPicker, leastUsedColor } from '../components.js';

const HOURS = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

// ---------------------------------------------------------------- team

export async function renderTeam(main, query, isCurrent) {
  const { users } = await api('/api/users');
  if (!isCurrent()) return;
  state.users = users;

  const rows = users.map((u) =>
    h('tr', { class: cls('row-link', !u.active && 'is-inactive'), onClick: () => openMemberModal(u) },
      h('td', {},
        h('button', {
          class: 'member',
          type: 'button',
          onClick: (e) => {
            e.stopPropagation();
            openMemberModal(u);
          },
        },
        avatar(u, 'md'),
        h('span', { class: 'member-text' }, h('span', { class: 'member-name' }, u.name), h('span', { class: 'member-title' }, u.title || '')))),
      h('td', {}, u.email || h('span', { class: 'muted' }, 'No email')),
      h('td', {}, u.role === 'admin' ? 'Admin' : 'Member'),
      h('td', { class: 'num' }, `${HOURS.format(u.capacity_hours)}h`),
      h('td', {}, u.tracked ? 'Shown' : h('span', { class: 'muted' }, 'Hidden')),
      h('td', {}, u.has_login ? 'Can sign in' : h('span', { class: 'muted' }, 'No password')),
      h('td', {}, u.active ? 'Active' : 'Inactive')));

  clear(main).append(
    pageHead('Team', h('button', { class: 'btn btn-primary', type: 'button', onClick: () => openMemberModal(null) }, icon('plus', 14), 'Add member')),
    h('p', { class: 'page-intro' },
      'Everyone whose hours and tasks you track. Give someone a password so they can sign in and log their own time. Members see only their own hours; admins see everyone’s.'),
    users.length
      ? h('div', { class: 'table-wrap' },
          h('table', { class: 'table' },
            h('thead', {}, h('tr', {}, ['Member', 'Email', 'Role', 'Weekly capacity', 'Dashboard', 'Sign-in', 'Status']
              .map((c, i) => h('th', { scope: 'col', class: i === 3 ? 'num' : null }, c)))),
            h('tbody', {}, rows)))
      : empty('No one here yet.'),
  );
}

function openMemberModal(u) {
  const isNew = !u;
  const isSelf = u && u.id === state.user.id;
  const name = h('input', { type: 'text', required: true, maxlength: '80', value: u?.name || '', autocomplete: 'off' });
  const title = h('input', { type: 'text', maxlength: '80', value: u?.title || '', placeholder: 'e.g. Backend engineer' });
  const email = h('input', { type: 'email', maxlength: '200', value: u?.email || '', placeholder: 'Needed to sign in', autocomplete: 'off' });
  const role = selectEl([{ value: 'member', label: 'Member' }, { value: 'admin', label: 'Admin' }], u?.role || 'member');
  const capacity = h('input', { type: 'number', min: '0', max: '168', step: '0.5', required: true, value: u ? String(u.capacity_hours) : '40' });
  const colors = colorPicker(u?.color || leastUsedColor(state.users));
  const tracked = h('input', { type: 'checkbox', checked: u ? u.tracked : true });
  const active = h('input', { type: 'checkbox', checked: u ? u.active : true });
  const password = h('input', {
    type: 'password',
    autocomplete: 'new-password',
    minlength: '8',
    placeholder: u?.has_login ? 'Leave blank to keep the current one' : 'At least 8 characters',
  });
  const err = formError();
  const formId = `member-form-${Date.now()}`;
  let removeLogin = false;

  const loginNote = h('p', { class: 'muted small' },
    u?.has_login
      ? 'They can sign in now. A new password replaces the old one and signs them out everywhere.'
      : 'Set a password so they can sign in and log their own time. Share it with them privately.');
  const removeBtn = u?.has_login && !isSelf
    ? h('button', {
        class: 'btn btn-sm btn-danger',
        type: 'button',
        onClick: () => {
          removeLogin = !removeLogin;
          removeBtn.textContent = removeLogin ? 'Keep sign-in' : 'Remove sign-in';
          loginNote.textContent = removeLogin
            ? 'Sign-in will be removed when you save. Their hours and tasks stay.'
            : 'They can sign in now. A new password replaces the old one and signs them out everywhere.';
          password.disabled = removeLogin;
        },
      }, 'Remove sign-in')
    : null;

  const m = modal({
    title: isNew ? 'Add member' : u.name,
    body: h('form', { id: formId, class: 'form', onSubmit: save },
      h('div', { class: 'form-row' }, field('Name', name), field('Job title', title)),
      h('div', { class: 'form-row' },
        field('Email', email),
        field('Role', role, { hint: 'Admins see everyone’s hours and manage the team.' })),
      h('div', { class: 'form-row' },
        field('Weekly capacity (hours)', capacity, { hint: 'Hours they’re expected to work in a full week.' }),
        field('Color', colors)),
      checkField('Show on the dashboard', tracked, 'Turn this off for people whose hours you don’t track, such as yourself.'),
      h('fieldset', { class: 'fieldset' },
        h('legend', {}, 'Sign-in'),
        loginNote,
        field(u?.has_login ? 'New password' : 'Password', password),
        removeBtn),
      !isNew && checkField('Active', active, 'Inactive members are hidden from the dashboard and can’t sign in. Their history stays.'),
      err),
    footer: [
      !isNew && !isSelf && h('button', { class: 'btn btn-danger foot-start', type: 'button', onClick: remove }, icon('trash', 14), 'Delete'),
      h('button', { class: 'btn', type: 'button', onClick: () => m.close() }, 'Cancel'),
      h('button', { class: 'btn btn-primary', type: 'submit', form: formId }, isNew ? 'Add member' : 'Save member'),
    ],
  });
  name.focus();

  async function save(e) {
    e.preventDefault();
    err.hidden = true;
    const body = {
      name: name.value,
      title: title.value,
      email: email.value,
      role: role.value,
      capacity_hours: Number(capacity.value),
      color: colors.getValue(),
      tracked: tracked.checked,
    };
    if (!isNew) body.active = active.checked;
    if (password.value && !removeLogin) body.password = password.value;
    if (removeLogin) body.remove_login = true;
    try {
      if (isNew) await api('/api/users', { method: 'POST', body });
      else await api(`/api/users/${u.id}`, { method: 'PATCH', body });
      await refreshUsers();
      if (isSelf) Object.assign(state.user, { name: body.name, title: body.title, color: body.color });
      m.close();
      toast(isNew ? `${body.name} added.` : `${body.name} saved.`);
      emit('refresh');
    } catch (x) {
      showError(err, x);
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: `Delete ${u.name}?`,
      message: 'This removes them from the team for good. Someone who has logged time can only be deactivated, so their history stays.',
      confirmLabel: 'Delete member',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/users/${u.id}`, { method: 'DELETE' });
      await refreshUsers();
      m.close();
      toast(`${u.name} deleted.`);
      emit('refresh');
    } catch (x) {
      showError(err, x);
    }
  }
}

// ---------------------------------------------------------------- projects

export async function renderProjects(main, query, isCurrent) {
  const now = new Date();
  const from = ymd(new Date(now.getFullYear(), now.getMonth(), 1));
  const to = ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  const { projects } = await api(`/api/projects?${qs({ from, to })}`);
  if (!isCurrent()) return;
  state.projects = projects;

  const monthName = now.toLocaleDateString(undefined, { month: 'long' });
  const rows = projects.map((p) =>
    h('tr', { class: cls('row-link', p.archived && 'is-inactive'), onClick: () => openProjectModal(p) },
      h('td', {},
        h('button', {
          class: 'link who',
          type: 'button',
          onClick: (e) => {
            e.stopPropagation();
            openProjectModal(p);
          },
        }, swatch(p.color), p.name)),
      h('td', { class: 'num' }, h('a', { href: hashFor('tasks', { project: p.id }), onClick: (e) => e.stopPropagation() }, String(p.open_tasks))),
      h('td', { class: 'num' }, h('a', { href: hashFor('time', { project: p.id, period: 'month' }), onClick: (e) => e.stopPropagation() }, `${fmtHours(p.minutes)}h`)),
      h('td', {}, p.archived ? 'Archived' : 'Active')));

  clear(main).append(
    pageHead('Projects', h('button', { class: 'btn btn-primary', type: 'button', onClick: () => openProjectModal(null) }, icon('plus', 14), 'Add project')),
    h('p', { class: 'page-intro' }, 'Group tasks and time by project to see where the team’s hours go. Archived projects drop out of pickers but keep their history.'),
    projects.length
      ? h('div', { class: 'table-wrap' },
          h('table', { class: 'table' },
            h('thead', {}, h('tr', {},
              h('th', { scope: 'col' }, 'Project'),
              h('th', { scope: 'col', class: 'num' }, 'Open tasks'),
              h('th', { scope: 'col', class: 'num' }, `Hours in ${monthName}`),
              h('th', { scope: 'col' }, 'Status'))),
            h('tbody', {}, rows)))
      : empty('No projects yet. Add one to group tasks and hours.'),
  );
}

function openProjectModal(p) {
  const isNew = !p;
  const name = h('input', { type: 'text', required: true, maxlength: '80', value: p?.name || '', autocomplete: 'off' });
  const colors = colorPicker(p?.color || leastUsedColor(state.projects));
  const archived = h('input', { type: 'checkbox', checked: p?.archived || false });
  const err = formError();
  const formId = `project-form-${Date.now()}`;

  const m = modal({
    title: isNew ? 'Add project' : p.name,
    size: 's',
    body: h('form', { id: formId, class: 'form', onSubmit: save },
      field('Name', name),
      field('Color', colors),
      !isNew && checkField('Archived', archived, 'Hide it from task and time pickers. Its tasks and hours stay.'),
      err),
    footer: [
      !isNew && h('button', { class: 'btn btn-danger foot-start', type: 'button', onClick: remove }, icon('trash', 14), 'Delete'),
      h('button', { class: 'btn', type: 'button', onClick: () => m.close() }, 'Cancel'),
      h('button', { class: 'btn btn-primary', type: 'submit', form: formId }, isNew ? 'Add project' : 'Save project'),
    ],
  });
  name.focus();

  async function save(e) {
    e.preventDefault();
    err.hidden = true;
    const body = { name: name.value, color: colors.getValue() };
    if (!isNew) body.archived = archived.checked;
    try {
      if (isNew) await api('/api/projects', { method: 'POST', body });
      else await api(`/api/projects/${p.id}`, { method: 'PATCH', body });
      await refreshProjects();
      m.close();
      toast(isNew ? `${body.name} added.` : `${body.name} saved.`);
      emit('refresh');
    } catch (x) {
      showError(err, x);
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: `Delete ${p.name}?`,
      message: 'Its tasks and time entries stay, without a project. To keep the history grouped, archive it instead.',
      confirmLabel: 'Delete project',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/projects/${p.id}`, { method: 'DELETE' });
      await refreshProjects();
      m.close();
      toast(`${p.name} deleted.`);
      emit('refresh');
    } catch (x) {
      showError(err, x);
    }
  }
}
