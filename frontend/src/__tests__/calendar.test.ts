// The process time zone is the user's: DST changes happen in it.
process.env.TZ = 'Europe/Paris';

import { describe, expect, it } from 'vitest';
import {
  addMonths,
  dayAction,
  dayInfo,
  monthDays,
  monthGrid,
  monthOf,
  endMissing,
  nextStart,
  ongoingCycle,
  possibleSpan,
  recordSpan,
  type CalendarData,
  type DayState,
  type Month,
} from '../calendar';
import { formatMonth, monthNames, weekdayNames } from '../dates';
import type { Cycle, YearlyPrediction } from '../types';

// Synthetic records only.
const cycle = (id: number, start: string, end: string | null): Cycle => ({ id, start, end, length: null });

const prediction = (n: number, date: string, end: string, min: string, max: string, duration = 5): YearlyPrediction => ({
  'cycle-number': n,
  date,
  'end-date': end,
  'predicted-cycle-length': 28,
  'predicted-duration': duration,
  confidence: 'high',
  'range-min': min,
  'range-max': max,
});

const data = (cycles: Cycle[], predictions: YearlyPrediction[], today: string): CalendarData => ({ cycles, predictions, today });

/** The state of every day of `m` (outside days included), keyed by day. */
function states(m: Month, d: CalendarData): Record<string, DayState> {
  return Object.fromEntries(monthDays(m, d).map((g) => [g.day, g.info.state]));
}

/** The days of month `m` (inside only) in `state`. */
const daysIn = (m: Month, d: CalendarData, state: DayState): string[] =>
  monthDays(m, d)
    .filter((g) => !g.outside && g.info.state === state)
    .map((g) => g.day);

describe('months', () => {
  it('steps months across years', () => {
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(addMonths({ year: 2026, month: 11 }, 14)).toEqual({ year: 2028, month: 1 });
    expect(addMonths({ year: 2026, month: 3 }, -15)).toEqual({ year: 2024, month: 12 });
    expect(monthOf('2026-11-25')).toEqual({ year: 2026, month: 11 });
  });

  it('lays out six weeks, Monday first', () => {
    // December 2026 starts on a Tuesday: one day of November before it.
    const dec = monthGrid({ year: 2026, month: 12 });
    expect(dec).toHaveLength(42);
    expect(dec[0]).toBe('2026-11-30');
    expect(dec[1]).toBe('2026-12-01');
    expect(dec[41]).toBe('2027-01-10');
    // June 2026 starts on a Monday: no day before it.
    const june = monthGrid({ year: 2026, month: 6 });
    expect(june[0]).toBe('2026-06-01');
    expect(june[41]).toBe('2026-07-12');
    // November 2026 starts on a Sunday: six days of October before it.
    const nov = monthGrid({ year: 2026, month: 11 });
    expect(nov[0]).toBe('2026-10-26');
    expect(nov[6]).toBe('2026-11-01');
    // February 2027: 28 days starting on a Monday, two whole weeks after.
    const feb = monthGrid({ year: 2027, month: 2 });
    expect(feb[0]).toBe('2027-02-01');
    expect(feb[27]).toBe('2027-02-28');
    expect(feb[28]).toBe('2027-03-01');
  });

  it('counts every day once over DST changes', () => {
    // March 2026 (clocks forward on the 29th) and October 2026 (back on the 25th).
    for (const m of [{ year: 2026, month: 3 }, { year: 2026, month: 10 }]) {
      const grid = monthGrid(m);
      expect(new Set(grid).size).toBe(42);
      for (let k = 1; k < grid.length; k++) {
        expect(Date.parse(grid[k]) - Date.parse(grid[k - 1]), grid[k]).toBe(86_400_000);
      }
      // Every week of the grid starts on a Monday.
      for (let k = 0; k < grid.length; k += 7) expect(new Date(`${grid[k]}T12:00:00`).getDay()).toBe(1);
    }
    expect(monthGrid({ year: 2026, month: 3 })).toContain('2026-03-29');
    expect(monthGrid({ year: 2026, month: 10 })).toContain('2026-10-25');
  });

  it('names months and weekdays in each language', () => {
    expect(formatMonth(2026, 12, 'zh')).toBe('2026年12月');
    expect(formatMonth(2026, 12, 'en')).toBe('December 2026');
    expect(formatMonth(2026, 12, 'fr')).toBe('décembre 2026');
    expect(weekdayNames('zh')).toEqual(['一', '二', '三', '四', '五', '六', '日']);
    expect(weekdayNames('en')).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(weekdayNames('fr')).toEqual(['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']);
    expect(monthNames('zh')[0]).toBe('1月');
    expect(monthNames('en')[11]).toBe('Dec');
    expect(monthNames('fr')[0]).toBe('janv.');
  });
});

describe('recorded periods', () => {
  it('fills a period crossing the end of a month on both months', () => {
    const d = data([cycle(1, '2026-10-29', '2026-11-02')], [], '2026-11-20');
    expect(daysIn({ year: 2026, month: 10 }, d, 'period')).toEqual(['2026-10-29', '2026-10-30', '2026-10-31']);
    expect(daysIn({ year: 2026, month: 11 }, d, 'period')).toEqual(['2026-11-01', '2026-11-02']);
    // November's grid shows October's days of it too (faint).
    const nov = states({ year: 2026, month: 11 }, d);
    expect(nov['2026-10-29']).toBe('period');
    expect(nov['2026-10-28']).toBe('none');
  });

  it('fills a period crossing the end of a year on both years', () => {
    const d = data([cycle(1, '2026-12-29', '2027-01-02')], [], '2027-01-20');
    expect(daysIn({ year: 2026, month: 12 }, d, 'period')).toEqual(['2026-12-29', '2026-12-30', '2026-12-31']);
    expect(daysIn({ year: 2027, month: 1 }, d, 'period')).toEqual(['2027-01-01', '2027-01-02']);
    const info = dayInfo('2027-01-02', d);
    expect(info.state === 'period' && info.dayN).toBe(5);
  });

  it('fills an ongoing period from its start up to today only', () => {
    const d = data([cycle(2, '2026-11-22', null), cycle(1, '2026-10-20', '2026-10-24')], [], '2026-11-25');
    expect(daysIn({ year: 2026, month: 11 }, d, 'period')).toEqual(['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25']);
    expect(recordSpan(d.cycles[0], d)).toEqual({ start: '2026-11-22', end: '2026-11-25' });
    const info = dayInfo('2026-11-25', d);
    expect(info.state).toBe('period');
    if (info.state === 'period') {
      expect(info.dayN).toBe(4);
      expect(info.ongoing).toBe(true);
      expect(info.endMissing).toBe(false);
      expect(info.index).toBe(0);
    }
    expect(ongoingCycle(d.cycles)?.id).toBe(2);
    // An ongoing period starting today: just today.
    expect(recordSpan(cycle(3, '2026-11-25', null), data([], [], '2026-11-25'))).toEqual({ start: '2026-11-25', end: '2026-11-25' });
  });

  it('fills every day of a period crossing a week end and a month end, faint outside the month', () => {
    // Sat 2026-11-28 to Wed 2026-12-02.
    const d = data([cycle(1, '2026-11-28', '2026-12-02')], [], '2026-12-20');
    const dec = monthDays({ year: 2026, month: 12 }, d);
    const at = (day: string) => dec.find((g) => g.day === day);
    // December's grid begins on Monday 2026-11-30: November's days keep their state, marked outside.
    expect(at('2026-11-30')).toMatchObject({ outside: true, info: { state: 'period', dayN: 3 } });
    expect(at('2026-12-01')).toMatchObject({ outside: false, info: { state: 'period', dayN: 4 } });
    expect(at('2026-12-02')).toMatchObject({ outside: false, info: { state: 'period', dayN: 5 } });
    expect(at('2026-12-03')).toMatchObject({ outside: false, info: { state: 'none' } });
    expect(daysIn({ year: 2026, month: 11 }, d, 'period')).toEqual(['2026-11-28', '2026-11-29', '2026-11-30']);
  });

  it('keeps two touching periods apart', () => {
    const d = data([cycle(2, '2026-11-06', '2026-11-08'), cycle(1, '2026-11-01', '2026-11-05')], [], '2026-11-20');
    expect(dayInfo('2026-11-05', d)).toMatchObject({ state: 'period', cycle: { id: 1 }, dayN: 5 });
    expect(dayInfo('2026-11-06', d)).toMatchObject({ state: 'period', cycle: { id: 2 }, dayN: 1, index: 0 });
  });
});

describe('predictions', () => {
  // Last period 2026-11-01..05; next predicted 2026-11-29..12-03, possible starts 11-27..12-01.
  const LAST = cycle(1, '2026-11-01', '2026-11-05');
  const NEXT = prediction(1, '2026-11-29', '2026-12-03', '2026-11-27', '2026-12-01');
  const d = data([LAST], [NEXT], '2026-11-10');

  it('fills the predicted days, and the possible ones around them', () => {
    expect(daysIn({ year: 2026, month: 11 }, d, 'predicted')).toEqual(['2026-11-29', '2026-11-30']);
    expect(daysIn({ year: 2026, month: 12 }, d, 'predicted')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    // Possible: from the earliest start to the last day after the latest start, predicted days excluded.
    expect(possibleSpan(NEXT)).toEqual({ start: '2026-11-27', end: '2026-12-05' });
    expect(daysIn({ year: 2026, month: 11 }, d, 'possible')).toEqual(['2026-11-27', '2026-11-28']);
    expect(daysIn({ year: 2026, month: 12 }, d, 'possible')).toEqual(['2026-12-04', '2026-12-05']);
    expect(states({ year: 2026, month: 12 }, d)['2026-12-06']).toBe('none');
  });

  it('tells the day of a predicted period and the uncertainty around it', () => {
    const info = dayInfo('2026-12-01', d);
    expect(info).toMatchObject({
      state: 'predicted',
      dayN: 3,
      span: { start: '2026-11-29', end: '2026-12-03' },
      possible: { start: '2026-11-27', end: '2026-12-05' },
    });
    expect(dayInfo('2026-12-05', d)).toMatchObject({ state: 'possible', span: { start: '2026-11-27', end: '2026-12-05' } });
  });

  it('gives a plain day its cycle day until the next predicted start', () => {
    expect(dayInfo('2026-11-10', d)).toEqual({ state: 'none', cycleDay: 10 });
    expect(dayInfo('2026-11-26', d)).toEqual({ state: 'none', cycleDay: 26 });
    expect(dayInfo('2026-10-20', d)).toEqual({ state: 'none', cycleDay: null }); // before the last start
    expect(dayInfo('2026-12-20', d)).toEqual({ state: 'none', cycleDay: null }); // after the next start
    expect(dayInfo('2026-11-10', data([LAST], [], '2026-11-10'))).toEqual({ state: 'none', cycleDay: null });
  });

  it('lets a recorded day win over a predicted one, a predicted day over a possible one', () => {
    // A period recorded early, inside the predicted and possible days.
    const early = cycle(2, '2026-11-28', null);
    const now = data([early, LAST], [NEXT], '2026-11-30');
    const s = states({ year: 2026, month: 11 }, now);
    expect(s['2026-11-27']).toBe('none'); // possible, but in the past
    expect(s['2026-11-28']).toBe('period');
    expect(s['2026-11-30']).toBe('period'); // predicted too, recorded wins
    const dec = states({ year: 2026, month: 12 }, now);
    expect(dec['2026-12-01']).toBe('predicted'); // after today: the ongoing period is not drawn ahead
  });

  it('paints possible days for the next period only, not the later ones', () => {
    // The second prediction's range is wide: none of it is painted.
    const wide = prediction(2, '2026-12-27', '2026-12-31', '2026-12-02', '2027-01-21');
    const both = data([LAST], [NEXT, wide], '2026-11-10');
    expect(dayInfo('2026-12-02', both).state).toBe('predicted');
    expect(dayInfo('2026-12-05', both)).toMatchObject({ state: 'possible', prediction: { 'cycle-number': 1 } });
    expect(dayInfo('2026-12-20', both)).toEqual({ state: 'none', cycleDay: null });
    expect(dayInfo('2027-01-10', both)).toEqual({ state: 'none', cycleDay: null });
    // Its predicted days are painted, and still tell its possible range.
    expect(dayInfo('2026-12-28', both)).toMatchObject({ state: 'predicted', possible: { start: '2026-12-02', end: '2027-01-25' } });
  });

  it('lets an ongoing period win over a first prediction overlapping it', () => {
    // Late period recorded yesterday; the forecast still begins from the previous start.
    const ongoing = cycle(2, '2026-11-24', null);
    const overlap = prediction(1, '2026-11-22', '2026-11-28', '2026-11-20', '2026-11-26');
    const d2 = data([ongoing, LAST], [overlap], '2026-11-25');
    const s = states({ year: 2026, month: 11 }, d2);
    expect(['2026-11-22', '2026-11-23'].map((day) => s[day])).toEqual(['none', 'none']); // the past: recorded only
    expect(['2026-11-24', '2026-11-25'].map((day) => s[day])).toEqual(['period', 'period']);
    expect(s['2026-11-26']).toBe('predicted');
    expect(s['2026-11-29']).toBe('possible');
  });

  it('shows only what was recorded before today: a late period paints nothing behind today', () => {
    // Expected 11-20..11-24 (possible 11-18..11-28); today 11-23, nothing recorded since 11-01.
    const late = prediction(1, '2026-11-20', '2026-11-24', '2026-11-18', '2026-11-24');
    const d2 = data([LAST], [late], '2026-11-23');
    const s = states({ year: 2026, month: 11 }, d2);
    expect(['2026-11-17', '2026-11-18', '2026-11-20', '2026-11-22'].map((day) => s[day])).toEqual(['none', 'none', 'none', 'none']);
    // From today on, the forecast as it is.
    expect(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-28', '2026-11-29'].map((day) => s[day])).toEqual([
      'predicted',
      'predicted',
      'possible',
      'possible',
      'none',
    ]);
    // A past day is a plain day of the cycle, never "predicted day N".
    expect(dayInfo('2026-11-21', d2)).toEqual({ state: 'none', cycleDay: null }); // past the next predicted start
    expect(dayInfo('2026-11-15', d2)).toEqual({ state: 'none', cycleDay: 15 });
    expect(dayInfo('2026-11-23', d2)).toMatchObject({ state: 'predicted', dayN: 4 });
  });

  it('starts a predicted period on its day 1, right after possible days', () => {
    expect(dayInfo('2026-11-28', d)).toMatchObject({ state: 'possible' });
    expect(dayInfo('2026-11-29', d)).toMatchObject({ state: 'predicted', dayN: 1 });
  });
});

describe('recording on a day', () => {
  const LAST = cycle(1, '2026-11-01', '2026-11-05');

  it('starts a period on today or before, outside a recorded period', () => {
    const d = data([LAST], [], '2026-11-25');
    expect(dayAction('2026-11-25', d)).toEqual({ kind: 'start' });
    expect(dayAction('2026-11-20', d)).toEqual({ kind: 'start' });
    expect(dayAction('2026-10-20', d)).toEqual({ kind: 'backfill' }); // before the latest period
    expect(dayAction('2026-11-03', d)).toBeNull(); // in a recorded period
    expect(dayAction('2026-11-26', d)).toBeNull(); // the future
    expect(dayAction('2026-11-25', data([], [], '2026-11-25'))).toEqual({ kind: 'start' });
  });

  it('ends the ongoing period on a day from its start to today', () => {
    const ongoing = cycle(2, '2026-11-22', null);
    const d = data([ongoing, LAST], [], '2026-11-26');
    expect(dayAction('2026-11-26', d)).toEqual({ kind: 'end', cycle: ongoing, span: { start: '2026-11-22', end: '2026-11-26' } });
    expect(dayAction('2026-11-22', d)).toBeNull(); // its first day: just started, not ending
    expect(dayAction('2026-11-27', d)).toBeNull(); // not in the future
    expect(dayAction('2026-11-21', d)).toEqual({ kind: 'backfill' }); // before it: an older one, whole
    expect(dayAction('2026-11-03', d)).toBeNull();
  });

  it('still ends an older record left open, before the next record', () => {
    const NEWER = cycle(2, '2026-11-20', '2026-11-24');
    const before = data([NEWER, LAST], [], '2026-11-26');
    expect(dayAction('2026-11-10', before)).toEqual({ kind: 'backfill' }); // between two records
    // Left open on 10-04 (by an earlier version or 编辑), a newer record after it.
    const old = cycle(3, '2026-10-04', null);
    const d = data([NEWER, old, LAST], [], '2026-11-26');
    expect(nextStart(old, d.cycles)).toBe('2026-11-01');
    expect(nextStart(NEWER, d.cycles)).toBeNull();
    expect(endMissing(old, d.cycles)).toBe(true);
    expect(endMissing(NEWER, d.cycles)).toBe(false);
    expect(ongoingCycle(d.cycles)?.id).toBe(3);
    // Only its first day is drawn (not up to today over the newer periods).
    expect(recordSpan(old, d)).toEqual({ start: '2026-10-04', end: '2026-10-04' });
    expect(daysIn({ year: 2026, month: 10 }, d, 'period')).toEqual(['2026-10-04']);
    expect(dayInfo('2026-10-04', d)).toMatchObject({ state: 'period', dayN: 1, ongoing: false, endMissing: true });
    expect(dayInfo('2026-11-03', d)).toMatchObject({ state: 'period', cycle: { id: 1 } });
    // Its end: from its start to the day before the next record.
    expect(dayAction('2026-10-04', d)).toBeNull(); // its first day
    expect(dayAction('2026-10-08', d)).toEqual({ kind: 'end', cycle: old, span: { start: '2026-10-04', end: '2026-10-08' } });
    expect(dayAction('2026-10-31', d)).toMatchObject({ kind: 'end' });
    expect(dayAction('2026-11-01', d)).toBeNull(); // the next record's start
    expect(dayAction('2026-11-25', d)).toBeNull(); // no other start while it is open
    expect(dayAction('2026-10-03', d)).toEqual({ kind: 'backfill' });
  });

  it('ends the period going on up to today only', () => {
    const ongoing = cycle(2, '2026-11-22', null);
    const d = data([ongoing, LAST], [], '2026-11-24');
    expect(dayAction('2026-11-24', d)).toMatchObject({ kind: 'end' });
    expect(dayAction('2026-11-25', d)).toBeNull();
  });
});
