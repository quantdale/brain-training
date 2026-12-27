import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const ENV_PATH = 'D:/Tools/artemis/.env';
const key = process.env.BT_NEW_KEY;

if (!key) {
  console.error('BT_NEW_KEY is not set; nothing written.');
  process.exit(2);
}
if (!existsSync(ENV_PATH)) {
  console.error(`no ${ENV_PATH}`);
  process.exit(1);
}

const src = readFileSync(ENV_PATH, 'utf8');
const lines = src.split(/\r?\n/);
let replaced = false;
const out = lines.map((line) => {
  if (/^\s*OPENAI_API_KEY\s*=/.test(line)) {
    replaced = true;
    return `OPENAI_API_KEY=${key}`;
  }
  return line;
});
if (!replaced) out.push(`OPENAI_API_KEY=${key}`);

writeFileSync(ENV_PATH, `${out.join('\n')}\n`);
// SAFETY: Never print or log the credential value; report only presence and length.
const now = readFileSync(ENV_PATH, 'utf8');
const m = /^\s*OPENAI_API_KEY\s*=\s*(.*)$/m.exec(now);
console.log(`OPENAI_API_KEY updated in ${ENV_PATH} (was present: ${replaced}, length now: ${m ? m[1].length : 0})`);
