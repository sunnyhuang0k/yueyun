// Calendar days as `YYYY-MM-DD` strings, the records' date format.
// "Today" is the LOCAL day of the phone (toISOString would give the UTC
// day, which is yesterday or tomorrow around midnight).  Days are turned
// into Date objects only at local midnight built from their Y-M-D parts,
// so no time zone ever shifts them.

import type { Lang } from './types';

const pad = (n: number): string => String(n).padStart(2, '0');

const ymd = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function todayLocal(now: Date = new Date()): string {
  return ymd(now);
}

/** Local midnight of a day, or null when the text is not a real day. */
export function localDate(day: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
}

export const isValidDay = (day: string): boolean => localDate(day) !== null;

/** The day `n` calendar days after `day` (before when negative). */
export function addDays(day: string, n: number): string {
  const date = localDate(day);
  if (!date) return day;
  date.setDate(date.getDate() + n);
  return ymd(date);
}

/** Calendar days from `from` to `to` (negative when `to` is before); 0 for an invalid day. */
export function daysBetween(from: string, to: string): number {
  const a = localDate(from);
  const b = localDate(to);
  // Local midnights: a DST change makes a day 23 or 25 hours long.
  return a && b ? Math.round((b.getTime() - a.getTime()) / 86_400_000) : 0;
}

const LOCALES: Record<Lang, string> = { zh: 'zh-CN', en: 'en-US', fr: 'fr-FR' };

export type DayStyle = 'short' | 'full' | 'weekday' | 'weekday-short';

const OPTIONS: Record<DayStyle, Intl.DateTimeFormatOptions> = {
  short: { month: 'short', day: 'numeric' },
  full: { year: 'numeric', month: 'short', day: 'numeric' },
  weekday: { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' },
  'weekday-short': { month: 'long', day: 'numeric', weekday: 'long' },
};

/**
 * Day written for reading: short "11月5日" / "Nov 5" / "5 nov.", full
 * "2026年11月5日" / "Nov 5, 2026" / "5 nov. 2026", weekday
 * "2026年11月5日星期四" / "Thursday, November 5, 2026" / "jeudi 5 novembre 2026".
 */
export function formatDay(day: string, lang: Lang, style: DayStyle = 'full'): string {
  const date = localDate(day);
  if (!date) return day;
  return new Intl.DateTimeFormat(LOCALES[lang], OPTIONS[style]).format(date);
}

/**
 * A day as the screens write it: month and day, the year only when it is
 * not the year of `today` — "12月14日" / "Dec 14" / "14 déc.", but
 * "2027年1月10日" / "Jan 10, 2027" / "10 janv. 2027".  With `weekday`:
 * "11月24日星期二" / "Tuesday, November 24" / "mardi 24 novembre".
 */
export function formatDayNear(day: string, lang: Lang, today: string, weekday = false): string {
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  const style: DayStyle = weekday ? (sameYear ? 'weekday-short' : 'weekday') : sameYear ? 'short' : 'full';
  return formatDay(day, lang, style);
}

/** A month as a calendar's title: "2026年12月" / "December 2026" / "décembre 2026". */
export function formatMonth(year: number, month: number, lang: Lang): string {
  return new Intl.DateTimeFormat(LOCALES[lang], { year: 'numeric', month: 'long' }).format(new Date(year, month - 1, 1));
}

/** The twelve months, short: "1月"… / "Jan"… / "janv."…, for a month picker. */
export function monthNames(lang: Lang): string[] {
  const format = new Intl.DateTimeFormat(LOCALES[lang], { month: 'short' });
  return Array.from({ length: 12 }, (_, k) => format.format(new Date(2026, k, 1)));
}

/** The days of the week, Monday first, as a calendar's column heads: "一"… / "Mon"… / "lun"…. */
export function weekdayNames(lang: Lang): string[] {
  const format = new Intl.DateTimeFormat(LOCALES[lang], { weekday: lang === 'zh' ? 'narrow' : 'short' });
  // 2024-01-01 was a Monday.  French abbreviations lose their dot: a column head, not a word in a sentence.
  return Array.from({ length: 7 }, (_, k) => format.format(new Date(2024, 0, 1 + k)).replace(/\.$/, ''));
}

/** Whole years from `from` to `to` (both `YYYY-MM-DD`): an age. */
export function yearsBetween(from: string, to: string): number {
  const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  return to.slice(5) < from.slice(5) ? years - 1 : years;
}
