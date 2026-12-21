// Sets a new password for a member, for when someone is locked out (including the only admin).
//   node scripts/reset-password.js <email> [new-password] [--admin]
// Without a password, a random one is generated and printed. --admin also makes them an admin.
import { loadConfig, dbPath } from '../lib/config.js';
import { openDb } from '../lib/db.js';
import { hashPassword, randomPassword } from '../lib/auth.js';

const args = process.argv.slice(2);
const makeAdmin = args.includes('--admin');
const [email, given] = args.filter((a) => a !== '--admin');
if (!email) {
  console.log('Usage: node scripts/reset-password.js <email> [new-password] [--admin]');
  process.exit(1);
}
if (given && given.length < 8) {
  console.error('Passwords need at least 8 characters.');
  process.exit(1);
}

const db = openDb(dbPath(loadConfig()));
const user = db.get('SELECT id, name FROM users WHERE email = ?', email.trim().toLowerCase());
if (!user) {
  console.error(`No member has the email ${email}. Add them on the Team page first.`);
  process.exit(1);
}
const password = given || randomPassword();
db.run(
  `UPDATE users SET password_hash = ?, active = 1${makeAdmin ? ", role = 'admin'" : ''} WHERE id = ?`,
  await hashPassword(password),
  user.id,
);
db.run('DELETE FROM sessions WHERE user_id = ?', user.id);
db.close();
console.log(`${user.name} can now sign in with ${email} and the password: ${password}`);
if (makeAdmin) console.log('They are now an admin.');
