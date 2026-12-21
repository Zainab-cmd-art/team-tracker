// Writes a consistent copy of the database to <DATA_DIR>/backups/, safe to run while the app is up.
//   node scripts/backup.js
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, dbPath } from '../lib/config.js';
import { openDb } from '../lib/db.js';

const config = loadConfig();
const dir = path.join(config.dataDir, 'backups');
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const file = path.join(dir, `tracker-${stamp}.db`);

const db = openDb(dbPath(config));
db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
db.close();
console.log(`Backup written to ${file}`);
