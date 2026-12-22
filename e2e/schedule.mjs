#!/usr/bin/env node
/**
 * Schedule the full Bluestreak test run with Windows Task Scheduler (runs even when VS Code is closed,
 * as long as you're signed in to Windows). Each scheduled run saves its output to reports/logs/,
 * keeps a dated copy of the report in reports/history/, and opens the report only if a test failed.
 *
 *   node schedule.mjs daily 09:00              every day at 09:00
 *   node schedule.mjs weekdays 18:30           Monday–Friday at 18:30
 *   node schedule.mjs weekly MON,THU 08:00     chosen days (MON TUE WED THU FRI SAT SUN)
 *   node schedule.mjs hourly 3                 every 3 hours (1–23), starting now
 *   node schedule.mjs status                   show the schedule, next and last run
 *   node schedule.mjs run-now                  start the scheduled run right away
 *   node schedule.mjs remove                   delete the schedule
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TASK = 'Bluestreak E2E Tests';
const here = dirname(fileURLToPath(import.meta.url));
const [command, ...rest] = process.argv.slice(2);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

function usage(message) {
  if (message) console.log(`⚠️  ${message}\n`);
  console.log(`Usage:
  npm run schedule -- daily 09:00
  npm run schedule -- weekdays 18:30
  npm run schedule -- weekly MON,THU 08:00
  npm run schedule -- hourly 3
  npm run schedule -- status | run-now | remove`);
  process.exit(message ? 1 : 0);
}

if (process.platform !== 'win32') {
  console.log('This helper uses Windows Task Scheduler. On macOS/Linux add a cron entry instead, e.g.:');
  console.log(`  0 9 * * *  cd "${here}" && node run-tests.mjs --log --no-open`);
  process.exit(0);
}

const schtasks = (args, { quiet = false } = {}) => {
  try {
    return execFileSync('schtasks', args, { encoding: 'utf8', stdio: quiet ? 'pipe' : ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if (quiet) return null;
    console.error(String(error.stderr || error.message).trim());
    process.exit(1);
  }
};

function writeRunner() {
  // A tiny .cmd wrapper keeps the scheduled command short and uses the same Node as now.
  const cmdPath = join(here, 'scheduled-run.cmd');
  writeFileSync(cmdPath, [
    '@echo off',
    `cd /d "${here}"`,
    `"${process.execPath}" run-tests.mjs --log --open-on-fail`,
    ''
  ].join('\r\n'));
  return cmdPath;
}

function create(scheduleArgs, description) {
  const runner = writeRunner();
  schtasks(['/Create', '/F', '/TN', TASK, '/TR', `"${runner}"`, ...scheduleArgs]);
  console.log(`✅ Scheduled: ${description}`);
  console.log('   Reports: e2e/reports/Bluestreak-Test-Report.html (dated copies in e2e/reports/history/)');
  console.log('   Logs:    e2e/reports/logs/');
  console.log('   The app servers start automatically if they are not running.');
  console.log(`   Check it any time with: npm run schedule -- status`);
}

switch ((command || '').toLowerCase()) {
  case 'daily': {
    const time = rest[0] || '09:00';
    if (!TIME.test(time)) usage('Time must look like 09:00 (24-hour).');
    create(['/SC', 'DAILY', '/ST', time], `every day at ${time}`);
    break;
  }
  case 'weekdays': {
    const time = rest[0] || '09:00';
    if (!TIME.test(time)) usage('Time must look like 09:00 (24-hour).');
    create(['/SC', 'WEEKLY', '/D', 'MON,TUE,WED,THU,FRI', '/ST', time], `Monday–Friday at ${time}`);
    break;
  }
  case 'weekly': {
    const days = (rest[0] || '').toUpperCase();
    const time = rest[1] || '09:00';
    if (!days || days.split(',').some((d) => !DAYS.includes(d))) usage('Days must be a comma list like MON,THU.');
    if (!TIME.test(time)) usage('Time must look like 09:00 (24-hour).');
    create(['/SC', 'WEEKLY', '/D', days, '/ST', time], `every ${days} at ${time}`);
    break;
  }
  case 'hourly': {
    const every = Number(rest[0] || 1);
    if (!Number.isInteger(every) || every < 1 || every > 23) usage('Hours must be a whole number from 1 to 23.');
    const now = new Date(Date.now() + 60_000);
    const start = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    create(['/SC', 'HOURLY', '/MO', String(every), '/ST', start], `every ${every} hour${every === 1 ? '' : 's'} (first run ${start})`);
    break;
  }
  case 'status': {
    const out = schtasks(['/Query', '/TN', TASK, '/V', '/FO', 'LIST'], { quiet: true });
    if (!out) { console.log('No schedule yet. Create one with: npm run schedule -- daily 09:00'); break; }
    const wanted = ['TaskName', 'Status', 'Next Run Time', 'Last Run Time', 'Last Result', 'Schedule Type', 'Start Time', 'Days', 'Repeat: Every'];
    for (const line of out.split(/\r?\n/)) {
      if (wanted.some((w) => line.trim().startsWith(w + ':'))) console.log(line.trim());
    }
    console.log('(Last Result 0 = all tests passed; 1 = some tests failed.)');
    break;
  }
  case 'run-now':
    schtasks(['/Run', '/TN', TASK]);
    console.log('▶ Started. The output goes to e2e/reports/logs/ and the report updates when it finishes.');
    break;
  case 'remove':
    schtasks(['/Delete', '/F', '/TN', TASK]);
    console.log('🗑  Schedule removed.');
    break;
  case '':
  case 'help':
    usage();
    break;
  default:
    usage(`Unknown command "${command}".`);
}
