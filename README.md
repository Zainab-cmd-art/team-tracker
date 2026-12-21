# Team Tracker

A self-hosted dashboard for a CTO to see each team member's work hours and tasks at a glance.
The team logs time (typed in, or with a start/stop timer) and moves tasks across a board;
you get a weekly **time card** per person, capacity use, hours by project, and a list of what needs attention.

No dependencies: one Node.js process with its built-in SQLite. Nothing to `npm install`.

## What it does

- **Dashboard.** The time card shows who worked how many hours each day, shaded by hours, with a red dot on days over 10 hours. It also has a capacity meter per person (red past 100%), team totals, hours by project and tasks by status. A **Needs attention** list shows overdue and blocked tasks, people over capacity, and people who haven't logged time since the previous workday. You can view a week or a month and step back through history.
- **Tasks.** A board with drag and drop (To do, In progress, Review, Blocked, Done), plus a list view, filters and search. Estimates show against logged time.
- **Time log.** Type durations as `1.5`, `1:30` or `45m`. Starting a timer on a task moves the task to In progress. You can edit entries, delete them with Undo, and export to CSV.
- **Team and projects.** Each person has a weekly capacity, a role, and an optional sign-in. Projects can be archived and keep their history.
- **Roles.** Admins see everyone's hours and manage the team. Members see and log only their own time, and can edit their own tasks.
- Dark mode, phone layout, and no third-party requests.

## Try it locally

Needs Node.js 22.13 or newer.

```sh
cp .env.example .env      # set ADMIN_EMAIL and ADMIN_PASSWORD, and TRUST_PROXY=false
npm start                 # then open http://localhost:3000
npm run seed:demo         # optional: a fictional demo team with 5 weeks of data
```

Only load the demo data into a tracker you're trying out, not the one your team will use.

## Deploy on your VPS (Docker, automatic HTTPS)

1. Create a DNS **A record** for a subdomain, such as `tracker.yourcompany.com`, pointing at your VPS.
2. On the server, get the code:
   ```sh
   git clone https://github.com/Zainab-cmd-art/team-tracker.git
   cd team-tracker
   ```
3. Then:
   ```sh
   cp .env.example .env
   nano .env                 # set DOMAIN, ADMIN_EMAIL, ADMIN_PASSWORD
   docker compose up -d --build
   ```
4. Open `https://tracker.yourcompany.com` and sign in with the admin email and password.
   Change the password from the account menu (top right); you can then remove `ADMIN_PASSWORD` from `.env`.

Caddy (in `docker-compose.yml`) gets and renews the HTTPS certificate on its own. Ports 80 and 443 must be open:
`sudo ufw allow 80,443/tcp`.

### Already running nginx (or Traefik)?

In `docker-compose.yml`, delete the `caddy` service and uncomment the `ports` line under `app`, so the app listens on
`127.0.0.1:3000`. Then use `deploy/nginx.conf` as your site config and run `certbot --nginx -d your.domain`.

### Without Docker

Install Node.js 22.13+, copy the folder to `/opt/team-tracker`, create `.env`, and use `deploy/team-tracker.service`
(instructions are at the top of that file). Put nginx or Caddy in front for HTTPS.

## Adding your team

Go to **Team**, then **Add member**. Enter a name, a job title and a weekly capacity (hours in a full week).

- To let someone log their own time, give them an email and a password and send the password to them privately. They sign in at the same address.
- Turn off **Show on the dashboard** for anyone whose hours you don't track, such as yourself. The first admin starts this way.
- When someone leaves, untick **Active**. Their past hours stay in the history.

## Day-to-day operations

| Task | Docker | Without Docker |
| --- | --- | --- |
| Back up the database | `docker compose exec app node scripts/backup.js` | `npm run backup` |
| Copy backups off the server | `docker compose cp app:/data/backups ./backups` | `data/backups/` |
| Update to a new version | `git pull && docker compose up -d --build` | `git pull && sudo systemctl restart team-tracker` |
| Reset a forgotten password | `docker compose exec app node scripts/reset-password.js you@company.com` | `npm run reset-password -- you@company.com` |
| See logs | `docker compose logs -f app` | `journalctl -u team-tracker -f` |

`reset-password` prints a new random password. Add `--admin` to also make that account an admin, which is how you
recover if no one can sign in as admin. Backups are safe to take while the app runs. A daily cron job example:

```cron
0 3 * * * cd /path/to/team-tracker && docker compose exec -T app node scripts/backup.js
```

The database migrates itself when a new version starts.

## Settings (`.env`)

| Variable | Default | What it does |
| --- | --- | --- |
| `DOMAIN` | | Your domain, used by Caddy for HTTPS |
| `APP_NAME` | `Team Tracker` | The name shown in the app |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | | The first admin account, created on start while the tracker has no admin |
| `TRUST_PROXY` | `false` | Set `true` behind Caddy or nginx, so the app sees real client addresses and HTTPS |
| `COOKIE_SECURE` | `auto` | `auto` marks the sign-in cookie Secure on HTTPS requests; `true` or `false` forces it |
| `SESSION_DAYS` | `30` | How long a sign-in lasts |
| `PORT`, `HOST` | `3000`, `0.0.0.0` | Where the server listens |
| `DATA_DIR` | `./data` (`/data` in Docker) | Where the SQLite database lives |

## How the numbers are worked out

- **Capacity** for a period is weekly capacity × weekdays in the period ÷ 5, so a 40h person has 40h in a week and about 184h in a 23-weekday month.
- **Capacity used** compares logged hours against that. In the current period, "vs this point last week" compares against the same number of days of the previous period.
- The dashboard counts the people who were on the team in that period: active people who had joined by its end, plus anyone who logged time in it.
- **Overdue** means not done and past the due date. **Quiet** means no time logged since the previous workday (shown for the current period only).
- An entry's project follows its task. Entries logged against a project without a task count as general work for that project.
- Weeks start on Monday. Dates follow the time zone of each person's browser.

## Security

- Passwords are hashed with scrypt, and sessions are random tokens in an `HttpOnly`, `SameSite=Lax` cookie. Only a hash of each token is stored.
- Sign-in is rate limited per IP address and per email.
- Requests that change data must be JSON from the same origin. A strict Content-Security-Policy and clickjacking protection are sent on every response.
- CSV exports neutralize spreadsheet formulas.
- Members can only read and change their own time entries; admin-only actions are enforced on the server.

## Project layout

```
server.js              HTTP server, static files, security headers
lib/api.js             every API route, validation and permissions
lib/db.js              SQLite schema and migrations
lib/auth.js            password hashing and session tokens
public/                the web app (plain HTML, CSS and JavaScript modules)
scripts/               demo data, password reset, backup
deploy/                Caddyfile, nginx example, systemd unit
```

## License

MIT. See [LICENSE](LICENSE).
