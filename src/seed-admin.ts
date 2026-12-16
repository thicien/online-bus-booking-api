import bcrypt from 'bcryptjs';
import { config } from './config';
import { pool } from './db';

async function main() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD before running npm run seed:admin');
  if (password.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters');
  const hash = await bcrypt.hash(password, 12);
  await pool.execute(
    `INSERT INTO users (full_name,email,password_hash,role) VALUES (?,?,?,'ADMIN')
     ON DUPLICATE KEY UPDATE full_name=VALUES(full_name), password_hash=VALUES(password_hash), role='ADMIN', is_active=TRUE`,
    ['Platform Administrator', email.toLowerCase(), hash]);
  console.log(`Admin account ready: ${email.toLowerCase()}`);
  await pool.end();
}
main().catch(async (error) => { console.error(error); await pool.end(); process.exitCode = 1; });
