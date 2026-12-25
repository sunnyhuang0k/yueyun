// The process time zone is the user's: DST changes happen in it.
process.env.TZ = 'Europe/Paris';

import { describe, expect, it, vi } from 'vitest';
import { addDays, daysBetween, formatDay, formatDayNear, isValidDay, localDate, todayLocal } from '../dates';
import { dispositionFilename } from '../download';
import { ALL_MESSAGES, LANGS, daysAround, daysText, initialLang, setLang, traditionalScript, t, textAround, textBetween } from '../i18n';

describe('i18n', () => {
  const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

  it('has every key, non-empty, in every language', () => {
    const keys = Object.keys(ALL_MESSAGES.zh);
    expect(keys.length).toBeGreaterThan(50);
    for (const l of LANGS) {
      expect(Object.keys(ALL_MESSAGES[l]).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        const text = ALL_MESSAGES[l][key as keyof (typeof ALL_MESSAGES)['zh']];
        expect(text.trim(), `${l}.${key}`).not.toBe('');
      }
    }
  });

  it('uses the same placeholders in every language', () => {
    for (const key of Object.keys(ALL_MESSAGES.zh) as (keyof (typeof ALL_MESSAGES)['zh'])[]) {
      for (const l of LANGS) expect(placeholders(ALL_MESSAGES[l][key]), `${l}.${key}`).toEqual(placeholders(ALL_MESSAGES.zh[key]));
    }
  });

  it('fills parameters and switches language persistently', () => {
    setLang('en');
    expect(t('restoreOk', { n: 3 })).toBe('3 records restored');
    expect(daysText(1)).toBe('1 day');
    expect(daysText(5)).toBe('5 days');
    expect(localStorage.getItem('yueyun.lang')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    setLang('zh');
    expect(t('restoreOk', { n: 3 })).toBe('已恢复 3 条记录');
    expect(daysText(5)).toBe('5 天');
    expect(document.title).toBe('月韵');
    setLang('fr');
    expect(t('restoreOk', { n: 3 })).toBe('3 relevés restaurés');
    expect(daysText(1)).toBe('1 jour');
    expect(document.documentElement.lang).toBe('fr');
    setLang('zh');
  });

  it('cuts a text around a value, to set it apart', () => {
    setLang('zh');
    expect(textAround('cycleDayN', 'n')).toEqual(['周期第 ', ' 天']);
    expect(daysAround(5)).toEqual(['', ' 天']);
    setLang('en');
    expect(textAround('cycleDayN', 'n')).toEqual(['Cycle day ', '']);
    expect(daysAround(1)).toEqual(['', ' day']);
    expect(daysAround(2)).toEqual(['', ' days']);
    setLang('fr');
    expect(textAround('cycleDayN', 'n')).toEqual(['Jour ', ' du cycle']);
    setLang('zh');
    // The other values filled in; a span of days cut between its two dates.
    expect(textAround('possibleDays', 'range')).toEqual(['可能范围：', '']);
    expect(textBetween('dayRange', 'from', 'to')).toEqual(['', ' – ', '']);
  });

  it('starts in the chosen language, else the phone’s, else English', () => {
    expect(initialLang('en', ['fr-FR'])).toBe('en');
    expect(initialLang(null, ['fr-FR', 'en'])).toBe('fr');
    expect(initialLang(null, ['de-DE', 'zh-CN'])).toBe('zh');
    expect(initialLang(null, ['zh-Hans-CN'])).toBe('zh');
    expect(initialLang('xx', ['de', 'it'])).toBe('en');
    expect(initialLang(null, [])).toBe('en');
  });
});

describe('dates', () => {
  it('runs in a time zone with daylight saving time', () => {
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(-60);
    expect(new Date(2026, 6, 15).getTimezoneOffset()).toBe(-120);
  });

  it('gives the LOCAL day, not the UTC one', () => {
    const justAfterMidnight = new Date(2026, 10, 5, 0, 30);
    expect(justAfterMidnight.toISOString().slice(0, 10)).toBe('2026-11-04');
    expect(todayLocal(justAfterMidnight)).toBe('2026-11-05');
    expect(todayLocal(new Date(2026, 10, 5, 23, 59))).toBe('2026-11-05');
    // Summer: two hours ahead of UTC.
    expect(todayLocal(new Date(2026, 6, 1, 1, 0))).toBe('2026-07-01');
  });

  it('builds local midnights and rejects impossible days', () => {
    const d = localDate('2026-03-29');
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(2);
    expect(d?.getDate()).toBe(29);
    expect(d?.getHours()).toBe(0);
    expect(isValidDay('2026-02-29')).toBe(false);
    expect(isValidDay('2024-02-29')).toBe(true);
    expect(isValidDay('2026-11-5')).toBe(false);
    expect(isValidDay('')).toBe(false);
  });

  it('adds calendar days across DST changes, months and leap days', () => {
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29'); // spring forward night
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2026-03-30', -2)).toBe('2026-03-28');
    expect(addDays('2026-10-24', 1)).toBe('2026-10-25'); // fall back night
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(addDays('2026-10-25', 30)).toBe('2026-11-24');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-11-05', 4)).toBe('2026-11-09');
  });

  it('counts calendar days across DST changes and years', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2); // spring forward
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2); // fall back
    expect(daysBetween('2026-12-29', '2027-01-02')).toBe(4);
    expect(daysBetween('2026-11-05', '2026-11-01')).toBe(-4);
    expect(daysBetween('2026-11-05', '2026-11-05')).toBe(0);
    expect(daysBetween('x', '2026-11-05')).toBe(0);
  });

  it('writes the year only when the day is not in the year of today', () => {
    const today = '2026-11-24';
    expect(formatDayNear('2026-12-14', 'zh', today)).toBe('12月14日');
    expect(formatDayNear('2026-12-14', 'en', today)).toBe('Dec 14');
    expect(formatDayNear('2026-12-14', 'fr', today)).toBe('14 déc.');
    expect(formatDayNear('2027-01-10', 'zh', today)).toBe('2027年1月10日');
    expect(formatDayNear('2027-01-10', 'en', today)).toBe('Jan 10, 2027');
    expect(formatDayNear('2027-01-10', 'fr', today)).toBe('10 janv. 2027');
    expect(formatDayNear('2025-12-30', 'en', today)).toBe('Dec 30, 2025');
    // With the weekday (Today's heading).
    expect(formatDayNear(today, 'zh', today, true)).toBe('11月24日星期二');
    expect(formatDayNear(today, 'en', today, true)).toBe('Tuesday, November 24');
    expect(formatDayNear(today, 'fr', today, true)).toBe('mardi 24 novembre');
    expect(formatDayNear('2027-01-01', 'en', today, true)).toBe('Friday, January 1, 2027');
  });

  it('formats days per language without shifting them', () => {
    expect(formatDay('2026-11-05', 'zh', 'short')).toBe('11月5日');
    expect(formatDay('2026-11-05', 'zh', 'full')).toBe('2026年11月5日');
    expect(formatDay('2026-11-05', 'en', 'short')).toBe('Nov 5');
    expect(formatDay('2026-11-05', 'en', 'full')).toBe('Nov 5, 2026');
    expect(formatDay('2026-03-29', 'en')).toBe('Mar 29, 2026');
    expect(formatDay('2026-10-25', 'zh')).toBe('2026年10月25日');
    expect(formatDay('2026-01-01', 'en', 'weekday')).toBe('Thursday, January 1, 2026');
    expect(formatDay('2026-01-01', 'zh', 'weekday')).toBe('2026年1月1日星期四');
    expect(formatDay('2026-11-05', 'fr', 'short')).toBe('5 nov.');
    expect(formatDay('2026-11-05', 'fr', 'full')).toBe('5 nov. 2026');
    expect(formatDay('2026-01-01', 'fr', 'weekday')).toBe('jeudi 1 janvier 2026');
    expect(formatDay('not a day', 'en')).toBe('not a day');
  });
});

describe('traditionalScript', () => {
  it('is the traditional script for Taiwan, Hong Kong, Macau and Hant only', () => {
    for (const tags of [['zh-TW'], ['zh-HK'], ['zh-MO'], ['zh-Hant'], ['zh-Hant-TW'], ['en-US', 'zh-TW']]) {
      expect(traditionalScript(tags)).toBe(true);
    }
    for (const tags of [['zh-CN'], ['zh'], ['zh-Hans-HK'], ['zh-SG'], ['en-US'], [], ['zh-CN', 'zh-TW']]) {
      expect(traditionalScript(tags)).toBe(false);
    }
  });

  it('writes the app name 月韻 on a traditional-script phone, the rest unchanged', async () => {
    vi.resetModules();
    vi.stubGlobal('navigator', { ...navigator, languages: ['zh-TW', 'en'] });
    try {
      const fresh = await import('../i18n');
      fresh.setLang('zh');
      expect(document.title).toBe('月韻');
      expect(fresh.t('aboutTitle')).toBe('关于月韻');
      expect(fresh.t('restoreOk', { n: 3 })).toBe('已恢复 3 条记录');
      fresh.setLang('en');
      expect(document.title).toBe('Yueyun');
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});

describe('Content-Disposition', () => {
  it('reads the file name', () => {
    expect(dispositionFilename('attachment; filename="yueyun-2026-11-05.json"')).toBe('yueyun-2026-11-05.json');
    expect(dispositionFilename('attachment; filename=yueyun.json')).toBe('yueyun.json');
    expect(dispositionFilename('attachment; filename = "a \\"b\\".json" ; size=3')).toBe('a "b".json');
    expect(dispositionFilename("attachment; filename=\"plain.json\"; filename*=UTF-8''%E6%9C%88%E9%9F%B5.json")).toBe(
      '月韵.json',
    );
    expect(dispositionFilename('ATTACHMENT; FILENAME="Up.json"')).toBe('Up.json');
  });

  it('drops directories and answers null when there is no name', () => {
    expect(dispositionFilename('attachment; filename="../../etc/passwd"')).toBe('passwd');
    expect(dispositionFilename('attachment; filename="dir\\\\x.json"')).toBe('x.json');
    expect(dispositionFilename('attachment')).toBeNull();
    expect(dispositionFilename('attachment; filename=""')).toBeNull();
    expect(dispositionFilename(null)).toBeNull();
    expect(dispositionFilename("attachment; filename*=UTF-8''%E6%ZZ; filename=\"ok.json\"")).toBe('ok.json');
  });
});
