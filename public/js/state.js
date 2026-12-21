import { api } from './lib.js';

/** What every page needs: who is signed in, the team, the projects and your running timer. */
export const state = {
  user: null,
  appName: 'Team Tracker',
  users: [],
  projects: [],
  timer: null,
};

export const isAdmin = () => state.user?.role === 'admin';
export const userById = (id) => state.users.find((u) => u.id === id) || null;
export const projectById = (id) => state.projects.find((p) => p.id === id) || null;
export const activeUsers = () => state.users.filter((u) => u.active);
export const activeProjects = () => state.projects.filter((p) => !p.archived);

export async function loadBootstrap() {
  const d = await api('/api/bootstrap');
  Object.assign(state, { user: d.user, appName: d.appName, users: d.users, projects: d.projects, timer: d.timer });
}
export async function refreshUsers() {
  state.users = (await api('/api/users')).users;
}
export async function refreshProjects() {
  state.projects = (await api('/api/projects')).projects;
}

export const canEditTask = (t) => {
  const u = state.user;
  return u.role === 'admin' || t.assignee_id === u.id || t.created_by === u.id || t.assignee_id == null;
};
export const canEditEntry = (e) => isAdmin() || e.user_id === state.user.id;
