// The month calendar, as pure functions of the records, the forecast and
// today, on `YYYY-MM-DD` texts (dates.ts): which days are recorded
// period days, which are predicted, which are possible, how consecutive
// days join into one band, and what can be recorded on a day.
//
// Predictions come only from api/forecast, unchanged (algorithm parity
// with the desktop app): this module only lays them out on days.

import { addDays, daysBetween, localDate } from './dates';
import type { Cycle, YearlyPrediction } from './types';

/** A month of a year; `month` is 1 (January) to 12. */
export interface Month {
  year: number;
  month: number;
}

const pad = (n: number): string => String(n).padStart(2, '0');

export const monthOf = (day: string): Month => ({ year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) });

/** The month `n` months after `m` (before when negative). */
export function addMonths(m: Month, n: number): Month {
  const index = m.year * 12 + (m.month - 1) + n;
  return { year: Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1 };
}

export const sameMonth = (a: Month, b: Month): boolean => a.year === b.year && a.month === b.month;

/** `YYYY-MM-01`. */
export const firstOfMonth = (m: Month): string => `${m.year}-${pad(m.month)}-01`;

export const inMonth = (day: string, m: Month): boolean => day.slice(0, 7) === `${m.year}-${pad(m.month)}`;

/** Days of the grid: one row a week (Monday first), always six rows. */
export const GRID_DAYS = 42;

/** The days shown for `m`: from the Monday on or before its 1st, six whole weeks. */
export function monthGrid(m: Month): string[] {
  const first = firstOfMonth(m);
  const date = localDate(first);
  const fromMonday = date ? (date.getDay() + 6) % 7 : 0;
  const start = addDays(first, -fromMonday);
  return Array.from({ length: GRID_DAYS }, (_, k) => addDays(start, k));
}

/** Days from `start` to `end`, both included. */
export interface Span {
  start: string;
  end: string;
}

export const within = (day: string, span: Span): boolean => span.start <= day && day <= span.end;

/** Days a span covers, both ends included. */
export const spanLength = (span: Span): number => daysBetween(span.start, span.end) + 1;

/** The days a record covers; an ongoing period, from its start up to today only. */
export function recordSpan(cycle: Cycle, today: string): Span {
  if (cycle.end) return { start: cycle.start, end: cycle.end };
  return { start: cycle.start, end: today < cycle.start ? cycle.start : today };
}

/** The predicted period: its predicted start to its predicted end. */
export const predictedSpan = (p: YearlyPrediction): Span => ({ start: p.date, end: p['end-date'] });

/**
 * The days that could be period days given the uncertainty: from the
 * earliest possible start to the latest possible start's last day.
 */
export const possibleSpan = (p: YearlyPrediction): Span => ({
  start: p['range-min'],
  end: addDays(p['range-max'], p['predicted-duration'] - 1),
});

/** The newest record still without an end: the period going on now. */
export const ongoingCycle = (cycles: readonly Cycle[]): Cycle | null => cycles.find((c) => c.end === null) ?? null;

/** What the calendar is drawn from. */
export interface CalendarData {
  /** Newest first, as api/records gives them. */
  cycles: readonly Cycle[];
  /** api/forecast's predictions, soonest first; empty without a forecast. */
  predictions: readonly YearlyPrediction[];
  today: string;
}

export type DayInfo =
  | {
      state: 'period';
      cycle: Cycle;
      /** Position in the records, newest first (aligns with stats['cycle-lengths']). */
      index: number;
      /** Day of the period, 1 on its first day. */
      dayN: number;
      span: Span;
      ongoing: boolean;
    }
  | { state: 'predicted'; prediction: YearlyPrediction; dayN: number; span: Span; possible: Span }
  | { state: 'possible'; prediction: YearlyPrediction; span: Span; predicted: Span }
  | {
      state: 'none';
      /** Cycle day from the latest recorded start, when the day lies before the next predicted start. */
      cycleDay: number | null;
    };

export type DayState = DayInfo['state'];

/**
 * What `day` is.  A recorded day wins over a predicted one, a predicted
 * day over a possible one; a day possible for two predictions belongs to
 * the one whose predicted start is nearest.
 */
export function dayInfo(day: string, data: CalendarData): DayInfo {
  for (const [index, cycle] of data.cycles.entries()) {
    const span = recordSpan(cycle, data.today);
    if (within(day, span)) {
      return { state: 'period', cycle, index, dayN: daysBetween(span.start, day) + 1, span, ongoing: cycle.end === null };
    }
  }
  for (const prediction of data.predictions) {
    const span = predictedSpan(prediction);
    if (within(day, span)) {
      return { state: 'predicted', prediction, dayN: daysBetween(span.start, day) + 1, span, possible: possibleSpan(prediction) };
    }
  }
  let nearest: { prediction: YearlyPrediction; distance: number } | null = null;
  for (const prediction of data.predictions) {
    if (!within(day, possibleSpan(prediction))) continue;
    const distance = Math.abs(daysBetween(prediction.date, day));
    if (!nearest || distance < nearest.distance) nearest = { prediction, distance };
  }
  if (nearest) {
    const p = nearest.prediction;
    return { state: 'possible', prediction: p, span: possibleSpan(p), predicted: predictedSpan(p) };
  }
  return { state: 'none', cycleDay: cycleDay(day, data) };
}

function cycleDay(day: string, data: CalendarData): number | null {
  const last = data.cycles.reduce<string | null>((latest, c) => (latest === null || c.start > latest ? c.start : latest), null);
  const next = data.predictions[0]?.date;
  if (!last || !next || day < last || day >= next) return null;
  return daysBetween(last, day) + 1;
}

/** One cell of the month grid. */
export interface GridDay {
  day: string;
  info: DayInfo;
  /** A day of the previous or next month, shown faint. */
  outside: boolean;
  /** The day before / after is of the same run (same record, same prediction, same state): one band. */
  joinPrev: boolean;
  joinNext: boolean;
}

/** Days of one run share a key; plain days have none. */
function runKey(info: DayInfo): string | null {
  switch (info.state) {
    case 'period':
      return `period-${info.cycle.id}`;
    case 'predicted':
      return `predicted-${info.prediction['cycle-number']}`;
    case 'possible':
      return `possible-${info.prediction['cycle-number']}`;
    case 'none':
      return null;
  }
}

/** The 42 cells of month `m`, with what each day is and how it joins its neighbours. */
export function monthDays(m: Month, data: CalendarData): GridDay[] {
  const days = monthGrid(m);
  // The days just before and after the grid too: a band runs off its edges.
  const infos = [addDays(days[0], -1), ...days, addDays(days[days.length - 1], 1)].map((d) => dayInfo(d, data));
  const keys = infos.map(runKey);
  return days.map((day, k) => {
    const key = keys[k + 1];
    return {
      day,
      info: infos[k + 1],
      outside: !inMonth(day, m),
      joinPrev: key !== null && keys[k] === key,
      joinNext: key !== null && keys[k + 2] === key,
    };
  });
}

/** What can be recorded on a day, from the calendar. */
export type DayAction =
  | { kind: 'start' }
  /** End the ongoing period on this day: it becomes `span`. */
  | { kind: 'end'; cycle: Cycle; span: Span }
  | null;

/**
 * Only today or earlier (a period starts and ends when it happened):
 * with a period going on, end it on any day from its start to today;
 * otherwise start one on any day not already in a recorded period.
 */
export function dayAction(day: string, data: CalendarData): DayAction {
  if (day > data.today) return null;
  const ongoing = ongoingCycle(data.cycles);
  if (ongoing) return day >= ongoing.start ? { kind: 'end', cycle: ongoing, span: { start: ongoing.start, end: day } } : null;
  return dayInfo(day, data).state === 'period' ? null : { kind: 'start' };
}
