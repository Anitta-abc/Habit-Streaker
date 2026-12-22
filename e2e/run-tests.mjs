#!/usr/bin/env node
/**
 * Runs every Bluestreak Playwright test, then opens the report.
 *
 *   node run-tests.mjs                 run all tests, open the report when done
 *   node run-tests.mjs --headed        watch the browser while tests run
 *   node run-tests.mjs --no-open       don't open the report (e.g. CI)
 *   node run-tests.mjs --open-on-fail  only open the report if something failed (used by the schedule)
 *   node run-tests.mjs --log           also save the console output to reports/logs/
 *   node run-tests.mjs --open-only     just open the last report
 *   node run-tests.mjs -g "rest day"   any other option is passed to Playwright (here: only matching tests)
 */
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const reportFile = join(here, 'reports', 'Bluestreak-Test-Report.html');
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const ours = new Set(['--no-open', '--open-on-fail', '--log', '--open-only']);
const passThrough = args.filter((a) => !ours.has(a));

function openFile(file) {
  if (!existsSync(file)) { console.log(`No report found yet at ${file}. Run the tests first.`); return; }
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', `"${file}"`]]
    : process.platform === 'darwin' ? ['open', [file]] : ['xdg-open', [file]];
  spawn(cmd[0], cmd[1], { shell: process.platform === 'win32', detached: true, stdio: 'ignore' }).unref();
  console.log(`🌐 Opened ${file}`);
}

if (has('--open-only')) { openFile(reportFile); process.exit(0); }

let log = null;
if (has('--log')) {
  const logDir = join(here, 'reports', 'logs');
  mkdirSync(logDir, { recursive: true });
  const t = new Date(); const p = (n) => String(n).padStart(2, '0');
  const logPath = join(logDir, `run-${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}_${p(t.getHours())}-${p(t.getMinutes())}-${p(t.getSeconds())}.log`);
  log = createWriteStream(logPath);
  console.log(`📝 Saving output to ${logPath}`);
}

console.log(`▶ Running Bluestreak tests${passThrough.length ? ` (${passThrough.join(' ')})` : ''}…\n`);
// On Windows the command goes through cmd.exe, so quote anything with spaces or cmd symbols (| & < > ^).
const quoteForCmd = (a) => (/[\s"|&<>^()]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a);
const pwArgs = process.platform === 'win32' ? passThrough.map(quoteForCmd) : passThrough;
const env = process.env;
const plain = (d) => String(d).replace(/\x1b\[[0-9;]*m/g, ''); // strip colours from the saved log
const child = process.platform === 'win32'
  ? spawn(['npx', 'playwright', 'test', ...pwArgs].join(' '), { cwd: here, shell: true, stdio: log ? ['inherit', 'pipe', 'pipe'] : 'inherit', env })
  : spawn('npx', ['playwright', 'test', ...pwArgs], { cwd: here, stdio: log ? ['inherit', 'pipe', 'pipe'] : 'inherit', env });
if (log) {
  child.stdout.on('data', (d) => { process.stdout.write(d); log.write(plain(d)); });
  child.stderr.on('data', (d) => { process.stderr.write(d); log.write(plain(d)); });
}

child.on('close', (code) => {
  log?.end();
  const failed = code !== 0;
  console.log(failed ? '\n❌ Some tests failed — the report lists each bug with its logs.' : '\n✅ All tests passed.');
  if (!has('--no-open') && (!has('--open-on-fail') || failed)) openFile(reportFile);
  process.exit(code ?? 1);
});
