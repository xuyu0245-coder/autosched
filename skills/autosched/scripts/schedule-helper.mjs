#!/usr/bin/env node
// Schedule state ledger manager & independent 5-field CRON_TZ verifier for autosched.
// Zero external dependencies; works on Windows/macOS/Linux with Node.js >= 18.

import fs from 'node:fs';
import path from 'node:path';

function getPartsInTz(date, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
  const map = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  const dowMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
    dow: dowMap[map.weekday],
    formatted: `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second} (${timeZone})`,
  };
}

function floorToMinuteUtc(date) {
  const d = new Date(date.getTime());
  d.setUTCSeconds(0, 0);
  return d;
}

function ceilToMinuteUtc(date) {
  const d = new Date(date.getTime());
  if (d.getUTCSeconds() > 0 || d.getUTCMilliseconds() > 0) {
    d.setUTCMinutes(d.getUTCMinutes() + 1);
  }
  d.setUTCSeconds(0, 0);
  return d;
}

function formatCronForInstant(date, timeZone) {
  const p = getPartsInTz(date, timeZone);
  return `CRON_TZ=${timeZone} ${p.minute} ${p.hour} ${p.day} ${p.month} *`;
}

function parseField(field, min, max) {
  const set = new Set();
  for (const part of field.split(',')) {
    const [rangeStr, stepStr] = part.split('/');
    const step = stepStr ? Number(stepStr) : 1;
    if (!Number.isInteger(step) || step <= 0) throw new Error(`Invalid cron step: ${part}`);
    let start = min;
    let end = max;
    if (rangeStr !== '*') {
      if (rangeStr.includes('-')) {
        const [a, b] = rangeStr.split('-').map(Number);
        start = a;
        end = b;
      } else {
        start = Number(rangeStr);
        end = start;
      }
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) {
      throw new Error(`Invalid cron field value: ${part}`);
    }
    for (let v = start; v <= end; v += step) {
      set.add(v === 7 && max === 7 ? 0 : v);
    }
  }
  return set;
}

function parseCronExpr(expr) {
  let raw = String(expr || '').trim();
  let timeZone = 'UTC';
  const tzMatch = raw.match(/^(?:CRON_TZ|TZ)=([^\s]+)\s+(.+)$/);
  if (tzMatch) {
    timeZone = tzMatch[1];
    raw = tzMatch[2].trim();
  }
  const fields = raw.split(/\s+/);
  if (fields.length !== 5) {
    throw new Error(`Expected 5 cron fields, got ${fields.length}: "${raw}"`);
  }
  // Reject unbounded recurring loops prohibited by autosched
  if (fields[2] === '*' && fields[3] === '*' && fields[4] === '*') {
    throw new Error(`Rejected unbounded recurring cron expression: "${expr}". Pin month and day-of-month for discrete runs.`);
  }
  new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
  return {
    timeZone,
    minute: parseField(fields[0], 0, 59),
    hour: parseField(fields[1], 0, 23),
    day: parseField(fields[2], 1, 31),
    month: parseField(fields[3], 1, 12),
    dow: parseField(fields[4], 0, 7),
    dayWildcard: fields[2] === '*',
    dowWildcard: fields[4] === '*',
  };
}

function expandNextRuns(cronExpr, fromDate = new Date(), count = 2, maxDays = 370) {
  const spec = parseCronExpr(cronExpr);
  const hits = [];
  const start = ceilToMinuteUtc(new Date(fromDate.getTime() + 1000));
  const limitMs = start.getTime() + maxDays * 24 * 60 * 60 * 1000;

  let cur = start.getTime();
  while (cur <= limitMs && hits.length < count) {
    const d = new Date(cur);
    const p = getPartsInTz(d, spec.timeZone);
    if (!spec.month.has(p.month)) {
      cur += 60 * 60 * 1000;
      continue;
    }
    const dayMatch = spec.day.has(p.day);
    const dowMatch = spec.dow.has(p.dow);
    const dateOk = (spec.dayWildcard && spec.dowWildcard)
      ? true
      : spec.dayWildcard ? dowMatch
      : spec.dowWildcard ? dayMatch
      : (dayMatch || dowMatch);
    if (!dateOk) {
      cur += 60 * 60 * 1000;
      continue;
    }
    if (!spec.hour.has(p.hour)) {
      cur += (60 - p.minute) * 60 * 1000;
      continue;
    }
    if (spec.minute.has(p.minute)) {
      hits.push({
        utc: d.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        local: p.formatted,
        timeZone: spec.timeZone,
      });
    }
    cur += 60 * 1000;
  }
  return hits;
}

function parseFlags(argv) {
  const out = { _: [], addUtc: [], addMinutes: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--state') out.state = argv[++i];
    else if (a === '--tz') out.tz = argv[++i];
    else if (a === '--now-utc') out.nowUtc = argv[++i];
    else if (a === '--add-utc') out.addUtc.push(argv[++i]);
    else if (a === '--add-minutes') out.addMinutes.push(Number(argv[++i]));
    else if (a === '--kind') out.kind = argv[++i];
    else if (a === '--note') out.note = argv[++i];
    else if (a === '--mode') out.mode = argv[++i];
    else if (a === '--expected-utc') out.expectedUtc = argv[++i];
    else if (a === '--dry-run') out.dryRun = true;
    else out._.push(a);
  }
  return out;
}

function cmdPlan(flags) {
  const now = flags.nowUtc ? new Date(flags.nowUtc) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error(`Invalid --now-utc: ${flags.nowUtc}`);

  const tz = flags.tz || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(now);

  let state = {
    conversationId: process.env.ANTIGRAVITY_CONVERSATION_ID || '',
    mode: flags.mode || 'auto',
    timezone: tz,
    status: 'active',
    pendingPoints: [],
    completedPoints: [],
  };
  if (flags.state && fs.existsSync(flags.state)) {
    state = JSON.parse(fs.readFileSync(flags.state, 'utf8').replace(/^\uFEFF/, ''));
    if (flags.mode) state.mode = flags.mode;
    if (flags.tz) state.timezone = tz;
  }

  const prevPending = Array.isArray(state.pendingPoints) ? state.pendingPoints : [];
  const keptFuture = [];
  const prunedElapsed = [];

  for (const pt of prevPending) {
    const t = new Date(pt.utc);
    if (Number.isNaN(t.getTime())) continue;
    if (t.getTime() <= now.getTime()) {
      prunedElapsed.push(pt);
    } else {
      keptFuture.push(pt);
    }
  }

  const additions = [];
  const kind = flags.kind || 'immediate';
  const note = flags.note || '';

  for (const mins of flags.addMinutes) {
    if (!Number.isFinite(mins) || mins < 1) throw new Error(`--add-minutes must be >= 1, got ${mins}`);
    const target = floorToMinuteUtc(new Date(now.getTime() + mins * 60 * 1000));
    if (target.getTime() <= now.getTime()) target.setUTCMinutes(target.getUTCMinutes() + 1);
    additions.push({ utc: target.toISOString().replace(/\.\d{3}Z$/, 'Z'), kind, note });
  }
  for (const rawUtc of flags.addUtc) {
    const t = floorToMinuteUtc(new Date(rawUtc));
    if (Number.isNaN(t.getTime())) throw new Error(`Invalid --add-utc: ${rawUtc}`);
    if (t.getTime() <= now.getTime()) throw new Error(`Target time is not in the future: ${rawUtc}`);
    additions.push({ utc: t.toISOString().replace(/\.\d{3}Z$/, 'Z'), kind, note });
  }

  const byMinute = new Map();
  for (const pt of [...keptFuture, ...additions]) {
    const key = floorToMinuteUtc(new Date(pt.utc)).toISOString().replace(/\.\d{3}Z$/, 'Z');
    if (!byMinute.has(key)) {
      byMinute.set(key, { utc: key, kind: pt.kind || 'scheduled', note: pt.note || '' });
    }
  }

  const mergedFuture = [...byMinute.values()].sort((a, b) => a.utc.localeCompare(b.utc));
  const nextPoint = mergedFuture[0] || null;
  let nextCron = null;
  let verifiedNext = null;

  if (nextPoint) {
    nextCron = formatCronForInstant(new Date(nextPoint.utc), state.timezone);
    const expanded = expandNextRuns(nextCron, now, 1);
    verifiedNext = expanded[0] || null;
    if (!verifiedNext || verifiedNext.utc !== nextPoint.utc) {
      throw new Error(`Cron verification mismatch: expected ${nextPoint.utc}, expanded ${verifiedNext ? verifiedNext.utc : 'none'}`);
    }
  }

  state.pendingPoints = mergedFuture;
  state.completedPoints = [...(state.completedPoints || []), ...prunedElapsed].slice(-50);
  state.updatedAtUtc = now.toISOString().replace(/\.\d{3}Z$/, 'Z');

  if (flags.state && !flags.dryRun) {
    fs.mkdirSync(path.dirname(flags.state), { recursive: true });
    fs.writeFileSync(flags.state, JSON.stringify(state, null, 2) + '\n', 'utf8');
  }

  const report = {
    nowUtc: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    nowLocal: getPartsInTz(now, state.timezone).formatted,
    timezone: state.timezone,
    dryRun: Boolean(flags.dryRun),
    prunedElapsedCount: prunedElapsed.length,
    prunedElapsed,
    addedPoints: additions,
    futurePoints: mergedFuture.map((pt) => ({
      ...pt,
      local: getPartsInTz(new Date(pt.utc), state.timezone).formatted,
    })),
    activeCron: nextCron,
    verifiedNextRun: verifiedNext,
  };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}

function cmdVerifyCron(flags) {
  const expr = flags._[0];
  if (!expr) throw new Error('Missing cron expression argument.');
  const now = flags.nowUtc ? new Date(flags.nowUtc) : new Date();
  const hits = expandNextRuns(expr, now, 2);
  let matchesExpected = null;
  if (flags.expectedUtc) {
    const exp = floorToMinuteUtc(new Date(flags.expectedUtc)).toISOString().replace(/\.\d{3}Z$/, 'Z');
    matchesExpected = Boolean(hits[0] && hits[0].utc === exp);
  }
  const out = {
    expression: expr,
    fromUtc: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    nextRuns: hits,
    matchesExpected,
  };
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
  if (matchesExpected === false) process.exit(2);
}

const [, , cmd, ...rest] = process.argv;
try {
  const flags = parseFlags(rest);
  if (cmd === 'plan') cmdPlan(flags);
  else if (cmd === 'verify-cron') cmdVerifyCron(flags);
  else {
    process.stderr.write(
      'Usage:\n' +
      '  node schedule-helper.mjs plan [--state <file>] [--tz <IANA>] [--add-minutes <N>] [--add-utc <ISO>] [--kind <immediate|insurance|user>] [--note <text>] [--dry-run]\n' +
      '  node schedule-helper.mjs verify-cron "<CRON_TZ=IANA m h dom mon *>" [--expected-utc <ISO>] [--now-utc <ISO>]\n'
    );
    process.exit(cmd ? 1 : 0);
  }
} catch (err) {
  process.stderr.write(`Error: ${err.message}\n`);
  process.exit(1);
}
