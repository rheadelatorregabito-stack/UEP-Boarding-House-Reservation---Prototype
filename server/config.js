const fs = require('fs');
const path = require('path');

/* Server settings from environment variables. Values can also be put in server/.env (copy
   server/.env.example); a variable already set in the shell wins over the file. Load this file first
   (index.js does), so db.js and the middleware see the values. */

const ENV_FILE = path.join(__dirname, '.env');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || line.trim().startsWith('#')) return;
    const [, key, raw] = match;
    const value = raw.replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[key] === undefined) process.env[key] = value;
  });
}

loadEnvFile(ENV_FILE);

module.exports = { ENV_FILE };
