// The month calendar, as pure functions of the records, the forecast and
// today, on `YYYY-MM-DD` texts (dates.ts): which days are recorded
// period days, which are predicted, which are possible, and what can be
// recorded on a day.  The past shows only what was recorded: predicted
// and possible days start today.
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

/** The first day of the next newer record after `cycle`, if any. */
export function nextStart(cycle: Cycle, cycles: readonly Cycle[]): string | null {
  return cycles.reduce<string | null>((next, c) => (c.start > cycle.start && (next === null || c.start < next) ? c.start : next), null);
}

/**
 * An open record (no end yet) followed by a newer one: an older period
 * being back-filled, its start given and its end still to come.  The
 * open record without a newer one is the period going on now.
 */
export const endMissing = (cycle: Cycle, cycles: readonly Cycle[]): boolean =>
  cycle.end === null && nextStart(cycle, cycles) !== null;

/**
 * The days a record covers.  The period going on: from its start up to
 * today only.  An older period whose end is not given yet: its first day
 * only (nothing is known of the others).
 */
export function recordSpan(cycle: Cycle, data: CalendarData): Span {
  if (cycle.end) return { start: cycle.start, end: cycle.end };
  if (endMissing(cycle, data.cycles)) return { start: cycle.start, end: cycle.start };
  return { start: cycle.start, end: data.today < cycle.start ? cycle.start : data.today };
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

/** The record still without an end (one at most): the period going on, or an older one being back-filled. */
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
      /** No end yet: the period going on now. */
      ongoing: boolean;
      /** No end yet, and a newer record after it: an older period being back-filled. */
      endMissing: boolean;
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
 * the one whose predicted start is nearest.  Days before today are never
 * predicted nor possible: the past shows only what was recorded (a late
 * period's expected days are not painted behind today).
 */
export function dayInfo(day: string, data: CalendarData): DayInfo {
  for (const [index, cycle] of data.cycles.entries()) {
    const span = recordSpan(cycle, data);
    if (within(day, span)) {
      const missing = endMissing(cycle, data.cycles);
      const ongoing = cycle.end === null && !missing;
      return { state: 'period', cycle, index, dayN: daysBetween(span.start, day) + 1, span, ongoing, endMissing: missing };
    }
  }
  if (day < data.today) return { state: 'none', cycleDay: cycleDay(day, data) };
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
}

/** The 42 cells of month `m`, with what each day is. */
export const monthDays = (m: Month, data: CalendarData): GridDay[] =>
  monthGrid(m).map((day) => ({ day, info: dayInfo(day, data), outside: !inMonth(day, m) }));

/** What can be recorded on a day, from the calendar. */
export type DayAction =
  | { kind: 'start' }
  /** End the ongoing period on this day: it becomes `span`. */
  | { kind: 'end'; cycle: Cycle; span: Span }
  | null;

/**
 * Only today or earlier (a period starts and ends when it happened), one
 * record open at a time.  With one open, end it on any day from its
 * start up to today and before the next record's start; nothing else.
 * Otherwise start one on any day not already in a recorded period: an
 * old period is back-filled by its start, then its end.
 */
export function dayAction(day: string, data: CalendarData): DayAction {
  if (day > data.today) return null;
  const open = ongoingCycle(data.cycles);
  if (open) {
    const next = nextStart(open, data.cycles);
    const last = next !== null && addDays(next, -1) < data.today ? addDays(next, -1) : data.today;
    // Not on its first day: just started, it is not ending (a one-day
    // period is set through 编辑).
    return day > open.start && day <= last ? { kind: 'end', cycle: open, span: { start: open.start, end: day } } : null;
  }
  return dayInfo(day, data).state === 'period' ? null : { kind: 'start' };
}
