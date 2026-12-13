/* Set an admin's password, or add another admin:
     npm run admin:password -- <email> <new password> ["Full Name"]
   An existing admin gets the new password (and is logged out everywhere); an unknown email becomes a new
   admin. Uses the same database settings as the server (server/.env). */
require('../config');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const { config } = require('../db');

async function main() {
  const [email = '', password = '', name = 'Boardease Admin'] = process.argv.slice(2);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    console.error('Usage: npm run admin:password -- <email> <new password (8+ characters, a letter and a number)> ["Full Name"]');
    process.exit(1);
  }
  const conn = await mysql.createConnection(config);
  try {
    const hash = await bcrypt.hash(password, 10);
    const [rows] = await conn.query('SELECT id FROM admins WHERE email = ?', [email.toLowerCase()]);
    if (rows[0]) {
      await conn.query('UPDATE admins SET password_hash = ? WHERE id = ?', [hash, rows[0].id]);
      await conn.query('DELETE FROM admin_sessions WHERE admin_id = ?', [rows[0].id]);
      console.log(`Password changed for ${email}. Its admin sessions were logged out.`);
    } else {
      await conn.query('INSERT INTO admins (full_name, email, password_hash) VALUES (?, ?, ?)', [name, email.toLowerCase(), hash]);
      console.log(`Added the admin ${email}.`);
    }
  } finally {
    await conn.end();
  }
}

main().catch((error) => {
  console.error(`Could not update the admin (${error.code || ''} ${error.message}). Is MySQL running and has the server started once?`);
  process.exit(1);
});
