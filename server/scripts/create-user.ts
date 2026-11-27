// Creates a user, or resets the password of an existing one.
// Usage: npm run user:create -- "Full Name" email password [owner|member]
import { get, insert, run } from '../db.ts';
import { hashPassword } from '../lib/auth.ts';
import { newId, nowISO } from '../lib/util.ts';
import { passwordRule } from '../../shared/schemas.ts';

const [name, email, password, role = 'member'] = process.argv.slice(2);
if (!name || !email || !password) {
  console.error('Usage: npm run user:create -- "Full Name" email password [owner|member]');
  process.exit(1);
}
const check = passwordRule.safeParse(password);
if (!check.success) {
  console.error(`Password rejected: ${check.error.issues[0].message}`);
  process.exit(1);
}
if (role !== 'owner' && role !== 'member') {
  console.error('Role must be "owner" or "member"');
  process.exit(1);
}
const hash = await hashPassword(password);
const existing = get<{ id: string }>('SELECT id FROM users WHERE email = ?', email.toLowerCase());
if (existing) {
  run('UPDATE users SET password_hash = ?, name = ?, role = ?, active = 1 WHERE id = ?', hash, name, role, existing.id);
  run('DELETE FROM sessions WHERE user_id = ?', existing.id);
  console.log(`Updated ${email}`);
} else {
  insert('users', { id: newId(), email: email.toLowerCase(), name, password_hash: hash, role, created_at: nowISO() });
  console.log(`Created ${email} (${role})`);
}
process.exit(0);
