import { hashPassword, verifyPassword, newToken, hashToken } from './auth.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Fixed categorical order for member and project colors (validated for color-vision deficiency). */
export const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const STATUSES = ['todo', 'in_progress', 'review', 'blocked', 'done'];
export const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const COOKIE = 'tt_session';

const bad = (message) => new HttpError(400, message);
const forbidden = (message = 'You don’t have access to that.') => new HttpError(403, message);
const notFound = (message = 'That item doesn’t exist anymore.') => new HttpError(404, message);

export function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

// ---------------------------------------------------------------- validation

function text(value, label, { max = 200, required = false } = {}) {
  if (value == null || (typeof value === 'string' && value.trim() === '')) {
    if (required) throw bad(`${label} is required.`);
    return '';
  }
  if (typeof value !== 'string') throw bad(`${label} must be text.`);
  const s = value.trim();
  if (s.length > max) throw bad(`${label} can be at most ${max} characters.`);
  return s;
}
function toId(value, label = 'ID') {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) throw bad(`${label} is not valid.`);
  return n;
}
const optId = (value, label) => (value == null || value === '' ? null : toId(value, label));
function int(value, label, min, max) {
  const n = typeof value === 'number' ? value : Number(value);
  if (value === '' || value == null || !Number.isInteger(n) || n < min || n > max) {
    throw bad(`${label} must be a whole number from ${min} to ${max}.`);
  }
  return n;
}
const optInt = (value, label, min, max) => (value == null || value === '' ? null : int(value, label, min, max));
function num(value, label, min, max) {
  const n = typeof value === 'number' ? value : Number(value);
  if (value === '' || value == null || !Number.isFinite(n) || n < min || n > max) {
    throw bad(`${label} must be a number from ${min} to ${max}.`);
  }
  return n;
}
function oneOf(value, label, values) {
  if (!values.includes(value)) throw bad(`${label} must be one of: ${values.join(', ')}.`);
  return value;
}
export function isYmd(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function date(value, label) {
  if (!isYmd(value)) throw bad(`${label} must be a date like 2026-12-31.`);
  return value;
}
const optDate = (value, label) => (value == null || value === '' ? null : date(value, label));
function email(value) {
  const s = text(value, 'Email', { max: 200 }).toLowerCase();
  if (!s) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('Enter a valid email address.');
  return s;
}
function color(value) {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) throw bad('Pick a color from the list.');
  return value.toLowerCase();
}
function newPassword(value) {
  if (typeof value !== 'string' || value.length < 8) throw bad('Passwords need at least 8 characters.');
  if (value.length > 200) throw bad('Passwords can be at most 200 characters.');
  return value;
}
function tzOffset(value) {
  if (value == null || value === '') return 0;
  const n = Number(value);
  if (!Number.isInteger(n) || n < -840 || n > 840) throw bad('Time zone offset is not valid.');
  return n;
}
const sqlNow = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const iso = (col) => `CASE WHEN ${col} IS NULL THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%SZ', ${col}) END`;

function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);
}
function countWorkdays(from, to) {
  let n = 0;
  const d = new Date(`${from}T00:00:00Z`);
  while (d.toISOString().slice(0, 10) <= to) {
    const g = d.getUTCDay();
    if (g !== 0 && g !== 6) n++;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return n;
}
function range(query) {
  const from = date(query.from, 'Start date');
  const to = date(query.to, 'End date');
  if (from > to) throw bad('The start date must be on or before the end date.');
  if (daysBetween(from, to) > 400) throw bad('Pick a range of 400 days or less.');
  return { from, to };
}

// ---------------------------------------------------------------- sign-in throttling

function createLimiter({ max = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const hits = new Map();
  return {
    check(key) {
      const h = hits.get(key);
      if (h && h.until > Date.now() && h.count >= max) {
        throw new HttpError(429, 'Too many sign-in attempts. Wait 15 minutes, then try again.');
      }
    },
    fail(key) {
      const now = Date.now();
      if (hits.size > 10000) for (const [k, v] of hits) if (v.until <= now) hits.delete(k);
      const h = hits.get(key);
      if (!h || h.until <= now) hits.set(key, { count: 1, until: now + windowMs });
      else h.count += 1;
    },
    reset(key) {
      hits.delete(key);
    },
  };
}

// ---------------------------------------------------------------- first admin

/** Creates the first admin account from ADMIN_EMAIL / ADMIN_PASSWORD when there is none. */
export async function bootstrapAdmin(db) {
  const admins = db.get(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin'`).n;
  if (admins > 0) return;
  const adminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = String(process.env.ADMIN_PASSWORD || '');
  if (!adminEmail || !adminPassword) {
    console.warn('No admin account yet. Set ADMIN_EMAIL and ADMIN_PASSWORD (see .env.example), then restart.');
    return;
  }
  if (adminPassword.length < 8) {
    console.warn('ADMIN_PASSWORD needs at least 8 characters. No admin account was created.');
    return;
  }
  const existing = db.get('SELECT id FROM users WHERE email = ?', adminEmail);
  const hash = await hashPassword(adminPassword);
  if (existing) {
    db.run(`UPDATE users SET role = 'admin', password_hash = ?, active = 1 WHERE id = ?`, hash, existing.id);
  } else {
    db.run(
      `INSERT INTO users (name, email, password_hash, role, title, capacity_hours, tracked, color)
       VALUES (?, ?, ?, 'admin', ?, 40, 0, ?)`,
      String(process.env.ADMIN_NAME || 'Admin').trim().slice(0, 80) || 'Admin',
      adminEmail,
      hash,
      String(process.env.ADMIN_TITLE || '').trim().slice(0, 80),
      PALETTE[6],
    );
  }
  console.log(`Admin account ready for ${adminEmail}.`);
}

// ---------------------------------------------------------------- API

export function createApi({ db, config }) {
  const routes = [];
  const limiter = createLimiter();

  function add(method, pattern, handler, auth = 'user') {
    const keys = [];
    const source = pattern.replace(/[.]/g, '\\.').replace(/:(\w+)/g, (_, key) => {
      keys.push(key);
      return '([^/]+)';
    });
    routes.push({ method, re: new RegExp(`^${source}$`), keys, handler, auth });
  }

  const exists = (table, id) => Boolean(db.get(`SELECT 1 AS ok FROM ${table} WHERE id = ?`, id));
  function mustExist(table, id, label) {
    if (!exists(table, id)) throw bad(`${label} not found.`);
  }

  // ---------- sessions

  function parseCookies(header) {
    const out = {};
    for (const part of String(header || '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    return out;
  }
  function isHttps(req) {
    if (req.socket.encrypted) return true;
    return config.trustProxy && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  }
  function setSessionCookie(req, res, value, maxAge) {
    const parts = [`${COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
    const secure = config.cookieSecure === 'auto' ? isHttps(req) : config.cookieSecure;
    if (secure) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  }
  function sessionFromReq(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) return null;
    const tokenHash = hashToken(token);
    const user = db.get(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1 AND u.password_hash IS NOT NULL`,
      tokenHash,
      new Date().toISOString(),
    );
    return user ? { user, tokenHash } : null;
  }
  function clientIp(req) {
    if (config.trustProxy) {
      const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (fwd) return fwd;
    }
    return req.socket.remoteAddress || 'unknown';
  }
  function checkOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return;
    let host;
    try {
      host = new URL(origin).host;
    } catch {
      throw forbidden('Cross-site request blocked.');
    }
    const allowed = [req.headers.host];
    if (config.trustProxy && req.headers['x-forwarded-host']) {
      allowed.push(String(req.headers['x-forwarded-host']).split(',')[0].trim());
    }
    if (!allowed.includes(host)) throw forbidden('Cross-site request blocked.');
  }
  async function readJson(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1_000_000) throw new HttpError(413, 'That request is too large.');
      chunks.push(chunk);
    }
    if (!size) return {};
    if (!String(req.headers['content-type'] || '').includes('application/json')) {
      throw new HttpError(415, 'Send the request as JSON.');
    }
    let value;
    try {
      value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw bad('The request body isn’t valid JSON.');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad('The request body must be a JSON object.');
    return value;
  }

  // ---------- users

  const USER_COLS = `id, name, email, role, title, color, capacity_hours, tracked, active,
    (password_hash IS NOT NULL) AS has_login, ${iso('created_at')} AS created_at`;
  const adminUserView = (r) => ({ ...r, tracked: Boolean(r.tracked), active: Boolean(r.active), has_login: Boolean(r.has_login) });
  const memberUserView = (r) => ({ id: r.id, name: r.name, title: r.title, color: r.color, active: Boolean(r.active) });
  const selfView = (u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    title: u.title,
    color: u.color,
    capacity_hours: u.capacity_hours,
    tracked: Boolean(u.tracked),
  });
  function listUsers(viewer) {
    const rows = db.all(`SELECT ${USER_COLS} FROM users ORDER BY active DESC, name COLLATE NOCASE`);
    return rows.map(viewer.role === 'admin' ? adminUserView : memberUserView);
  }
  function getUserAdmin(id) {
    const row = db.get(`SELECT ${USER_COLS} FROM users WHERE id = ?`, id);
    return row ? adminUserView(row) : null;
  }
  function nextColor(table) {
    const used = db.all(`SELECT color, COUNT(*) AS n FROM ${table} GROUP BY color`);
    const counts = new Map(used.map((r) => [r.color, r.n]));
    let best = PALETTE[0];
    let bestCount = Infinity;
    for (const c of PALETTE) {
      const n = counts.get(c) || 0;
      if (n < bestCount) {
        best = c;
        bestCount = n;
      }
    }
    return best;
  }
  function assertKeepsAnAdmin(changingId, next) {
    const others = db.get(
      `SELECT COUNT(*) AS n FROM users
       WHERE role = 'admin' AND active = 1 AND password_hash IS NOT NULL AND id != ?`,
      changingId,
    ).n;
    const stays = next.role === 'admin' && next.active && next.has_login;
    if (!others && !stays) throw bad('Keep at least one active admin who can sign in.');
  }

  // ---------- projects

  function listProjects(viewer, query = {}) {
    const from = optDate(query.from, 'Start date');
    const to = optDate(query.to, 'End date');
    const rows = db.all(
      `SELECT p.id, p.name, p.color, p.archived,
         (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status != 'done') AS open_tasks,
         (SELECT COALESCE(SUM(e.minutes), 0) FROM time_entries e
            WHERE e.project_id = p.id AND (? IS NULL OR e.date >= ?) AND (? IS NULL OR e.date <= ?)) AS minutes
       FROM projects p ORDER BY p.archived, p.name COLLATE NOCASE`,
      from,
      from,
      to,
      to,
    );
    return rows.map((r) => ({
      ...r,
      archived: Boolean(r.archived),
      minutes: viewer.role === 'admin' ? r.minutes : null,
    }));
  }

  // ---------- tasks

  const TASK_SELECT = `SELECT t.id, t.title, t.description, t.project_id, t.assignee_id, t.status, t.priority,
      t.estimate_minutes, t.due_date, t.created_by,
      ${iso('t.created_at')} AS created_at, ${iso('t.updated_at')} AS updated_at, ${iso('t.completed_at')} AS completed_at,
      COALESCE((SELECT SUM(e.minutes) FROM time_entries e WHERE e.task_id = t.id), 0) AS logged_minutes
    FROM tasks t`;
  const getTask = (id) => db.get(`${TASK_SELECT} WHERE t.id = ?`, id);
  const canEditTask = (user, task) =>
    user.role === 'admin' || task.assignee_id === user.id || task.created_by === user.id || task.assignee_id == null;

  // ---------- time entries

  const ENTRY_SELECT = `SELECT e.id, e.user_id, e.task_id, e.project_id, e.date, e.minutes, e.note, e.source,
      ${iso('e.created_at')} AS created_at, t.title AS task_title
    FROM time_entries e LEFT JOIN tasks t ON t.id = e.task_id`;
  const getEntry = (id) => db.get(`${ENTRY_SELECT} WHERE e.id = ?`, id);

  function entryFilters(user, query) {
    const { from, to } = range(query);
    const where = ['e.date >= ?', 'e.date <= ?'];
    const params = [from, to];
    if (user.role !== 'admin') {
      where.push('e.user_id = ?');
      params.push(user.id);
    } else if (query.user) {
      where.push('e.user_id = ?');
      params.push(toId(query.user, 'Member'));
    }
    if (query.project === 'none') where.push('e.project_id IS NULL');
    else if (query.project) {
      where.push('e.project_id = ?');
      params.push(toId(query.project, 'Project'));
    }
    if (query.task) {
      where.push('e.task_id = ?');
      params.push(toId(query.task, 'Task'));
    }
    return { where: where.join(' AND '), params, from, to };
  }

  /** Validates an entry body. For an update, `current` holds the stored entry and only sent fields change. */
  function entryInput(user, body, current) {
    const out = current ? { ...current } : {};
    if (!current || 'user_id' in body) {
      const uid = body.user_id == null || body.user_id === '' ? (current ? current.user_id : user.id) : toId(body.user_id, 'Member');
      if (user.role !== 'admin' && uid !== user.id) throw forbidden('You can only log your own time.');
      if (uid !== user.id) mustExist('users', uid, 'Member');
      out.user_id = uid;
    }
    if (!current || 'date' in body) out.date = date(body.date, 'Date');
    if (!current || 'minutes' in body) out.minutes = int(body.minutes, 'Duration in minutes', 1, 1440);
    if (!current || 'note' in body) out.note = text(body.note, 'Note', { max: 500 });
    if (!current || 'task_id' in body || 'project_id' in body) {
      const taskId = 'task_id' in body ? optId(body.task_id, 'Task') : (out.task_id ?? null);
      if (taskId) {
        const task = db.get('SELECT id, project_id FROM tasks WHERE id = ?', taskId);
        if (!task) throw bad('Task not found.');
        out.task_id = task.id;
        out.project_id = task.project_id;
      } else {
        out.task_id = null;
        const projectId = 'project_id' in body ? optId(body.project_id, 'Project') : (out.project_id ?? null);
        if (projectId) mustExist('projects', projectId, 'Project');
        out.project_id = projectId;
      }
    }
    return out;
  }

  // ---------- timer

  function getTimer(userId) {
    return (
      db.get(
        `SELECT tm.task_id, tm.project_id, tm.note, tm.started_at, t.title AS task_title
         FROM timers tm LEFT JOIN tasks t ON t.id = tm.task_id WHERE tm.user_id = ?`,
        userId,
      ) || null
    );
  }
  /** Stops the running timer and logs it. Returns the new entry, `null` if under a minute, or `undefined` if none ran. */
  function stopTimer(userId, tz) {
    const timer = db.get('SELECT * FROM timers WHERE user_id = ?', userId);
    if (!timer) return undefined;
    const started = Date.parse(timer.started_at);
    const elapsed = Date.now() - started;
    if (elapsed < 60_000) {
      db.run('DELETE FROM timers WHERE user_id = ?', userId);
      return null;
    }
    const minutes = Math.min(1440, Math.round(elapsed / 60_000));
    const day = new Date(started + tz * 60_000).toISOString().slice(0, 10);
    const id = db.tx(() => {
      const r = db.run(
        `INSERT INTO time_entries (user_id, task_id, project_id, date, minutes, note, source)
         VALUES (?, ?, ?, ?, ?, ?, 'timer')`,
        userId,
        timer.task_id,
        timer.project_id,
        day,
        minutes,
        timer.note,
      );
      db.run('DELETE FROM timers WHERE user_id = ?', userId);
      return r.lastInsertRowid;
    });
    return getEntry(id);
  }

  // ================================================================ routes

  // ---------- session

  add(
    'GET',
    '/api/session',
    ({ req }) => {
      const s = sessionFromReq(req);
      return { user: s ? selfView(s.user) : null, appName: config.appName };
    },
    'none',
  );

  add(
    'POST',
    '/api/login',
    async ({ req, res, body }) => {
      const loginEmail = String(body.email || '').trim().toLowerCase().slice(0, 200);
      const password = String(body.password || '').slice(0, 200);
      const ipKey = `ip:${clientIp(req)}`;
      const emailKey = `email:${loginEmail}`;
      limiter.check(ipKey);
      limiter.check(emailKey);
      const user = loginEmail ? db.get('SELECT * FROM users WHERE email = ? AND active = 1', loginEmail) : null;
      const ok = await verifyPassword(password, user?.password_hash);
      if (!user || !ok) {
        limiter.fail(ipKey);
        limiter.fail(emailKey);
        throw new HttpError(401, 'That email and password don’t match an account.');
      }
      limiter.reset(emailKey);
      const token = newToken();
      const now = new Date();
      db.run('DELETE FROM sessions WHERE expires_at <= ?', now.toISOString());
      db.run(
        'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
        hashToken(token),
        user.id,
        new Date(now.getTime() + config.sessionDays * 864e5).toISOString(),
      );
      setSessionCookie(req, res, token, config.sessionDays * 86400);
      return { user: selfView(user) };
    },
    'none',
  );

  add(
    'POST',
    '/api/logout',
    ({ req, res }) => {
      const s = sessionFromReq(req);
      if (s) db.run('DELETE FROM sessions WHERE token_hash = ?', s.tokenHash);
      setSessionCookie(req, res, '', 0);
      return { ok: true };
    },
    'none',
  );

  add('GET', '/api/bootstrap', ({ user }) => ({
    user: selfView(user),
    appName: config.appName,
    users: listUsers(user),
    projects: listProjects(user),
    timer: getTimer(user.id),
  }));

  add('POST', '/api/me/password', async ({ user, body, session }) => {
    if (!(await verifyPassword(String(body.current || ''), user.password_hash))) {
      throw bad('Your current password is incorrect.');
    }
    const next = newPassword(body.next);
    db.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(next), user.id);
    db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', user.id, session.tokenHash);
    return { ok: true };
  });

  // ---------- team

  add('GET', '/api/users', ({ user }) => ({ users: listUsers(user) }));

  add(
    'POST',
    '/api/users',
    async ({ body }) => {
      const row = {
        name: text(body.name, 'Name', { max: 80, required: true }),
        title: text(body.title, 'Job title', { max: 80 }),
        email: email(body.email),
        role: oneOf(body.role ?? 'member', 'Role', ['admin', 'member']),
        capacity_hours: body.capacity_hours == null || body.capacity_hours === '' ? 40 : num(body.capacity_hours, 'Weekly capacity', 0, 168),
        color: body.color ? color(body.color) : nextColor('users'),
        tracked: body.tracked === undefined ? 1 : body.tracked ? 1 : 0,
        password_hash: body.password ? await hashPassword(newPassword(body.password)) : null,
      };
      if (row.password_hash && !row.email) throw bad('Add an email so they can sign in.');
      try {
        const r = db.run(
          `INSERT INTO users (name, title, email, role, capacity_hours, color, tracked, password_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          row.name,
          row.title,
          row.email,
          row.role,
          row.capacity_hours,
          row.color,
          row.tracked,
          row.password_hash,
        );
        return { user: getUserAdmin(r.lastInsertRowid) };
      } catch (err) {
        if (/UNIQUE/.test(err.message)) throw new HttpError(409, 'Another member already uses that email.');
        throw err;
      }
    },
    'admin',
  );

  add(
    'PATCH',
    '/api/users/:id',
    async ({ params, body, session }) => {
      const id = toId(params.id, 'Member');
      const cur = db.get('SELECT * FROM users WHERE id = ?', id);
      if (!cur) throw notFound('That member doesn’t exist anymore.');
      const next = { ...cur };
      if ('name' in body) next.name = text(body.name, 'Name', { max: 80, required: true });
      if ('title' in body) next.title = text(body.title, 'Job title', { max: 80 });
      if ('email' in body) next.email = email(body.email);
      if ('role' in body) next.role = oneOf(body.role, 'Role', ['admin', 'member']);
      if ('capacity_hours' in body) next.capacity_hours = num(body.capacity_hours, 'Weekly capacity', 0, 168);
      if ('color' in body) next.color = color(body.color);
      if ('tracked' in body) next.tracked = body.tracked ? 1 : 0;
      if ('active' in body) next.active = body.active ? 1 : 0;
      let loginChanged = false;
      if (body.password) {
        next.password_hash = await hashPassword(newPassword(body.password));
        loginChanged = true;
      } else if (body.remove_login) {
        next.password_hash = null;
        loginChanged = true;
      }
      if (next.password_hash && !next.email) throw bad('Add an email so they can sign in.');
      assertKeepsAnAdmin(id, { role: next.role, active: Boolean(next.active), has_login: Boolean(next.password_hash) });
      try {
        db.run(
          `UPDATE users SET name = ?, title = ?, email = ?, role = ?, capacity_hours = ?, color = ?,
             tracked = ?, active = ?, password_hash = ? WHERE id = ?`,
          next.name,
          next.title,
          next.email,
          next.role,
          next.capacity_hours,
          next.color,
          next.tracked,
          next.active,
          next.password_hash,
          id,
        );
      } catch (err) {
        if (/UNIQUE/.test(err.message)) throw new HttpError(409, 'Another member already uses that email.');
        throw err;
      }
      if (loginChanged || !next.active || next.role !== cur.role || next.email !== cur.email) {
        // Sign them out everywhere (but keep your own current session).
        db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', id, session.tokenHash);
      }
      return { user: getUserAdmin(id) };
    },
    'admin',
  );

  add(
    'DELETE',
    '/api/users/:id',
    ({ user, params }) => {
      const id = toId(params.id, 'Member');
      if (id === user.id) throw bad('You can’t delete your own account.');
      if (!exists('users', id)) throw notFound('That member doesn’t exist anymore.');
      const logged = db.get('SELECT COUNT(*) AS n FROM time_entries WHERE user_id = ?', id).n;
      if (logged) throw new HttpError(409, 'This member has logged time. Deactivate them instead to keep their history.');
      assertKeepsAnAdmin(id, { role: 'member', active: false, has_login: false });
      db.run('DELETE FROM users WHERE id = ?', id);
      return { ok: true };
    },
    'admin',
  );

  // ---------- projects

  add('GET', '/api/projects', ({ user, query }) => ({ projects: listProjects(user, query) }));

  add(
    'POST',
    '/api/projects',
    ({ user, body }) => {
      const name = text(body.name, 'Project name', { max: 80, required: true });
      const c = body.color ? color(body.color) : nextColor('projects');
      const r = db.run('INSERT INTO projects (name, color) VALUES (?, ?)', name, c);
      return { project: listProjects(user).find((p) => p.id === Number(r.lastInsertRowid)) };
    },
    'admin',
  );

  add(
    'PATCH',
    '/api/projects/:id',
    ({ user, params, body }) => {
      const id = toId(params.id, 'Project');
      const cur = db.get('SELECT * FROM projects WHERE id = ?', id);
      if (!cur) throw notFound('That project doesn’t exist anymore.');
      const name = 'name' in body ? text(body.name, 'Project name', { max: 80, required: true }) : cur.name;
      const c = 'color' in body ? color(body.color) : cur.color;
      const archived = 'archived' in body ? (body.archived ? 1 : 0) : cur.archived;
      db.run('UPDATE projects SET name = ?, color = ?, archived = ? WHERE id = ?', name, c, archived, id);
      return { project: listProjects(user).find((p) => p.id === id) };
    },
    'admin',
  );

  add(
    'DELETE',
    '/api/projects/:id',
    ({ params }) => {
      const id = toId(params.id, 'Project');
      if (!exists('projects', id)) throw notFound('That project doesn’t exist anymore.');
      db.run('DELETE FROM projects WHERE id = ?', id);
      return { ok: true };
    },
    'admin',
  );

  // ---------- tasks

  add('GET', '/api/tasks', ({ user, query }) => {
    const where = [];
    const params = [];
    if (query.assignee === 'none') where.push('t.assignee_id IS NULL');
    else if (query.assignee) {
      where.push('t.assignee_id = ?');
      params.push(query.assignee === 'me' ? user.id : toId(query.assignee, 'Assignee'));
    }
    if (query.project === 'none') where.push('t.project_id IS NULL');
    else if (query.project) {
      where.push('t.project_id = ?');
      params.push(toId(query.project, 'Project'));
    }
    if (query.status) {
      where.push('t.status = ?');
      params.push(oneOf(query.status, 'Status', STATUSES));
    }
    if (query.open === '1') where.push(`t.status != 'done'`);
    if (query.recent) {
      // Open tasks, plus tasks finished in the last N days (people often log time right after closing a task).
      where.push(`(t.status != 'done' OR t.completed_at >= datetime('now', ?))`);
      params.push(`-${int(query.recent, 'Days', 1, 365)} days`);
    }
    if (query.q) {
      const like = `%${String(query.q).slice(0, 100).replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      where.push(`(t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')`);
      params.push(like, like);
    }
    const tasks = db.all(
      `${TASK_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
         t.due_date IS NULL, t.due_date, t.id DESC`,
      ...params,
    );
    return { tasks };
  });

  add('GET', '/api/tasks/:id', ({ user, params }) => {
    const task = getTask(toId(params.id, 'Task'));
    if (!task) throw notFound('That task doesn’t exist anymore.');
    const own = user.role === 'admin' ? '' : 'AND e.user_id = ?';
    const entries = db.all(
      `${ENTRY_SELECT} WHERE e.task_id = ? ${own} ORDER BY e.date DESC, e.id DESC LIMIT 500`,
      task.id,
      ...(user.role === 'admin' ? [] : [user.id]),
    );
    return { task, entries };
  });

  add('POST', '/api/tasks', ({ user, body }) => {
    const title = text(body.title, 'Title', { max: 200, required: true });
    const description = text(body.description, 'Description', { max: 5000 });
    const status = oneOf(body.status ?? 'todo', 'Status', STATUSES);
    const priority = oneOf(body.priority ?? 'medium', 'Priority', PRIORITIES);
    const projectId = optId(body.project_id, 'Project');
    if (projectId) mustExist('projects', projectId, 'Project');
    const assigneeId = optId(body.assignee_id, 'Assignee');
    if (user.role !== 'admin' && assigneeId && assigneeId !== user.id) {
      throw forbidden('Only admins can assign tasks to someone else.');
    }
    if (assigneeId) mustExist('users', assigneeId, 'Assignee');
    const estimate = optInt(body.estimate_minutes, 'Estimate in minutes', 0, 100000);
    const due = optDate(body.due_date, 'Due date');
    const r = db.run(
      `INSERT INTO tasks (title, description, project_id, assignee_id, status, priority, estimate_minutes, due_date, created_by, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      title,
      description,
      projectId,
      assigneeId,
      status,
      priority,
      estimate,
      due,
      user.id,
      status === 'done' ? sqlNow() : null,
    );
    return { task: getTask(r.lastInsertRowid) };
  });

  add('PATCH', '/api/tasks/:id', ({ user, params, body }) => {
    const cur = db.get('SELECT * FROM tasks WHERE id = ?', toId(params.id, 'Task'));
    if (!cur) throw notFound('That task doesn’t exist anymore.');
    if (!canEditTask(user, cur)) throw forbidden('You can edit tasks assigned to you, tasks you created, and unassigned tasks.');
    const next = { ...cur };
    if ('title' in body) next.title = text(body.title, 'Title', { max: 200, required: true });
    if ('description' in body) next.description = text(body.description, 'Description', { max: 5000 });
    if ('status' in body) next.status = oneOf(body.status, 'Status', STATUSES);
    if ('priority' in body) next.priority = oneOf(body.priority, 'Priority', PRIORITIES);
    if ('project_id' in body) {
      next.project_id = optId(body.project_id, 'Project');
      if (next.project_id) mustExist('projects', next.project_id, 'Project');
    }
    if ('assignee_id' in body) {
      const a = optId(body.assignee_id, 'Assignee');
      if (user.role !== 'admin' && a !== null && a !== user.id && a !== cur.assignee_id) {
        throw forbidden('Only admins can assign tasks to someone else.');
      }
      if (a) mustExist('users', a, 'Assignee');
      next.assignee_id = a;
    }
    if ('estimate_minutes' in body) next.estimate_minutes = optInt(body.estimate_minutes, 'Estimate in minutes', 0, 100000);
    if ('due_date' in body) next.due_date = optDate(body.due_date, 'Due date');
    if (next.status === 'done' && cur.status !== 'done') next.completed_at = sqlNow();
    if (next.status !== 'done') next.completed_at = null;
    db.tx(() => {
      db.run(
        `UPDATE tasks SET title = ?, description = ?, project_id = ?, assignee_id = ?, status = ?, priority = ?,
           estimate_minutes = ?, due_date = ?, completed_at = ?, updated_at = datetime('now') WHERE id = ?`,
        next.title,
        next.description,
        next.project_id,
        next.assignee_id,
        next.status,
        next.priority,
        next.estimate_minutes,
        next.due_date,
        next.completed_at,
        cur.id,
      );
      // An entry's project follows its task, so reports stay consistent.
      if (next.project_id !== cur.project_id) {
        db.run('UPDATE time_entries SET project_id = ? WHERE task_id = ?', next.project_id, cur.id);
        db.run('UPDATE timers SET project_id = ? WHERE task_id = ?', next.project_id, cur.id);
      }
    });
    return { task: getTask(cur.id) };
  });

  add(
    'DELETE',
    '/api/tasks/:id',
    ({ params }) => {
      const id = toId(params.id, 'Task');
      if (!exists('tasks', id)) throw notFound('That task doesn’t exist anymore.');
      db.run('DELETE FROM tasks WHERE id = ?', id); // its time entries stay, still tied to the project
      return { ok: true };
    },
    'admin',
  );

  // ---------- time entries

  add('GET', '/api/entries', ({ user, query }) => {
    const f = entryFilters(user, query);
    const entries = db.all(
      `${ENTRY_SELECT} WHERE ${f.where} ORDER BY e.date DESC, e.created_at DESC, e.id DESC LIMIT 5000`,
      ...f.params,
    );
    return { entries };
  });

  add('GET', '/api/entries/export.csv', ({ user, query, res }) => {
    const f = entryFilters(user, query);
    const rows = db.all(
      `SELECT e.date, u.name AS member, u.email AS email, p.name AS project, t.title AS task, e.minutes, e.note
       FROM time_entries e
       JOIN users u ON u.id = e.user_id
       LEFT JOIN tasks t ON t.id = e.task_id
       LEFT JOIN projects p ON p.id = e.project_id
       WHERE ${f.where} ORDER BY e.date, u.name COLLATE NOCASE, e.id`,
      ...f.params,
    );
    const cell = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [['Date', 'Member', 'Email', 'Project', 'Task', 'Hours', 'Note'].join(',')];
    for (const r of rows) {
      lines.push([r.date, r.member, r.email, r.project, r.task, (r.minutes / 60).toFixed(2), r.note].map(cell).join(','));
    }
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="time-${f.from}-to-${f.to}.csv"`,
      'Cache-Control': 'no-store',
    });
    res.end(`\uFEFF${lines.join('\r\n')}\r\n`);
  });

  add('POST', '/api/entries', ({ user, body }) => {
    const e = entryInput(user, body, null);
    const r = db.run(
      `INSERT INTO time_entries (user_id, task_id, project_id, date, minutes, note, source)
       VALUES (?, ?, ?, ?, ?, ?, 'manual')`,
      e.user_id,
      e.task_id,
      e.project_id,
      e.date,
      e.minutes,
      e.note,
    );
    return { entry: getEntry(r.lastInsertRowid) };
  });

  add('PATCH', '/api/entries/:id', ({ user, params, body }) => {
    const cur = db.get('SELECT * FROM time_entries WHERE id = ?', toId(params.id, 'Entry'));
    if (!cur) throw notFound('That time entry doesn’t exist anymore.');
    if (user.role !== 'admin' && cur.user_id !== user.id) throw forbidden('You can only edit your own time.');
    const e = entryInput(user, body, cur);
    db.run(
      'UPDATE time_entries SET user_id = ?, task_id = ?, project_id = ?, date = ?, minutes = ?, note = ? WHERE id = ?',
      e.user_id,
      e.task_id,
      e.project_id,
      e.date,
      e.minutes,
      e.note,
      cur.id,
    );
    return { entry: getEntry(cur.id) };
  });

  add('DELETE', '/api/entries/:id', ({ user, params }) => {
    const cur = db.get('SELECT * FROM time_entries WHERE id = ?', toId(params.id, 'Entry'));
    if (!cur) throw notFound('That time entry doesn’t exist anymore.');
    if (user.role !== 'admin' && cur.user_id !== user.id) throw forbidden('You can only delete your own time.');
    db.run('DELETE FROM time_entries WHERE id = ?', cur.id);
    return { ok: true };
  });

  // ---------- timer

  add('GET', '/api/timer', ({ user }) => ({ timer: getTimer(user.id) }));

  add('POST', '/api/timer/start', ({ user, body }) => {
    const tz = tzOffset(body.tz);
    const taskId = optId(body.task_id, 'Task');
    let projectId = optId(body.project_id, 'Project');
    const note = text(body.note, 'Note', { max: 500 });
    let task = null;
    if (taskId) {
      task = db.get('SELECT * FROM tasks WHERE id = ?', taskId);
      if (!task) throw bad('Task not found.');
      projectId = task.project_id;
    } else if (projectId) {
      mustExist('projects', projectId, 'Project');
    }
    const stopped = stopTimer(user.id, tz);
    db.run(
      'INSERT INTO timers (user_id, task_id, project_id, note, started_at) VALUES (?, ?, ?, ?, ?)',
      user.id,
      taskId,
      projectId,
      note,
      new Date().toISOString(),
    );
    // Starting work on a task that hasn't begun moves it to In progress.
    let movedTask = false;
    if (task && task.status === 'todo' && canEditTask(user, task)) {
      db.run(`UPDATE tasks SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?`, task.id);
      movedTask = true;
    }
    return { timer: getTimer(user.id), stopped: stopped ?? null, movedTask };
  });

  add('POST', '/api/timer/stop', ({ user, body }) => {
    const entry = stopTimer(user.id, tzOffset(body.tz));
    if (entry === undefined) throw bad('No timer is running.');
    return { entry };
  });

  add('POST', '/api/timer/discard', ({ user }) => {
    db.run('DELETE FROM timers WHERE user_id = ?', user.id);
    return { ok: true };
  });

  // ---------- dashboard

  add('GET', '/api/dashboard', ({ user, query }) => {
    const { from, to } = range(query);
    const today = optDate(query.today, 'Today') || new Date().toISOString().slice(0, 10);
    const tz = tzOffset(query.tz);
    const tzMod = `${tz >= 0 ? '+' : ''}${tz} minutes`;
    const prevFrom = optDate(query.prev_from, 'Previous start date');
    const prevTo = optDate(query.prev_to, 'Previous end date');
    const isAdmin = user.role === 'admin';
    const workdays = countWorkdays(from, to);

    // Who was on the team in this period: active people who had joined by its end,
    // plus anyone (even since deactivated) who logged time in it.
    const people = isAdmin
      ? db.all(
          `SELECT id, name, title, color, capacity_hours, date(created_at, ?) AS joined FROM users u
           WHERE tracked = 1 AND (
             (active = 1 AND date(created_at, ?) <= ?)
             OR EXISTS (SELECT 1 FROM time_entries e WHERE e.user_id = u.id AND e.date >= ? AND e.date <= ?)
           )
           ORDER BY name COLLATE NOCASE`,
          tzMod,
          tzMod,
          to,
          from,
          to,
        )
      : [db.get('SELECT id, name, title, color, capacity_hours, date(created_at, ?) AS joined FROM users WHERE id = ?', tzMod, user.id)];
    const ids = people.map((p) => p.id);
    const inIds = ids.length ? `(${ids.map(() => '?').join(', ')})` : '(NULL)';

    const dayRows = db.all(
      `SELECT user_id, date, SUM(minutes) AS minutes FROM time_entries
       WHERE date >= ? AND date <= ? AND user_id IN ${inIds} GROUP BY user_id, date`,
      from,
      to,
      ...ids,
    );
    const lastRows = db.all(
      `SELECT user_id, MAX(date) AS last_date FROM time_entries
       WHERE user_id IN ${inIds} AND date <= ? GROUP BY user_id`,
      ...ids,
      today,
    );
    const taskRows = db.all(
      `SELECT assignee_id,
         SUM(CASE WHEN status != 'done' THEN 1 ELSE 0 END) AS open,
         SUM(CASE WHEN status != 'done' AND due_date IS NOT NULL AND due_date < ? THEN 1 ELSE 0 END) AS overdue,
         SUM(CASE WHEN status = 'done' AND completed_at IS NOT NULL AND date(completed_at, ?) BETWEEN ? AND ? THEN 1 ELSE 0 END) AS done
       FROM tasks WHERE assignee_id IN ${inIds} GROUP BY assignee_id`,
      today,
      tzMod,
      from,
      to,
      ...ids,
    );
    const timers = db.all(
      `SELECT tm.user_id, tm.started_at, tm.note, t.title AS task_title
       FROM timers tm LEFT JOIN tasks t ON t.id = tm.task_id WHERE tm.user_id IN ${inIds}`,
      ...ids,
    );

    const members = people.map((p) => {
      const days = {};
      let minutes = 0;
      for (const r of dayRows) {
        if (r.user_id !== p.id) continue;
        days[r.date] = r.minutes;
        minutes += r.minutes;
      }
      const t = taskRows.find((r) => r.assignee_id === p.id) || {};
      const timer = timers.find((r) => r.user_id === p.id);
      return {
        id: p.id,
        name: p.name,
        title: p.title,
        color: p.color,
        capacity_hours: p.capacity_hours,
        joined: p.joined,
        capacity_minutes: Math.round((p.capacity_hours * 60 * workdays) / 5),
        minutes,
        days,
        open: t.open || 0,
        overdue: t.overdue || 0,
        done: t.done || 0,
        last_date: lastRows.find((r) => r.user_id === p.id)?.last_date || null,
        timer: timer ? { task_title: timer.task_title, note: timer.note, started_at: timer.started_at } : null,
      };
    });

    // Task figures: the whole team for admins, your own tasks for members.
    const scope = isAdmin ? '' : 'AND t.assignee_id = ?';
    const scopeParams = isAdmin ? [] : [user.id];
    const statusRows = db.all(
      `SELECT t.status, COUNT(*) AS n FROM tasks t WHERE t.status != 'done' ${scope} GROUP BY t.status`,
      ...scopeParams,
    );
    const statusCount = (s) => statusRows.find((r) => r.status === s)?.n || 0;
    const doneInPeriod = db.get(
      `SELECT COUNT(*) AS n FROM tasks t
       WHERE t.status = 'done' AND t.completed_at IS NOT NULL AND date(t.completed_at, ?) BETWEEN ? AND ? ${scope}`,
      tzMod,
      from,
      to,
      ...scopeParams,
    ).n;
    const overdueCount = db.get(
      `SELECT COUNT(*) AS n FROM tasks t
       WHERE t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date < ? ${scope}`,
      today,
      ...scopeParams,
    ).n;
    const overdue = db.all(
      `${TASK_SELECT} WHERE t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date < ? ${scope}
       ORDER BY t.due_date, t.id LIMIT 12`,
      today,
      ...scopeParams,
    );
    const blocked = db.all(
      `${TASK_SELECT} WHERE t.status = 'blocked' ${scope} ORDER BY t.updated_at DESC LIMIT 12`,
      ...scopeParams,
    );
    const byProject = db.all(
      `SELECT e.project_id, p.name, p.color, SUM(e.minutes) AS minutes
       FROM time_entries e LEFT JOIN projects p ON p.id = e.project_id
       WHERE e.date >= ? AND e.date <= ? AND e.user_id IN ${inIds}
       GROUP BY e.project_id ORDER BY minutes DESC`,
      from,
      to,
      ...ids,
    );
    const recent = db.all(
      `${ENTRY_SELECT} WHERE e.user_id IN ${inIds} ORDER BY e.created_at DESC, e.id DESC LIMIT 10`,
      ...ids,
    );
    const prevMinutes =
      prevFrom && prevTo
        ? db.get(
            `SELECT COALESCE(SUM(minutes), 0) AS m FROM time_entries
             WHERE date >= ? AND date <= ? AND user_id IN ${inIds}`,
            prevFrom,
            prevTo,
            ...ids,
          ).m
        : null;

    return {
      range: { from, to, workdays },
      members,
      totals: {
        minutes: members.reduce((s, m) => s + m.minutes, 0),
        capacity_minutes: members.reduce((s, m) => s + m.capacity_minutes, 0),
        prev_minutes: prevMinutes,
        todo: statusCount('todo'),
        in_progress: statusCount('in_progress'),
        review: statusCount('review'),
        blocked: statusCount('blocked'),
        done_in_period: doneInPeriod,
        overdue: overdueCount,
        running: timers.length,
      },
      by_project: byProject,
      overdue,
      blocked,
      recent,
    };
  });

  // ================================================================ dispatch

  return {
    async handle(req, res, url) {
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      let route = null;
      let params = null;
      let pathKnown = false;
      for (const r of routes) {
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        pathKnown = true;
        if (r.method !== method) continue;
        route = r;
        params = {};
        r.keys.forEach((key, i) => {
          params[key] = decodeURIComponent(m[i + 1]);
        });
        break;
      }
      if (!route) throw new HttpError(pathKnown ? 405 : 404, pathKnown ? 'Method not allowed.' : 'Not found.');
      if (method !== 'GET') checkOrigin(req);
      const session = sessionFromReq(req);
      const user = session?.user || null;
      if (route.auth !== 'none' && !user) throw new HttpError(401, 'Sign in to continue.');
      if (route.auth === 'admin' && user.role !== 'admin') throw forbidden('Only admins can do that.');
      const body = method === 'POST' || method === 'PATCH' ? await readJson(req) : {};
      const query = Object.fromEntries(url.searchParams);
      const result = await route.handler({ req, res, user, session, params, query, body });
      if (result !== undefined && !res.writableEnded) sendJson(res, 200, result);
    },
  };
}
