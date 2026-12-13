'use strict';

/*
 * Generates a bcrypt hash for ADMIN_PASSWORD_HASH.
 *
 * Usage:
 *   node scripts/hash-password.js "your-strong-password"
 *   echo "your-strong-password" | node scripts/hash-password.js --stdin
 *
 * Never commit the generated hash together with the password.
 */
const bcrypt = require('bcryptjs');
const readline = require('node:readline');

async function main() {
  let password = process.argv[2];
  if (process.argv.includes('--stdin')) {
    password = await readStdin();
  }
  if (!password || password.length < 10) {
    console.error('Provide a password of at least 10 characters.');
    console.error('Usage: node scripts/hash-password.js "your-strong-password"');
    process.exit(1);
  }
  const hash = await bcrypt.hash(password.trim(), 12);
  console.log('\nAdd this to your .env (never commit .env):\n');
  console.log('ADMIN_PASSWORD_HASH=' + hash);
  console.log('\nKeep JWT_SECRET random and at least 32 characters. Generate one with:');
  console.log('node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
}

function readStdin() {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
    let value = '';
    rl.on('line', (line) => { value += line; });
    rl.on('close', () => resolve(value.trim()));
  });
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
