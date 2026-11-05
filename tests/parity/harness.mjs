#!/usr/bin/env node
// Regenerate the committed fixture with:
//   TZ=Europe/Paris node tests/parity/harness.mjs --write

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.TZ !== 'Europe/Paris') {
  throw new Error('run with TZ=Europe/Paris');
}

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopPath = '/home/sunny/Projects/yueyun/app_compiled.js';
const source = fs.readFileSync(desktopPath, 'utf8');
const markers = [
  '  const calculateStats = () => {',
  '  const predictNextPeriod = () => {',
  '  const predictYearlyPeriods = () => {',
  '  const calculateCurrentPhase = () => {'
];

function extract(marker) {
  const first = source.indexOf(marker);
  if (first < 0 || source.indexOf(marker, first + 1) >= 0) {
    throw new Error(`marker must occur exactly once: ${marker}`);
  }
  const open = source.indexOf('{', first);
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '/' && next === '/') {
      lineComment = true;
      index += 1;
    } else if (char === '/' && next === '*') {
      blockComment = true;
      index += 1;
    } else if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(first, index + 2).trim();
    }
  }
  throw new Error(`unclosed function at marker: ${marker}`);
}

const extracted = markers.map(extract).join('\n');

function localDate(text) {
  const [year, month, day] = text.split('-').map(Number);
  return new globalThis.Date(year, month - 1, day, 12, 0, 0, 0);
}

function dateText(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function evaluate(cycles, today) {
  const fixed = localDate(today);
  const run = new Function('inputCycles', 'fixedMillis', `
    const RealDate = globalThis.Date;
    class Date extends RealDate {
      constructor(...args) { super(...(args.length === 0 ? [fixedMillis] : args)); }
      static now() { return fixedMillis; }
      static parse(value) { return RealDate.parse(value); }
      static UTC(...args) { return RealDate.UTC(...args); }
    }
    const cycles = inputCycles;
    const CYCLE_PHASES = {menstruation: {}, follicular: {}, ovulation: {}, luteal: {}};
    ${extracted}
    const phase = calculateCurrentPhase();
    if (phase) delete phase.phaseData;
    return {stats: calculateStats(), prediction: predictNextPeriod(),
      predictions: predictYearlyPeriods(), phase};
  `);
  return normalize(run(cycles, fixed.getTime()));
}

function normalize(value) {
  if (value instanceof globalThis.Date) return dateText(value);
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`), normalize(item)
    ]));
  }
  return value;
}

let seed = 0x5eed1234;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 0x100000000;
}
function integer(min, max) { return min + Math.floor(random() * (max - min + 1)); }
function addDays(text, days) {
  const date = localDate(text);
  date.setDate(date.getDate() + days);
  return dateText(date);
}

function cycle(start, periodLength, id, missingEnd = false) {
  return {
    startDate: start,
    endDate: missingEnd ? '' : addDays(start, periodLength - 1),
    length: missingEnd ? null : periodLength,
    id
  };
}

const rawCases = [
  {today: '2026-11-05', cycles: []},
  {today: '2026-11-05', cycles: [cycle('2026-11-05', 6, 1, true)]},
  {today: '2026-11-05', cycles: [cycle('2026-11-01', 5, 2), cycle('2026-10-04', 6, 1)]},
  {today: '2024-02-29', cycles: [cycle('2024-02-20', 5, 3), cycle('2024-01-22', 5, 2), cycle('2023-12-24', 5, 1)]},
  {today: '2026-03-29', cycles: [cycle('2026-03-28', 4, 4), cycle('2026-02-28', 5, 3), cycle('2026-01-31', 6, 2), cycle('2026-01-03', 5, 1)]}
];

for (let caseIndex = 0; caseIndex < 220; caseIndex += 1) {
  const count = integer(0, 30);
  const anchors = ['2024-02-29', '2025-03-30', '2025-10-26', '2026-11-05'];
  let start = addDays(anchors[caseIndex % anchors.length], integer(-90, 90));
  const cycles = [];
  const mode = caseIndex % 3;
  for (let index = 0; index < count; index += 1) {
    const missing = random() < 0.18;
    cycles.push(cycle(start, integer(3, 9), 1000000 + caseIndex * 100 + index, missing));
    let gap = integer(18, 70);
    if (mode === 0) gap = Math.max(18, 25 + index);
    if (mode === 1) gap = Math.min(70, 55 - index);
    start = addDays(start, -gap);
  }
  const latest = cycles[0]?.startDate ?? anchors[caseIndex % anchors.length];
  const offsets = [-20, integer(0, 8), integer(30, 180)];
  rawCases.push({today: addDays(latest, offsets[caseIndex % offsets.length]), cycles});
}

const cases = rawCases.map((item, index) => ({index, ...item, expected: evaluate(item.cycles, item.today)}));
const output = `${JSON.stringify(cases, null, 2)}\n`;
if (process.argv.includes('--write')) {
  fs.writeFileSync(path.join(here, 'cases.json'), output);
} else {
  process.stdout.write(output);
}
