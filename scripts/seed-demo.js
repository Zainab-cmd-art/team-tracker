// Fills an empty tracker with a fictional demo team: 6 people, 4 projects, 25 tasks and 5 weeks of time.
//   node scripts/seed-demo.js            (refuses if there are already tasks or time entries)
//   node scripts/seed-demo.js --force    (adds the demo data anyway)
// Set DEMO_MEMBER_PASSWORD to let the demo member maya@example.com sign in (to try the member view).
import { loadConfig, dbPath } from '../lib/config.js';
import { openDb } from '../lib/db.js';
import { hashPassword } from '../lib/auth.js';
import { PALETTE } from '../lib/api.js';

const db = openDb(dbPath(loadConfig()));
const existing = db.get('SELECT (SELECT COUNT(*) FROM tasks) + (SELECT COUNT(*) FROM time_entries) AS n').n;
if (existing && !process.argv.includes('--force')) {
  console.log('This tracker already has tasks or time entries. Run with --force to add the demo data anyway.');
  process.exit(1);
}

// Deterministic randomness, so the demo looks the same each time.
let seed = 20261221;
const rand = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const between = (a, b) => a + (b - a) * rand();
const pick = (list) => list[Math.floor(rand() * list.length)];
const q15 = (minutes) => Math.max(15, Math.round(minutes / 15) * 15);

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date();
const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
const dayAt = (offset) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
const rel = (offset) => ymd(dayAt(offset));
const sqlTime = (date) => date.toISOString().replace('T', ' ').slice(0, 19);
const atHour = (offset, hours) => {
  const d = dayAt(offset);
  d.setMinutes(Math.round(hours * 60));
  return d;
};

const MEMBERS = [
  { key: 'maya', name: 'Maya Chen', title: 'Backend engineer', capacity: 40, color: PALETTE[0], weekdays: [1, 2, 3, 4, 5], daily: [7, 8.75], main: 'pay', filler: ['Code review', 'On-call follow-up', 'API design discussion'] },
  { key: 'leo', name: 'Leo Martins', title: 'Frontend engineer', capacity: 40, color: PALETTE[1], weekdays: [1, 2, 3, 4, 5], daily: [6.5, 8.25], main: 'dash', filler: ['Code review', 'Design review with Jonas', 'Bug triage'] },
  { key: 'priya', name: 'Priya Nair', title: 'Mobile engineer', capacity: 40, color: PALETTE[2], weekdays: [1, 2, 3, 4, 5], daily: [7, 8.5], main: 'mobile', filler: ['Code review', 'Release prep', 'Device testing'] },
  { key: 'sam', name: 'Sam Okafor', title: 'DevOps engineer', capacity: 40, color: PALETTE[3], weekdays: [1, 2, 3, 4, 5], daily: [8, 10.5], main: 'infra', filler: ['On-call', 'Incident follow-up', 'Infra maintenance'] },
  { key: 'elena', name: 'Elena Rossi', title: 'QA engineer', capacity: 32, color: PALETTE[4], weekdays: [1, 2, 3, 4], daily: [7, 8.5], main: 'mobile', filler: ['Exploratory testing', 'Bug triage', 'Test automation upkeep'], quietDays: 2 },
  { key: 'jonas', name: 'Jonas Berg', title: 'Product designer', capacity: 24, color: PALETTE[6], weekdays: [1, 3, 5], daily: [7, 8.5], main: 'dash', filler: ['Design critique', 'User research notes', 'Prototype review'] },
];

const PROJECTS = [
  { key: 'pay', name: 'Payments API', color: PALETTE[0] },
  { key: 'mobile', name: 'Mobile app 3.0', color: PALETTE[1] },
  { key: 'infra', name: 'Platform & infra', color: PALETTE[2] },
  { key: 'dash', name: 'Customer dashboard', color: PALETTE[6] },
];

// [title, project, assignee, status, priority, estimate hours, due (days from today), started, finished, description]
const TASKS = [
  ['Retry failed webhook deliveries with backoff', 'pay', 'maya', 'in_progress', 'high', 12, 2, -8],
  ['Idempotency keys for the refunds endpoint', 'pay', 'maya', 'review', 'medium', 8, -1, -12],
  ['Nightly payout reconciliation job', 'pay', 'maya', 'done', 'medium', 10, -6, -26, -4],
  ['Rate-limit the public payments API', 'pay', 'sam', 'todo', 'high', 6, 6],
  ['Document v2 error codes', 'pay', 'leo', 'todo', 'low', 4, 12],
  ['Payout webhooks load test', 'pay', 'elena', 'review', 'medium', 6, 2, -6],
  ['Offline mode for order history', 'mobile', 'priya', 'in_progress', 'high', 16, 5, -9],
  ['Push notification deep links', 'mobile', 'priya', 'blocked', 'medium', 6, -2, -10, null, 'Waiting on universal links from the CDN setup.'],
  ['Redesign checkout screens', 'mobile', 'jonas', 'review', 'high', 12, 1, -14],
  ['Crash when rotating the camera view on Android 14', 'mobile', 'priya', 'done', 'urgent', 5, -1, -4, -1],
  ['App Store screenshots for 3.0', 'mobile', 'jonas', 'todo', 'low', 3, 14],
  ['Regression test plan for 3.0', 'mobile', 'elena', 'in_progress', 'medium', 10, 4, -12],
  ['API client retries on 429', 'mobile', 'priya', 'todo', 'medium', 4, 5],
  ['Upgrade Postgres 15 to 17', 'infra', 'sam', 'in_progress', 'urgent', 14, -3, -15],
  ['Move CI runners to ARM instances', 'infra', 'sam', 'done', 'medium', 12, -5, -30, -5],
  ['Set up universal links on the CDN', 'infra', 'sam', 'todo', 'high', 3, 1],
  ['Alerting for queue backlog', 'infra', 'sam', 'review', 'medium', 5, 3, -6],
  ['Rotate production secrets', 'infra', null, 'todo', 'high', 4, 9],
  ['Usage charts on the account page', 'dash', 'leo', 'in_progress', 'medium', 14, 7, -10],
  ['Fix time zone bug in invoice dates', 'dash', 'leo', 'done', 'high', 6, -3, -9, -2],
  ['Accessibility fixes from the audit', 'dash', 'leo', 'todo', 'medium', 8, 10],
  ['Onboarding checklist UI', 'dash', 'jonas', 'in_progress', 'medium', 10, 3, -11],
  ['Test plan for invoice export', 'dash', 'elena', 'todo', 'low', 3, 8],
  ['Login flow end-to-end tests', 'dash', 'elena', 'done', 'medium', 8, -8, -20, -7],
  ['Design tokens for the dashboard', 'dash', 'jonas', 'done', 'medium', 8, -10, -28, -9],
];

const demoPassword = process.env.DEMO_MEMBER_PASSWORD || '';
const mayaHash = demoPassword.length >= 8 ? await hashPassword(demoPassword) : null;

const counts = db.tx(() => {
  const projectId = {};
  for (const p of PROJECTS) {
    projectId[p.key] = Number(db.run('INSERT INTO projects (name, color) VALUES (?, ?)', p.name, p.color).lastInsertRowid);
  }

  const memberId = {};
  for (const m of MEMBERS) {
    const email = `${m.key}@example.com`;
    const found = db.get('SELECT id FROM users WHERE email = ?', email);
    if (found) {
      memberId[m.key] = found.id;
      continue;
    }
    memberId[m.key] = Number(
      db.run(
        `INSERT INTO users (name, email, title, capacity_hours, color, role, tracked, password_hash, created_at)
         VALUES (?, ?, ?, ?, ?, 'member', 1, ?, ?)`,
        m.name,
        email,
        m.title,
        m.capacity,
        m.color,
        m.key === 'maya' ? mayaHash : null,
        sqlTime(atHour(-40, 9)),
      ).lastInsertRowid,
    );
  }

  const tasks = TASKS.map(([title, project, assignee, status, priority, estimate, due, start, done, description]) => {
    const factor =
      status === 'done' ? between(0.85, 1.25)
      : status === 'review' ? between(0.75, 1)
      : status === 'blocked' ? between(0.3, 0.5)
      : priority === 'urgent' ? between(0.95, 1.3)
      : between(0.35, 0.75);
    const created = start ?? -between(2, 20);
    const id = Number(
      db.run(
        `INSERT INTO tasks (title, description, project_id, assignee_id, status, priority, estimate_minutes, due_date,
           created_at, updated_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        title,
        description || '',
        projectId[project],
        assignee ? memberId[assignee] : null,
        status,
        priority,
        estimate * 60,
        rel(due),
        sqlTime(atHour(Math.floor(created) - 1, 10)),
        sqlTime(atHour(done ?? Math.min(-1, Math.floor(created) + 2), 15)),
        done != null ? sqlTime(atHour(done, 16)) : null,
      ).lastInsertRowid,
    );
    return { id, title, project, assignee, start, done, budget: q15(estimate * 60 * factor) };
  });

  // How long each person works each day, over the last five weeks.
  const target = new Map();
  for (const m of MEMBERS) {
    const days = [];
    for (let o = -34; o <= 0; o++) if (m.weekdays.includes(dayAt(o).getDay())) days.push(o);
    const quiet = new Set(m.quietDays ? days.slice(-m.quietDays) : []);
    for (const o of days) {
      if (quiet.has(o)) continue;
      if (o < 0 && rand() < 0.03) continue; // a day off
      const hours = o === 0 ? between(2, 4.5) : between(m.daily[0], m.daily[1]);
      target.set(`${m.key}|${o}`, q15(hours * 60));
    }
  }
  const used = new Map();
  let entryCount = 0;
  const addEntry = (memberKey, offset, minutes, taskId, projectKey, note) => {
    const key = `${memberKey}|${offset}`;
    used.set(key, (used.get(key) || 0) + minutes);
    const created = offset === 0 ? new Date(now.getTime() - between(5, 150) * 60_000) : atHour(offset, between(16.5, 18.5));
    db.run(
      `INSERT INTO time_entries (user_id, task_id, project_id, date, minutes, note, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      memberId[memberKey],
      taskId,
      projectKey ? projectId[projectKey] : null,
      rel(offset),
      minutes,
      note,
      rand() < 0.3 ? 'timer' : 'manual',
      sqlTime(created),
    );
    entryCount++;
  };

  // Monday planning for everyone who works Mondays.
  for (const m of MEMBERS) {
    for (let o = -34; o <= 0; o++) {
      if (dayAt(o).getDay() === 1 && target.has(`${m.key}|${o}`)) addEntry(m.key, o, 60, null, null, 'Sprint planning');
    }
  }

  // Task work, spread over the days each task was open.
  for (const t of tasks) {
    if (!t.assignee || t.start == null) continue;
    const end = t.done ?? 0;
    let remaining = t.budget;
    const days = [...target.keys()]
      .filter((k) => k.startsWith(`${t.assignee}|`))
      .map((k) => Number(k.split('|')[1]))
      .filter((o) => o >= t.start && o <= end)
      .sort((a, b) => a - b);
    for (const o of days) {
      if (remaining < 15) break;
      const key = `${t.assignee}|${o}`;
      const free = target.get(key) - (used.get(key) || 0);
      if (free < 30) continue;
      const chunk = q15(Math.min(remaining, free, pick([60, 90, 120, 150, 180, 240])));
      addEntry(t.assignee, o, chunk, t.id, t.project, pick(['', '', 'Implementation', 'Tests', 'Fixing review comments', 'Investigation']));
      remaining -= chunk;
    }
  }

  // The rest of each day: reviews, support, meetings.
  for (const m of MEMBERS) {
    for (const [key, minutes] of target) {
      if (!key.startsWith(`${m.key}|`)) continue;
      const o = Number(key.split('|')[1]);
      let free = minutes - (used.get(key) || 0);
      while (free >= 30) {
        const chunk = q15(Math.min(free, pick([45, 60, 90, 120])));
        addEntry(m.key, o, chunk, null, m.main, pick(m.filler));
        free -= chunk;
      }
    }
  }

  // Maya is working right now.
  const webhook = tasks.find((t) => t.title.startsWith('Retry failed webhook'));
  db.run('DELETE FROM timers WHERE user_id = ?', memberId.maya);
  db.run(
    'INSERT INTO timers (user_id, task_id, project_id, note, started_at) VALUES (?, ?, ?, ?, ?)',
    memberId.maya,
    webhook.id,
    projectId.pay,
    '',
    new Date(now.getTime() - 42 * 60_000).toISOString(),
  );

  return { members: MEMBERS.length, projects: PROJECTS.length, tasks: tasks.length, entries: entryCount };
});

db.close();
console.log(`Added ${counts.members} demo members, ${counts.projects} projects, ${counts.tasks} tasks and ${counts.entries} time entries.`);
if (mayaHash) console.log('The demo member maya@example.com can sign in with DEMO_MEMBER_PASSWORD.');
