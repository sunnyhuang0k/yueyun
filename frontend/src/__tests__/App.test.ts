import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calendarMode, showKnowledge } from '../prefs';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../App.vue';
import { addDays, todayLocal } from '../dates';
import { setLang } from '../i18n';
import { FOLLOW_MS } from '../state';
// The camera: what `rearCamera` gives (or throws) and what its frames decode to.
const camera = vi.hoisted(() => ({
  open: (): Promise<unknown> => Promise.reject(new Error('no camera in tests')),
  current: null as unknown,
  frames: [] as (string | undefined)[],
  stopped: 0,
}));
vi.mock('qr/dom.js', () => ({
  QRCanvas: class {},
  // Built from the stream the page opened: that is when the camera is ready.
  QRCamera: function QRCamera() {
    return camera.current;
  },
  frameLoop: (cb: FrameRequestCallback) => {
    const timer = setInterval(() => cb(0), 1);
    return () => clearInterval(timer);
  },
}));
const fakeCamera = () => ({
  readFrame: () => Promise.resolve(camera.frames.shift()),
  stop: () => {
    camera.stopped += 1;
  },
});

import type {
  Conflict,
  CurrentPhase,
  Cycle,
  DeviceInfo,
  Duplicate,
  ForecastInfo,
  Invitation,
  Mutation,
  NewCycle,
  PairedDevice,
  PhaseKnowledge,
  Phases,
  Records,
  RecordVersion,
  Settings,
  SettingsUpdate,
  Sign,
  Stage,
  Stats,
  TakenVersion,
  TodayInfo,
  YearlyPrediction,
} from '../types';

// Synthetic records only.
const knowledge = (zh: string, en: string, emoji: string): PhaseKnowledge => ({
  emoji,
  name: { zh: `${zh}期`, en: `${en} phase`, fr: `Phase ${en}` },
  description: { zh: `${zh}说明`, en: `${en} description`, fr: `Description ${en}` },
  'hormone-info': { zh: `${zh}激素`, en: `${en} hormones`, fr: `Hormones ${en}` },
  symptoms: { zh: [`${zh}症状一`, `${zh}症状二`], en: [`${en} symptom 1`, `${en} symptom 2`], fr: [`Symptôme ${en} 1`, `Symptôme ${en} 2`] },
  relief: { zh: [`${zh}缓解一`], en: [`${en} relief 1`], fr: [`Soulagement ${en} 1`] },
});

const PHASES: Phases = {
  menstruation: knowledge('经', 'Men', '🩸'),
  follicular: knowledge('卵', 'Fol', '🌱'),
  ovulation: knowledge('排', 'Ovu', '🥚'),
  luteal: knowledge('黄', 'Lut', '🌙'),
};

const STATS: Stats = {
  'avg-cycle-length': 30,
  'avg-period-length': 5.5,
  'cycle-variation': 2,
  'cycle-lengths': [31, 29],
  trend: 'lengthening',
  'trend-diff': 2,
};

const CYCLES: Cycle[] = [
  { id: 3, start: '2026-10-01', end: '2026-10-06', length: 6 },
  { id: 2, start: '2026-08-31', end: '2026-09-03', length: 4 },
  { id: 1, start: '2026-08-02', end: '2026-08-08', length: 7 },
];

/** Records as the server answers them; no sync conflict or duplicate unless given. */
const recordsOf = (cycles: Cycle[], extra: Partial<Records> = {}): Records => ({
  age: 44,
  birth: null,
  cycles,
  conflicts: [],
  duplicates: [],
  ...extra,
});

/** Period length, end included; null while ongoing. */
const lengthOf = (start: string, end: string | null): number | null =>
  end ? Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1 : null;

const phase = (overrides: Partial<CurrentPhase> = {}): CurrentPhase => ({
  phase: 'follicular',
  'cycle-day': 8,
  'days-until-next': 23,
  'next-period-date': '2026-10-31',
  'ovulation-day': 16,
  'avg-cycle-length': 30,
  'menstruation-end': 6,
  'follicular-end': 14,
  'ovulation-end': 18,
  'is-late': false,
  'is-ongoing-period': false,
  'show-ongoing-hint': false,
  ...overrides,
});

const prediction = (n: number, date: string, confidence: YearlyPrediction['confidence']): YearlyPrediction => ({
  date,
  'end-date': addDays(date, 5),
  'predicted-cycle-length': 31,
  confidence,
  'range-min': '2026-10-29',
  'range-max': '2026-11-03',
  'predicted-duration': 6,
  'cycle-number': n,
});

const STAGE: Stage = { stage: 'early', cycles: 2, 'variable-pairs': 1, 'longest-gap': 31, 'since-last': 7 };
const EMPTY_TODAY: TodayInfo = {
  stats: null,
  prediction: null,
  phase: null,
  stage: { stage: 'not-enough', cycles: 0, 'variable-pairs': 0, 'longest-gap': 0, 'since-last': 0 },
  signs: [],
};
const EMPTY_FORECAST: ForecastInfo = { stats: null, predictions: null };

interface Call {
  method: string;
  url: string;
  body: unknown;
}

interface Backend {
  records: Records;
  today: TodayInfo;
  forecast: ForecastInfo;
  settings?: Settings;
  devices?: PairedDevice[];
  invitation?: Invitation | null;
}

const THIS_DEVICE: DeviceInfo = { id: 'a'.repeat(64), name: 'Test phone' };
const LAPTOP: DeviceInfo = { id: 'b'.repeat(64), name: 'Laptop' };
const TABLET: DeviceInfo = { id: 'c'.repeat(64), name: 'Tablet' };
const SETTINGS: Settings = { device: THIS_DEVICE, relays: [], sync: true, 'relay-connected': true, version: '0.1.0', 'last-backup': null };
const CODE = 'YUEYUN1TESTCODE0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** A fake backend: answers by method + URL, records every request. */
function fakeServer(initial: Backend, overrides: Record<string, () => Response | Promise<Response>> = {}) {
  const calls: Call[] = [];
  const state = { settings: SETTINGS, devices: [] as PairedDevice[], invitation: null as Invitation | null, ...initial };
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
  const today = todayLocal();
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    calls.push({ method, url: input, body });
    const key = `${method} ${input}`;
    const override = overrides[key];
    if (override) return override();
    switch (key) {
      case 'GET api/records':
        return json(state.records);
      case 'PUT api/birth':
        state.records = { ...state.records, birth: (body as { birth: string | null }).birth };
        return json(state.records);
      case 'GET api/phases':
        return json(PHASES);
      case `GET api/today?today=${today}`:
        return json(state.today);
      case `GET api/forecast?today=${today}`:
        return json(state.forecast);
      case 'POST api/cycles': {
        const b = body as NewCycle;
        const cycle: Cycle = { id: 9, start: b.start, end: b.end, length: lengthOf(b.start, b.end) };
        // Newest first, as the server keeps them (a back-filled period goes between).
        const cycles = [cycle, ...state.records.cycles].sort((x, y) => (x.start < y.start ? 1 : -1));
        state.records = { ...state.records, cycles };
        return json({ id: 9, records: state.records } satisfies Mutation);
      }
      case 'GET api/settings':
        return json(state.settings);
      case 'PUT api/settings': {
        const b = body as SettingsUpdate;
        state.settings = { ...state.settings, device: { ...state.settings.device, name: b.name }, relays: b.relays };
        return json(state.settings);
      }
      case 'PUT api/settings/last-backup': {
        state.settings = { ...state.settings, 'last-backup': (body as { date: string }).date };
        return json(state.settings);
      }
      case 'GET api/devices':
        return json(state.devices);
      case 'GET api/pairing':
        return json({ invitation: state.invitation });
      case 'POST api/pairing':
        state.invitation = { code: CODE, 'expires-at': Date.now() + 600_000, request: null };
        return json({ invitation: state.invitation });
      case 'DELETE api/pairing':
        state.invitation = null;
        return json({ invitation: null });
      case 'POST api/pairing/answer': {
        const asking = state.invitation?.request;
        if (!asking) return new Response('no device is asking to pair', { status: 404 });
        state.invitation = null;
        if ((body as { accept: boolean }).accept) state.devices = [...state.devices, { ...asking, 'last-seen': null, error: null }];
        return json({ device: asking });
      }
    }
    const unpair = /^DELETE api\/devices\/(\w+)$/.exec(key);
    if (unpair) {
      state.devices = state.devices.filter((d) => d.id !== unpair[1]);
      return json(state.devices);
    }
    const put = /^PUT api\/cycles\/(\d+)$/.exec(key);
    if (put) {
      const id = Number(put[1]);
      const b = body as NewCycle;
      const cycle: Cycle = { id, start: b.start, end: b.end, length: lengthOf(b.start, b.end) };
      state.records = { ...state.records, cycles: state.records.cycles.map((c) => (c.id === id ? cycle : c)) };
      return json({ id, records: state.records } satisfies Mutation);
    }
    const del = /^DELETE api\/cycles\/(\d+)$/.exec(key);
    if (del) {
      const id = Number(del[1]);
      // Deleting one record of a duplicate settles it; the other one is shown.
      const settled = state.records.duplicates.find((d) => d.shown.id === id || d.hidden.id === id);
      const kept = settled && settled.shown.id === id ? settled.hidden : null;
      const cycles = state.records.cycles.filter((c) => c.id !== id);
      if (kept) cycles.push({ id: kept.id, start: kept.start, end: kept.end, length: lengthOf(kept.start, kept.end) });
      const duplicates = state.records.duplicates.filter((d) => d !== settled);
      state.records = { ...state.records, cycles, duplicates };
      return json({ id, records: state.records } satisfies Mutation);
    }
    const settle = /^POST api\/conflicts\/(\d+)\/(keep|take)$/.exec(key);
    if (settle) {
      const id = Number(settle[1]);
      const conflict = state.records.conflicts.find((c) => c.id === id);
      if (!conflict) return new Response(`cycle ${id} has no conflict`, { status: 404 });
      let cycles = state.records.cycles;
      if (settle[2] === 'take') {
        const b = body as TakenVersion;
        const { start, end, deleted } = conflict.other;
        if (b.start !== start || b.end !== end || b.deleted !== deleted) {
          return new Response(`cycle ${id} has no such version`, { status: 400 });
        }
        cycles = cycles.filter((c) => c.id !== id);
        if (!deleted) cycles = [...cycles, { id, start, end, length: lengthOf(start, end) }];
      }
      const conflicts = state.records.conflicts.filter((c) => c !== conflict);
      state.records = { ...state.records, cycles, conflicts };
      return json({ id, records: state.records } satisfies Mutation);
    }
    return new Response('unknown API endpoint', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, state };
}

let wrapper: VueWrapper | null = null;

async function mountApp(): Promise<VueWrapper> {
  wrapper = mount(App, { attachTo: document.body });
  await flushPromises();
  return wrapper;
}

/** Timers under test control; promises (flushPromises) keep running. */
const fakeTimers = () =>
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });

const tabTo = async (w: VueWrapper, tab: string) => {
  await w.get(`[data-tab="${tab}"]`).trigger('click');
  await flushPromises();
};

/** The menu button toggles Settings. */
const toggleSettings = async (w: VueWrapper) => {
  await w.get('[data-test="menu"]').trigger('click');
  await flushPromises();
};

const click = async (w: VueWrapper, test: string) => {
  await w.get(`[data-test="${test}"]`).trigger('click');
  await flushPromises();
};

/** The app's "today", fixed (only the clock: timers stay real). */
const pinToday = (year: number, month: number, day: number) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(year, month - 1, day, 12));
};

/** The Calendar screen opens on its list of records (the tab saved under a former name: still the Calendar). */
const showList = (savedTab = 'calendar') => {
  localStorage.setItem('yueyun.tab', savedTab);
  calendarMode.value = 'list';
};

/** Edit or delete a record through its "more" menu. */
const recordAction = async (w: VueWrapper, id: number, action: 'edit' | 'delete') => {
  await w.get(`[data-test="record"][data-id="${id}"] [data-test="more"]`).trigger('click');
  await flushPromises();
  await w.get(`[data-test="record"][data-id="${id}"] [data-test="record-menu"] [data-test="${action}"]`).trigger('click');
  await flushPromises();
};

beforeEach(() => {
  localStorage.clear();
  setLang('zh');
  showKnowledge.value = true;
  calendarMode.value = 'month';
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('no data', () => {
  it('shows the empty states of the two screens', async () => {
    fakeServer({ records: recordsOf([]), today: EMPTY_TODAY, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    expect(w.get('[data-test="today-empty"]').text()).toContain('还没有周期记录');
    await tabTo(w, 'calendar');
    // The month, nothing filled, no forecast note; today chosen, a period can start on it.
    expect(w.findAll('[data-test="day"]')).toHaveLength(42);
    expect(w.findAll('[data-test="day"]:not([data-state="none"])')).toHaveLength(0);
    expect(w.find('[data-test="calendar-note"]').exists()).toBe(false);
    expect(w.find('[data-test="start-here"]').exists()).toBe(true);
    await w.get('[data-view="list"]').trigger('click');
    expect(w.get('[data-test="records-empty"]').text()).toBe('还没有记录 — 在「日历」上点经期的第一天，选「经期开始」');
    expect(localStorage.getItem('yueyun.tab')).toBe('calendar');
  });

  it('records a first period from Today: the calendar opens on today, 经期开始', async () => {
    const { calls } = fakeServer({ records: recordsOf([]), today: EMPTY_TODAY, forecast: EMPTY_FORECAST });
    calendarMode.value = 'list'; // the month opens even if the list was last shown
    const w = await mountApp();
    expect(w.get('[data-test="today-add"]').text()).toBe('添加记录');
    await w.get('[data-test="today-add"]').trigger('click');
    await flushPromises();
    const today = todayLocal();
    expect(w.get('[data-tab="calendar"]').attributes('aria-current')).toBe('page');
    expect(w.get('[data-view="month"]').attributes('aria-pressed')).toBe('true');
    expect(w.get(`[data-test="day"][data-day="${today}"]`).attributes('aria-pressed')).toBe('true');
    expect(w.find('[data-test="cycle-form"]').exists()).toBe(false);
    expect(w.get('[data-test="start-here"]').text()).toBe('经期开始');
    await click(w, 'start-here');
    expect(calls.find((c) => c.method === 'POST')).toEqual({
      method: 'POST',
      url: 'api/cycles',
      body: { start: today, end: null },
    });
    // Today is the first day of the period going on: only that and 编辑 (删除 is in the list).
    expect(w.get(`[data-test="day"][data-day="${today}"]`).attributes('data-state')).toBe('period');
    const shown = (k: string) => w.find(`[data-test="${k}"]`).exists();
    expect(w.get('[data-test="day-status"]').text()).toBe('经期第 1 天');
    expect(['end-here', 'day-range'].map(shown)).toEqual([false, false]);
    expect(['day-edit', 'day-delete'].map(shown)).toEqual([true, false]);
    await w.get('[data-view="list"]').trigger('click');
    expect(w.findAll('[data-test="record"]')).toHaveLength(1);
    expect(w.get('[data-test="record-range"]').text()).toContain('进行中');
    // Today and the forecast were fetched again after the change.
    expect(calls.filter((c) => c.url.startsWith('api/today?')).length).toBe(2);
  });
});

describe('Sync', () => {
  it('shows records changed on another device', async () => {
    fakeTimers();
    let revision = 'boot-1';
    const { state, calls } = fakeServer(
      { records: recordsOf([]), today: EMPTY_TODAY, forecast: EMPTY_FORECAST },
      { 'GET api/revision': () => new Response(JSON.stringify({ revision })) },
    );
    showList('today');
    const w = await mountApp();
    await tabTo(w, 'calendar');
    expect(w.findAll('[data-test="record"]')).toHaveLength(0);
    const fetches = () => calls.filter((c) => c.url === 'api/records').length;
    const before = fetches();
    await vi.advanceTimersByTimeAsync(FOLLOW_MS);
    await flushPromises();
    expect(fetches()).toBe(before); // same revision, nothing fetched
    state.records = recordsOf(CYCLES);
    revision = 'boot-2';
    await vi.advanceTimersByTimeAsync(FOLLOW_MS);
    await flushPromises();
    expect(w.findAll('[data-test="record"]')).toHaveLength(3);
    w.unmount();
    wrapper = null;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('Today', () => {
  beforeEach(() => pinToday(2026, 10, 20));

  it('shows the phase, the bar and the knowledge', async () => {
    fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    expect(w.get('[data-test="phase-name"]').text()).toBe('卵期');
    expect(w.get('[data-test="cycle-day"]').text()).toBe('8');
    expect(w.get('.phase-day').text()).toBe('周期第 8 天');
    // The countdown first: the number alone, its words around it.
    expect(w.get('[data-test="countdown-label"]').text()).toBe('距下次月经');
    expect(w.get('[data-test="days-until-next"]').text()).toBe('23');
    expect(w.get('.hero-count').text()).toBe('23 天');
    expect(w.get('[data-test="hero"]').classes()).not.toContain('late');
    // The days expected (Today's own date, the average period without a forecast), and how many.
    expect(w.get('[data-test="next-period"]').text()).toBe('10月31日 – 11月5日');
    expect(w.get('[data-test="next-duration"]').text()).toBe('· 约 6 天');
    expect(w.get('.hero-next').text()).toBe('预计 10月31日 – 11月5日 · 约 6 天');
    // The heading: today, without the year (always this year), as big as the other screens' titles.
    expect(w.get('[data-test="today-date"]').text()).toBe('10月20日星期二');
    expect(w.get('[data-test="today-date"]').classes()).toEqual(['screen-title']);
    // The emphasised date: the one style of every screen.
    expect(w.get('[data-test="next-period"]').classes()).toContain('date-strong');
    setLang('en');
    await flushPromises();
    expect(w.get('[data-test="today-date"]').text()).toBe('Tuesday, October 20');
    expect(w.get('.hero-next').text()).toBe('Expected Oct 31 – Nov 5 · about 6 days');
    setLang('fr');
    await flushPromises();
    expect(w.get('[data-test="today-date"]').text()).toBe('mardi 20 octobre');
    expect(w.get('.hero-next').text()).toBe('Prévues 31 oct. – 5 nov. · environ 6 jours');
    setLang('zh');
    await flushPromises();
    // The bar is in the main card, with its legend.
    expect(w.find('[data-test="hero"] [data-test="progress"]').exists()).toBe(true);
    expect(w.findAll('[data-test="legend"] li').map((li) => li.text())).toEqual(['经期', '卵泡期', '排卵', '黄体期']);
    expect(w.get('[data-legend="follicular"]').classes()).toContain('current');
    expect(w.find('[data-test="ongoing-hint"]').exists()).toBe(false);
    expect(w.find('[data-test="late-notice"]').exists()).toBe(false);
    const widths = w.findAll('[data-segment]').map((s) => (s.element as HTMLElement).style.width);
    expect(widths).toEqual(['20%', `${(8 / 30) * 100}%`, `${(4 / 30) * 100}%`, '40%']);
    expect(w.get('[data-segment="follicular"]').attributes('aria-current')).toBe('step');
    expect((w.get('[data-test="marker"]').element as HTMLElement).style.getPropertyValue('--at')).toBe(`${(7.5 / 30) * 100}%`);
    expect(w.findAll('[data-test="symptoms"] ul li').map((item) => item.text())).toEqual(['卵症状一', '卵症状二']);
    expect(w.findAll('[data-test="knowledge"] details').map((d) => d.attributes('data-test'))).toEqual(['hormones', 'symptoms', 'relief']);
    expect(w.get('[data-test="relief"]').text()).toContain('卵缓解一');
    expect(w.get('[data-test="relief"] summary').text()).toBe('小贴士');
    expect(w.get('[data-test="symptoms"] summary').text()).toBe('常见感受');
    expect(w.get('[data-test="hormones"]').text()).toContain('卵激素');
  });

  it('takes the expected length from the forecast, the start from Today', async () => {
    const first = { ...prediction(1, '2026-11-01', 'high'), 'predicted-duration': 4, 'end-date': '2026-11-04' };
    fakeServer({
      records: recordsOf(CYCLES),
      today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] },
      forecast: { stats: STATS, predictions: [first] },
    });
    const w = await mountApp();
    // The forecast's first period starts a day later: Today keeps its own date.
    expect(w.get('.hero-next').text()).toBe('预计 10月31日 – 11月3日 · 约 4 天');
    // Over new year: the end's year is written.
    w.unmount();
    wrapper = null;
    fakeServer({
      records: recordsOf(CYCLES),
      today: { stats: STATS, prediction: null, phase: phase({ 'next-period-date': '2026-12-29' }), stage: STAGE, signs: [] },
      forecast: EMPTY_FORECAST,
    });
    const again = await mountApp();
    expect(again.get('[data-test="next-period"]').text()).toBe('12月29日 – 2027年1月3日');
  });

  it('folds the knowledge cards on every visit', async () => {
    fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST });
    const folds = ['hormones', 'symptoms', 'relief'];
    const isOpen = (w: VueWrapper, name: string) => (w.get(`[data-test="${name}"]`).element as HTMLDetailsElement).open;
    const w = await mountApp();
    expect(folds.map((name) => isOpen(w, name))).toEqual([false, false, false]);
    await w.get('[data-test="symptoms"] summary').trigger('click');
    expect(folds.map((name) => isOpen(w, name))).toEqual([false, true, false]);
    w.unmount();
    const again = await mountApp();
    expect(folds.map((name) => isOpen(again, name))).toEqual([false, false, false]);
  });

  it('tells the stage of the transition, and why when tapped', async () => {
    fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    const stage = w.get('[data-test="stage"]');
    expect(stage.attributes('data-stage')).toBe('early');
    expect(stage.get('summary').text()).toBe('围绝经期早期');
    expect(stage.classes()).toContain('card'); // its own folded card, like the ones below
    expect((stage.element as HTMLDetailsElement).open).toBe(false);
    await stage.get('summary').trigger('click');
    expect((stage.element as HTMLDetailsElement).open).toBe(true);
    expect(w.get('[data-test="stage-why"]').text()).toContain('最近 2 个周期里，相邻两个周期长度相差 7 天以上的情况有 1 次');
    expect(stage.text()).toContain('仅供参考，不是诊断。');
  });

  it('shows no stage card until the records show a change', async () => {
    for (const stage of ['no-change', 'not-enough'] as const) {
      fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: { ...STAGE, stage }, signs: [] }, forecast: EMPTY_FORECAST });
      const w = await mountApp();
      expect(w.find('[data-test="phase-name"]').exists()).toBe(true);
      expect(w.find('[data-test="stage"]').exists(), stage).toBe(false);
      expect(w.text()).not.toContain('围绝经期');
      w.unmount();
      wrapper = null;
    }
  });

  it('hides the phase knowledge when turned off in Settings, and remembers it', async () => {
    fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    const cards = ['hormones', 'symptoms', 'relief'];
    for (const c of cards) expect(w.find(`[data-test="${c}"]`).exists(), c).toBe(true);
    await toggleSettings(w);
    const box = w.get('[data-test="knowledge-switch"]');
    expect((box.element as HTMLInputElement).checked).toBe(true);
    expect(w.get('[data-test="knowledge-setting"]').text()).toContain('周期知识');
    await box.setValue(false);
    await flushPromises();
    expect(localStorage.getItem('yueyun.knowledge')).toBe('off');
    await toggleSettings(w);
    for (const c of cards) expect(w.find(`[data-test="${c}"]`).exists(), c).toBe(false);
    // The rest of Today stays: the figures, the bar, the stage.
    expect(w.find('[data-test="cycle-day"]').exists()).toBe(true);
    expect(w.find('[data-test="progress"]').exists()).toBe(true);
    expect(w.find('[data-test="stage"]').exists()).toBe(true);
  });

  it('shows no doctor card when the records show nothing worth it', async () => {
    fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    expect(w.find('[data-test="signs"]').exists()).toBe(false);
  });

  it('tells what is worth a doctor, and why when tapped', async () => {
    const signs: Sign[] = [
      { sign: 'frequent-periods', days: 18 },
      { sign: 'long-bleeding', days: 10 },
    ];
    fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs }, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    const card = w.get('[data-test="signs"]');
    expect((card.element as HTMLDetailsElement).open).toBe(false);
    expect(card.get('summary h3').text()).toBe('建议咨询医生');
    expect(card.findAll('.sign').map((p) => p.text())).toEqual([
      '最近一个周期只有 18 天（短于 21 天）。',
      '最近一次月经持续了 10 天（超过 7 天）。',
    ]);
    // Above the stage card.
    const cards = w.findAll('details').map((d) => d.attributes('data-test'));
    expect(cards.indexOf('signs')).toBe(cards.indexOf('stage') - 1);
    await card.get('summary').trigger('click');
    expect((card.element as HTMLDetailsElement).open).toBe(true);
    expect(card.text()).toContain('性生活后出血');
    expect(card.text()).toContain('仅供参考，不是诊断。');
    expect(w.find('[data-test="signs-urgent"]').exists()).toBe(false);
  });

  it('urges a doctor for bleeding after menopause', async () => {
    const signs: Sign[] = [{ sign: 'bleeding-after-menopause', days: 400 }];
    fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs }, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    expect(w.get('[data-test="signs"] .sign').text()).toBe('已经 400 天（12 个月以上）没有月经，现在又出血了。');
    expect(w.get('[data-test="signs-urgent"]').text()).toBe('绝经后又出血，一定要尽快就医。');
  });

  it('adds the age to the stage, and a doctor hint when young', async () => {
    const year = Number(todayLocal().slice(0, 4));
    const today = { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] };
    fakeServer({ records: recordsOf(CYCLES, { birth: `${year - 45}-01-01` }), today, forecast: EMPTY_FORECAST });
    let w = await mountApp();
    expect(w.get('[data-test="stage-age"]').text()).toBe('你今年 45 岁。围绝经期通常在 40 多岁开始。');
    expect(w.find('[data-test="stage-young"]').exists()).toBe(false);
    w.unmount();
    wrapper = null;
    fakeServer({ records: recordsOf(CYCLES, { birth: `${year - 36}-01-01` }), today, forecast: EMPTY_FORECAST });
    w = await mountApp();
    expect(w.get('[data-test="stage-young"]').text()).toContain('建议咨询医生');
    w.unmount();
    wrapper = null;
    fakeServer({ records: recordsOf(CYCLES), today, forecast: EMPTY_FORECAST });
    w = await mountApp();
    expect(w.find('[data-test="stage-age"]').exists()).toBe(false);
  });

  it('shows the ongoing-period hint', async () => {
    const p = phase({ phase: 'menstruation', 'cycle-day': 2, 'is-ongoing-period': true, 'show-ongoing-hint': true });
    fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: p, stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    expect(w.get('[data-test="ongoing-hint"]').text()).toContain('经期进行中');
    expect(w.get('[data-phase]').attributes('data-phase')).toBe('menstruation');
  });

  it('shows a late period', async () => {
    const p = phase({ phase: 'luteal', 'cycle-day': 34, 'days-until-next': -4, 'is-late': true });
    fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: p, stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    // The days late, never a negative number, under a "late" label.
    expect(w.get('[data-test="days-until-next"]').text()).toBe('4');
    expect(w.get('[data-test="countdown-label"]').text()).toBe('月经已推迟');
    expect(w.get('[data-test="hero"]').classes()).toContain('late');
    // The day it was expected: no longer "expected", but "was due".
    expect(w.get('.hero-next').text()).toBe('原定开始 10月31日');
    expect(w.get('[data-test="late-notice"]').text()).toBe('月经已推迟 4 天，如持续推迟建议关注');
    expect((w.get('[data-test="marker"]').element as HTMLElement).style.getPropertyValue('--at')).toBe('100%');
    setLang('en');
    await flushPromises();
    expect(w.get('[data-test="late-notice"]').text()).toContain('4 days late');
    expect(w.get('[data-test="countdown-label"]').text()).toBe('Period late by');
    expect(w.get('.hero-count').text()).toBe('4 days');
    expect(w.get('[data-test="phase-name"]').text()).toBe('Lut phase');
    expect(w.get('.phase-day').text()).toBe('Cycle day 34');
    expect(w.get('.hero-next').text()).toBe('Was due on Oct 31');
    setLang('fr');
    await flushPromises();
    expect(w.get('.hero-next').text()).toBe('Attendues le 31 oct.');
  });

  it('shows the server message when a request fails', async () => {
    fakeServer(
      { records: recordsOf(CYCLES), today: EMPTY_TODAY, forecast: EMPTY_FORECAST },
      { [`GET api/today?today=${todayLocal()}`]: () => new Response('invalid today "x": expected YYYY-MM-DD', { status: 400 }) },
    );
    const w = await mountApp();
    expect(w.get('[role="alert"]').text()).toContain('invalid today "x": expected YYYY-MM-DD');
  });
});

describe('Records', () => {
  it('lists the latest 12 periods, then more on demand, lengths from the whole history', async () => {
    const many: Cycle[] = Array.from({ length: 26 }, (_, k) => {
      const start = new Date(2026, 9, 1 - 30 * k);
      const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const end = new Date(start);
      end.setDate(end.getDate() + 4);
      return { id: 100 - k, start: day(start), end: day(end), length: 5 };
    });
    const lengths = Array.from({ length: 25 }, (_, k) => 20 + k);
    fakeServer({ records: recordsOf(many), today: { stats: { ...STATS, 'cycle-lengths': lengths }, prediction: null, phase: phase(), stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST });
    showList('records');
    const w = await mountApp();
    expect(w.findAll('[data-test="record"]')).toHaveLength(12);
    expect(w.get('[data-test="show-earlier"]').text()).toBe('显示更早的记录（还有 14 条）');
    await w.get('[data-test="show-earlier"]').trigger('click');
    const records = w.findAll('[data-test="record"]');
    expect(records).toHaveLength(24);
    expect(records[23].get('[data-test="record-meta"]').text()).toContain('周期 43 天');
    await w.get('[data-test="show-earlier"]').trigger('click');
    expect(w.findAll('[data-test="record"]')).toHaveLength(26);
    expect(w.find('[data-test="show-earlier"]').exists()).toBe(false);
  });

  it('lists records with lengths, no add button, and deletes after confirmation', async () => {
    const { calls } = fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST });
    showList('records');
    const w = await mountApp();
    const rows = w.findAll('[data-test="record"]');
    expect(rows).toHaveLength(3);
    expect(rows[0].get('[data-test="record-range"]').text()).toBe('10月1日 – 10月6日');
    expect(rows[0].get('[data-test="record-meta"]').text()).toBe('经期 6 天 · 周期 31 天');
    expect(rows[2].get('[data-test="record-meta"]').text()).toBe('经期 7 天');
    // Neutral: no "short / normal / long" verdict on a period.
    expect(w.find('[data-test="length-class"]').exists()).toBe(false);
    expect(w.findAll('[data-test="records"] .pill')).toHaveLength(0);

    // Periods are recorded on the month (经期开始 / 经期结束): no add button here.
    expect(w.find('[data-test="add"]').exists()).toBe(false);
    expect(w.find('.fab').exists()).toBe(false);

    // Delete is in the row's "more" menu.
    expect(rows[1].find('[data-test="delete"]').exists()).toBe(false);
    await recordAction(w, 2, 'delete');
    expect(w.find('[data-test="record-menu"]').exists()).toBe(false);
    // The confirm names the period, a whole one.
    expect(w.get('[role="alertdialog"]').text()).toContain('确定要删除 2026年8月31日 - 2026年9月3日 这次经期吗？');
    await w.get('.confirm-ok').trigger('click');
    await flushPromises();
    expect(calls.some((c) => c.method === 'DELETE' && c.url === 'api/cycles/2')).toBe(true);
    expect(w.findAll('[data-test="record"]')).toHaveLength(2);
    expect(w.find('[role="alertdialog"]').exists()).toBe(false);
  });

  it('shows the server refusal inside the form after a translated label', async () => {
    fakeServer(
      { records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST },
      { 'PUT api/cycles/3': () => new Response('cycle 7: something the server refuses', { status: 400 }) },
    );
    showList('records');
    const w = await mountApp();
    await recordAction(w, 3, 'edit');
    await w.get('[data-test="end"]').setValue('');
    await w.get('[data-test="cycle-form"]').trigger('submit');
    await flushPromises();
    expect(w.get('[data-test="form-error"]').text()).toBe('保存失败：cycle 7: something the server refuses');
    expect(w.find('[data-test="cycle-form"]').exists()).toBe(true);
    setLang('en');
    await flushPromises();
    expect(w.get('[data-test="form-error"]').text()).toBe('Could not save: cycle 7: something the server refuses');
  });
});

describe('Records by year', () => {
  const ACROSS: Cycle[] = [
    { id: 5, start: '2027-01-26', end: '2027-01-30', length: 5 },
    { id: 4, start: '2026-12-29', end: '2027-01-02', length: 5 }, // over new year
    ...CYCLES,
  ];
  const today = (lengths: number[]): TodayInfo => ({
    stats: { ...STATS, 'cycle-lengths': lengths },
    prediction: null,
    phase: phase(),
    stage: STAGE,
    signs: [],
  });

  it('groups the periods under the year they start, an end in another year keeps its year', async () => {
    fakeServer({ records: recordsOf(ACROSS), today: today([28, 94, 31, 29]), forecast: EMPTY_FORECAST });
    showList('records');
    const w = await mountApp();
    const years = w.findAll('[data-test="year"]');
    expect(years.map((y) => y.get('[data-test="year-head"]').text())).toEqual(['2027', '2026']);
    expect(years[0].findAll('[data-test="record"]').map((r) => r.attributes('data-id'))).toEqual(['5']);
    expect(years[1].findAll('[data-test="record"]').map((r) => r.attributes('data-id'))).toEqual(['4', '3', '2', '1']);
    const range = (id: number) => w.get(`[data-test="record"][data-id="${id}"] [data-test="record-range"]`).text();
    const meta = (id: number) => w.get(`[data-test="record"][data-id="${id}"] [data-test="record-meta"]`).text();
    expect(range(5)).toBe('1月26日 – 1月30日');
    expect(range(4)).toBe('12月29日 – 2027年1月2日');
    expect(range(3)).toBe('10月1日 – 10月6日');
    // Cycle lengths stay aligned with the whole list across the groups.
    expect(meta(5)).toBe('经期 5 天 · 周期 28 天');
    expect(meta(4)).toBe('经期 5 天 · 周期 94 天');
    expect(meta(3)).toBe('经期 6 天 · 周期 31 天');
    expect(meta(1)).toBe('经期 7 天');
    setLang('en');
    await flushPromises();
    expect(range(4)).toBe('Dec 29 – Jan 2, 2027');
    expect(range(5)).toBe('Jan 26 – Jan 30');
    setLang('fr');
    await flushPromises();
    expect(range(4)).toBe('29 déc. – 2 janv. 2027');
    expect(meta(4)).toBe('Règles 5 jours · Cycle 94 jours');
  });

  it('keeps the year groups while paging', async () => {
    // A period every 30 days from 2026-10-01 back: 2026, 2025, 2024.
    const many: Cycle[] = Array.from({ length: 26 }, (_, k) => {
      const start = new Date(2026, 9, 1 - 30 * k);
      const end = new Date(start);
      end.setDate(end.getDate() + 4);
      return { id: 100 - k, start: todayLocal(start), end: todayLocal(end), length: 5 };
    });
    fakeServer({ records: recordsOf(many), today: today(Array.from({ length: 25 }, () => 30)), forecast: EMPTY_FORECAST });
    showList('records');
    const w = await mountApp();
    const heads = () => w.findAll('[data-test="year-head"]').map((h) => h.text());
    expect(heads()).toEqual(['2026', '2025']);
    expect(w.findAll('[data-test="year"]')[0].findAll('[data-test="record"]')).toHaveLength(10);
    await click(w, 'show-earlier');
    await click(w, 'show-earlier');
    expect(heads()).toEqual(['2026', '2025', '2024']);
    expect(w.findAll('[data-test="record"]')).toHaveLength(26);
  });

  it('opens one "more" menu at a time, closed by Escape, a tap outside or a choice', async () => {
    const ongoing: Cycle = { id: 8, start: '2026-10-30', end: null, length: null };
    fakeServer({ records: recordsOf([ongoing, ...CYCLES]), today: today([29, 31, 29]), forecast: EMPTY_FORECAST });
    showList('records');
    const w = await mountApp();
    const more = (id: number) => w.get(`[data-test="record"][data-id="${id}"] [data-test="more"]`);
    const menus = () => w.findAll('[data-test="record-menu"]');

    // The ongoing period keeps its main action on the row, and has a menu too.
    expect(w.get('[data-test="record"][data-id="8"] [data-test="add-end"]').text()).toBe('补填结束日期');
    expect(w.find('[data-test="record"][data-id="8"] [data-test="more"]').exists()).toBe(true);

    const button = more(3);
    expect(button.attributes('aria-label')).toBe('2026年10月1日 - 2026年10月6日 的更多操作');
    expect(button.attributes('aria-haspopup')).toBe('menu');
    expect(button.attributes('aria-expanded')).toBe('false');
    expect(menus()).toHaveLength(0);
    await button.trigger('click');
    await flushPromises();
    expect(button.attributes('aria-expanded')).toBe('true');
    const menu = w.get('[data-test="record"][data-id="3"] [data-test="record-menu"]');
    expect(menu.attributes('role')).toBe('menu');
    expect(button.attributes('aria-controls')).toBe(menu.attributes('id'));
    const items = menu.findAll('[role="menuitem"]');
    expect(items.map((i) => i.text())).toEqual(['编辑', '删除']);
    expect(document.activeElement).toBe(items[0].element);
    await menu.trigger('keydown', { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1].element);
    // A tap inside the menu leaves it open.
    items[0].element.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await flushPromises();
    expect(menus()).toHaveLength(1);

    // Another row's menu replaces it (the tap outside closes the first).
    more(2).element.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await more(2).trigger('click');
    await flushPromises();
    expect(menus()).toHaveLength(1);
    expect(button.attributes('aria-expanded')).toBe('false');
    expect(more(2).attributes('aria-expanded')).toBe('true');

    // Escape closes it and gives the focus back to its button.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    expect(menus()).toHaveLength(0);
    expect(document.activeElement).toBe(more(2).element);

    // A tap anywhere else closes it.
    await more(2).trigger('click');
    await flushPromises();
    expect(menus()).toHaveLength(1);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await flushPromises();
    expect(menus()).toHaveLength(0);

    // The button again closes it too.
    await more(2).trigger('click');
    await more(2).trigger('click');
    await flushPromises();
    expect(menus()).toHaveLength(0);

    // A choice closes it and does it: editing the record.
    await recordAction(w, 2, 'edit');
    expect(menus()).toHaveLength(0);
    expect((w.get('[data-test="start"]').element as HTMLInputElement).value).toBe('2026-08-31');
    expect(w.get('.sheet h2').text()).toBe('修改周期记录');
    setLang('en');
    await flushPromises();
    expect(more(3).attributes('aria-label')).toBe('More actions for Oct 1, 2026 - Oct 6, 2026');
  });
});

describe('Sync decisions on Records', () => {
  const HOUR = 3_600_000;
  const version = (start: string, end: string | null, extra: Partial<RecordVersion> = {}): RecordVersion => ({
    start,
    end,
    deleted: false,
    at: Date.now() - 3 * HOUR,
    by: 'Laptop',
    ...extra,
  });
  const conflict = (current: RecordVersion, other: RecordVersion): Conflict => ({ id: 3, current, other });

  async function openRecords(records: Records, overrides: Record<string, () => Response | Promise<Response>> = {}) {
    const server = fakeServer({ records, today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST }, overrides);
    showList('records');
    const w = await mountApp();
    return { w, ...server };
  }
  const posts = (calls: Call[]) => calls.filter((c) => c.method === 'POST');
  const deletes = (calls: Call[]) => calls.filter((c) => c.method === 'DELETE').map((c) => c.url);
  const texts = (w: VueWrapper, test: string) => w.findAll(`[data-test="${test}"]`).map((e) => e.text());

  it('shows no card without conflict or duplicate', async () => {
    const { w } = await openRecords(recordsOf(CYCLES));
    expect(w.findAll('[data-test="record"]')).toHaveLength(3);
    expect(w.find('[data-test="decisions"]').exists()).toBe(false);
  });

  it('shows both versions of a conflict, and keeps the current one', async () => {
    const records = recordsOf(CYCLES, {
      conflicts: [conflict(version('2026-10-01', '2026-10-06'), version('2026-10-01', '2026-10-08', { at: null, by: null }))],
    });
    const { w, calls } = await openRecords(records);
    const card = w.get('[data-test="decisions"]');
    expect(card.text()).toContain('需要你确认');
    expect(card.text()).toContain('两台设备在同步前改了同一条记录，请选择保留哪个版本');
    const item = w.get('[data-test="conflict"]');
    expect(item.text()).toContain('这条记录在两台设备上不一样');
    expect(item.findAll('.pill').map((p) => p.text())).toEqual(['现在的', '另一个']);
    expect(texts(w, 'version-range')).toEqual(['2026年10月1日 - 2026年10月6日', '2026年10月1日 - 2026年10月8日']);
    expect(texts(w, 'version-by')).toEqual(['Laptop，3小时前', '另一台设备']);
    expect(w.find('[data-test="version-deleted"]').exists()).toBe(false);
    expect(item.get('[data-test="keep-current"]').text()).toBe('保留现在的');
    expect(item.get('[data-test="take-other"]').text()).toBe('改用另一个');
    setLang('en');
    await flushPromises();
    expect(w.get('[data-test="decisions"]').text()).toContain('Needs your decision');
    expect(texts(w, 'version-by')).toEqual(['Laptop, 3 hours ago', 'another device']);
    expect(w.get('[data-test="keep-current"]').text()).toBe('Keep current');
    expect(w.get('[data-test="take-other"]').text()).toBe('Use the other');

    const todayLoads = calls.filter((c) => c.url.startsWith('api/today?')).length;
    await click(w, 'keep-current');
    expect(posts(calls)).toEqual([{ method: 'POST', url: 'api/conflicts/3/keep', body: undefined }]);
    expect(w.find('[data-test="decisions"]').exists()).toBe(false);
    expect(w.get('[data-test="record"][data-id="3"] [data-test="record-range"]').text()).toBe('Oct 1 – Oct 6');
    expect(calls.filter((c) => c.url.startsWith('api/today?')).length).toBe(todayLoads + 1);
  });

  it('uses the other version: sends it back exactly', async () => {
    const records = recordsOf(CYCLES, {
      conflicts: [conflict(version('2026-10-01', '2026-10-06'), version('2026-10-02', null, { by: 'Tablet' }))],
    });
    const { w, calls } = await openRecords(records);
    expect(texts(w, 'version-range')[1]).toBe('2026年10月2日 - 进行中');
    await click(w, 'take-other');
    expect(posts(calls)).toEqual([
      { method: 'POST', url: 'api/conflicts/3/take', body: { start: '2026-10-02', end: null, deleted: false } },
    ]);
    expect(w.find('[data-test="decisions"]').exists()).toBe(false);
    expect(w.get('[data-test="record"][data-id="3"] [data-test="record-range"]').text()).toBe('10月2日 – 进行中');
  });

  it('says when a version is a deletion', async () => {
    const records = recordsOf(
      CYCLES.filter((c) => c.id !== 3),
      { conflicts: [conflict(version('2026-10-01', '2026-10-06', { deleted: true }), version('2026-10-01', '2026-10-07'))] },
    );
    const { w, calls } = await openRecords(records);
    const versions = w.findAll('[data-test="version"]');
    expect(versions[0].get('[data-test="version-deleted"]').text()).toBe('已删除');
    expect(versions[0].classes()).toContain('deleted');
    expect(versions[1].find('[data-test="version-deleted"]').exists()).toBe(false);
    expect(w.findAll('[data-test="record"]')).toHaveLength(2);
    setLang('en');
    await flushPromises();
    expect(versions[0].get('[data-test="version-deleted"]').text()).toBe('Deleted');

    await click(w, 'take-other');
    expect(posts(calls).map((c) => c.body)).toEqual([{ start: '2026-10-01', end: '2026-10-07', deleted: false }]);
    expect(w.findAll('[data-test="record"]')).toHaveLength(3);
    expect(w.find('[data-test="decisions"]').exists()).toBe(false);
  });

  it('settles a duplicate by deleting the record not kept', async () => {
    const duplicate: Duplicate = {
      shown: { id: 3, ...version('2026-10-01', '2026-10-06') },
      hidden: { id: 7, ...version('2026-10-01', '2026-10-05', { by: 'Tablet' }) },
    };
    const keepShown = await openRecords(recordsOf(CYCLES, { duplicates: [duplicate] }));
    const item = keepShown.w.get('[data-test="duplicate"]');
    expect(item.text()).toContain('同一次经期记录了两次');
    expect(item.findAll('.pill').map((p) => p.text())).toEqual(['显示的', '另一条']);
    expect(texts(keepShown.w, 'version-by')).toEqual(['Laptop，3小时前', 'Tablet，3小时前']);
    expect(item.get('[data-test="keep-shown"]').text()).toBe('保留显示的');
    expect(item.get('[data-test="keep-hidden"]').text()).toBe('保留另一条');
    await click(keepShown.w, 'keep-shown');
    expect(deletes(keepShown.calls)).toEqual(['api/cycles/7']);
    expect(keepShown.w.find('[data-test="decisions"]').exists()).toBe(false);
    expect(keepShown.w.findAll('[data-test="record"]').map((r) => r.attributes('data-id'))).toEqual(['3', '2', '1']);
    keepShown.w.unmount();
    wrapper = null;

    const keepHidden = await openRecords(recordsOf(CYCLES, { duplicates: [duplicate] }));
    await click(keepHidden.w, 'keep-hidden');
    expect(deletes(keepHidden.calls)).toEqual(['api/cycles/3']);
    expect(keepHidden.w.find('[data-test="decisions"]').exists()).toBe(false);
    expect(keepHidden.w.findAll('[data-test="record"]').map((r) => r.attributes('data-id'))).toContain('7');
  });

  it('locks the item while its request runs and shows the refusal inside it', async () => {
    let answer: () => Response | Promise<Response> = () => new Response('');
    const records = recordsOf(CYCLES, { conflicts: [conflict(version('2026-10-01', '2026-10-06'), version('2026-10-01', '2026-10-08'))] });
    const { w } = await openRecords(records, { 'POST api/conflicts/3/keep': () => answer() });
    let release: (r: Response) => void = () => undefined;
    answer = () => new Promise<Response>((resolve) => (release = resolve));
    await click(w, 'keep-current');
    expect(w.get('[data-test="keep-current"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-test="take-other"]').attributes('disabled')).toBeDefined();
    release(new Response('cycle 3 has no conflict', { status: 404 }));
    await flushPromises();
    const error = w.get('[data-test="conflict"] [role="alert"]');
    expect(error.text()).toBe('cycle 3 has no conflict');
    expect(w.get('[data-test="keep-current"]').attributes('disabled')).toBeUndefined();
    expect(w.find('[data-test="decisions"]').exists()).toBe(true);
  });
});

describe('Form validation (nothing is sent)', () => {
  const writes = (calls: Call[]) => calls.filter((c) => c.method === 'POST' || c.method === 'PUT');

  async function openForm(edit = 3) {
    const server = fakeServer({ records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST });
    showList('records');
    const w = await mountApp();
    await recordAction(w, edit, 'edit');
    expect(w.get('.sheet h2').text()).toBe('修改周期记录');
    expect(w.get('[data-test="save"]').text()).toBe('保存修改');
    // A finished period: no hint under the end date (only an open one has one).
    expect(w.find('[data-test="end-hint"]').exists()).toBe(false);
    return { w, calls: server.calls };
  }

  const submit = async (w: VueWrapper) => {
    await w.get('[data-test="cycle-form"]').trigger('submit');
    await flushPromises();
  };

  it('requires a start date', async () => {
    const { w, calls } = await openForm();
    await w.get('[data-test="start"]').setValue('');
    expect(w.get('[data-test="save"]').attributes('disabled')).toBeUndefined();
    await submit(w);
    expect(w.get('[data-test="form-error"]').text()).toBe('请填写开始日期');
    expect(writes(calls)).toEqual([]);
    setLang('en');
    await flushPromises();
    expect(w.get('[data-test="form-error"]').text()).toBe('Please enter the start date');
  });

  it('refuses an end date before the start date', async () => {
    const { w, calls } = await openForm();
    await w.get('[data-test="start"]').setValue('2030-11-05');
    await w.get('[data-test="end"]').setValue('2030-11-01');
    await submit(w);
    expect(w.get('[data-test="form-error"]').text()).toBe('结束日期不能早于开始日期');
    expect(writes(calls)).toEqual([]);
    // Same-day start and end is a one-day period: accepted.
    await w.get('[data-test="end"]').setValue('2030-11-05');
    expect(w.find('[data-test="form-error"]').exists()).toBe(false);
    await submit(w);
    expect(writes(calls)).toEqual([{ method: 'PUT', url: 'api/cycles/3', body: { start: '2030-11-05', end: '2030-11-05' } }]);
  });

  it('refuses a start date another record already has, but not the edited one', async () => {
    const { w, calls } = await openForm(3);
    await w.get('[data-test="start"]').setValue('2026-08-31');
    await w.get('[data-test="end"]').setValue('');
    await submit(w);
    expect(w.get('[data-test="form-error"]').text()).toBe('已有一条开始日期为 2026年8月31日 的记录');
    setLang('en');
    await flushPromises();
    expect(w.get('[data-test="form-error"]').text()).toBe('Another record already starts on Aug 31, 2026');
    expect(writes(calls)).toEqual([]);
    await w.get('[aria-label="Close"]').trigger('click');

    // Editing record 2 (from its menu) keeps its own start date.
    await recordAction(w, 2, 'edit');
    expect((w.get('[data-test="start"]').element as HTMLInputElement).value).toBe('2026-08-31');
    await w.get('[data-test="end"]').setValue('2026-09-04');
    await submit(w);
    expect(writes(calls)).toEqual([{ method: 'PUT', url: 'api/cycles/2', body: { start: '2026-08-31', end: '2026-09-04' } }]);
    expect(w.find('[data-test="cycle-form"]').exists()).toBe(false);

    // ...but cannot take another record's.
    await recordAction(w, 2, 'edit');
    await w.get('[data-test="start"]').setValue('2026-10-01');
    await w.get('[data-test="end"]').setValue('');
    await submit(w);
    expect(w.get('[data-test="form-error"]').text()).toBe('Another record already starts on Oct 1, 2026');
    expect(writes(calls)).toHaveLength(1);
  });
});

describe('Calendar', () => {
  beforeEach(() => pinToday(2026, 11, 25)); // a Wednesday

  const CAL_CYCLES: Cycle[] = [
    { id: 3, start: '2026-10-28', end: '2026-11-01', length: 5 }, // over a month end
    { id: 2, start: '2026-09-29', end: '2026-10-03', length: 5 },
    { id: 1, start: '2026-08-31', end: '2026-09-04', length: 5 },
  ];
  const CAL_STATS: Stats = { ...STATS, 'cycle-lengths': [29, 29] };
  const NEXT: YearlyPrediction = {
    'cycle-number': 1,
    date: '2026-11-28',
    'end-date': '2026-12-02',
    'predicted-duration': 5,
    'predicted-cycle-length': 31,
    confidence: 'high',
    'range-min': '2026-11-26',
    'range-max': '2026-11-30',
  };
  const AFTER: YearlyPrediction = {
    'cycle-number': 2,
    date: '2026-12-29',
    'end-date': '2027-01-02',
    'predicted-duration': 5,
    'predicted-cycle-length': 31,
    confidence: 'medium',
    'range-min': '2026-12-25',
    'range-max': '2027-01-02',
  };

  async function openCalendar(overrides: Record<string, () => Response | Promise<Response>> = {}, predictions = [NEXT, AFTER]) {
    const server = fakeServer(
      {
        records: recordsOf(CAL_CYCLES),
        today: { stats: CAL_STATS, prediction: null, phase: phase({ 'next-period-date': '2026-11-27' }), stage: STAGE, signs: [] },
        forecast: { stats: CAL_STATS, predictions },
      },
      overrides,
    );
    localStorage.setItem('yueyun.tab', 'calendar');
    const w = await mountApp();
    return { w, ...server };
  }

  const cell = (w: VueWrapper, day: string) => w.get(`[data-test="day"][data-day="${day}"]`);
  const pickDay = async (w: VueWrapper, day: string) => {
    await cell(w, day).trigger('click');
    await flushPromises();
  };
  const stateOf = (w: VueWrapper, day: string) => cell(w, day).attributes('data-state');
  const monthName = (w: VueWrapper) => w.get('[data-test="month-name"]').text();
  const panel = (w: VueWrapper, test: string) => w.get(`[data-test="day-panel"] [data-test="${test}"]`).text();
  const has = (w: VueWrapper, test: string) => w.find(`[data-test="${test}"]`).exists();
  const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET');

  /** A finger moving on the days from `from` to `to` (jsdom has no PointerEvent: a mouse one). */
  async function swipe(w: VueWrapper, from: [number, number], to: [number, number]) {
    const grid = w.get('[data-test="grid"]').element;
    grid.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: from[0], clientY: from[1] }));
    grid.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: to[0], clientY: to[1] }));
    await flushPromises();
  }

  it('opens in place of the former Records and Forecast screens', async () => {
    for (const former of ['records', 'forecast']) {
      fakeServer({ records: recordsOf([]), today: EMPTY_TODAY, forecast: EMPTY_FORECAST });
      localStorage.setItem('yueyun.tab', former);
      const w = await mountApp();
      expect(w.findAll('.tabs .tab').map((b) => b.attributes('data-tab'))).toEqual(['today', 'calendar']);
      expect(w.findAll('.tabs .tab').map((b) => b.text())).toEqual(['今日', '日历']);
      expect(w.get('[data-tab="calendar"]').attributes('aria-current')).toBe('page');
      expect(w.get('[data-view="month"]').attributes('aria-pressed')).toBe('true');
      expect(localStorage.getItem('yueyun.tab')).toBe('calendar');
      w.unmount();
      wrapper = null;
    }
  });

  it('shows the month filled from the records and the forecast, today chosen', async () => {
    const { w } = await openCalendar();
    expect(monthName(w)).toBe('2026年11月');
    expect(w.findAll('[data-test="weekdays"] li').map((d) => d.text())).toEqual(['一', '二', '三', '四', '五', '六', '日']);
    const days = w.findAll('[data-test="day"]');
    expect(days).toHaveLength(42);
    expect(days[0].attributes('data-day')).toBe('2026-10-26'); // Monday first
    expect(days[41].attributes('data-day')).toBe('2026-12-06');
    // The recorded period over the month end, faint where it is October's.
    expect(['2026-10-27', '2026-10-28', '2026-10-31', '2026-11-01', '2026-11-02'].map((d) => stateOf(w, d))).toEqual([
      'none',
      'period',
      'period',
      'period',
      'none',
    ]);
    expect(cell(w, '2026-10-28').classes()).toContain('outside');
    expect(cell(w, '2026-11-01').classes()).not.toContain('outside');
    // Predicted and possible days from the forecast.
    expect(['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((d) => stateOf(w, d))).toEqual([
      'none',
      'possible',
      'possible',
      'predicted',
      'predicted',
      'possible',
      'possible',
      'none',
    ]);
    // Every day its own tile, filled by its own state: nothing joins days.
    expect(w.findAll('[data-test="day"]').filter((d) => /join/.test(d.classes().join(' ')))).toHaveLength(0);
    // Today: its own mark, and chosen.
    expect(cell(w, '2026-11-25').attributes('aria-current')).toBe('date');
    expect(cell(w, '2026-11-25').attributes('aria-pressed')).toBe('true');
    expect(w.findAll('[data-test="day"][aria-pressed="true"]')).toHaveLength(1);
    expect(cell(w, '2026-11-28').attributes('aria-label')).toBe('2026年11月28日星期六 · 预计经期');
    // The legend: the three fills, then the confidence dots said once.
    expect(w.findAll('[data-test="calendar-legend"] li').map((li) => li.text())).toEqual(['实际经期', '预计经期', '可能范围', '可信度']);
    expect(w.findAll('[data-legend="confidence"] .gauge-dot')).toHaveLength(3);
    // The disclaimer is told where a prediction is, not under the whole month.
    expect(has(w, 'calendar-note')).toBe(false);
    // The chosen day under the month: today, a plain day — its date only.
    expect(panel(w, 'day-heading')).toBe('11月25日星期三');
    expect(['day-status', 'day-cycle-day', 'day-note', 'day-length'].map((k) => has(w, k))).toEqual([false, false, false, false]);
    expect(panel(w, 'start-here')).toBe('经期开始');
    // No ovulation nor fertile day anywhere on the calendar.
    expect(w.get('.calendar').text()).not.toMatch(/排卵|易孕|卵泡|黄体/);
    setLang('en');
    await flushPromises();
    expect(monthName(w)).toBe('November 2026');
    expect(w.findAll('[data-test="weekdays"] li').map((d) => d.text())).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(panel(w, 'day-heading')).toBe('Wednesday, November 25');
    expect(w.findAll('[data-test="calendar-legend"] li').map((li) => li.text())).toEqual(['Period', 'Predicted period', 'Possible range', 'Confidence']);
    expect(w.get('.calendar').text()).not.toMatch(/ovulat|fertil|follic|luteal/i);
    setLang('fr');
    await flushPromises();
    expect(monthName(w)).toBe('novembre 2026');
    expect(w.findAll('[data-test="weekdays"] li').map((d) => d.text())).toEqual(['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']);
    expect(panel(w, 'start-here')).toBe('Début des règles');
    expect(w.get('[data-legend="confidence"]').text()).toBe('Fiabilité');
  });

  it('turns the months with the arrows, a swipe, the picker, and comes back to today', async () => {
    const { w } = await openCalendar();
    // On today: no 「今天」 to offer.
    expect(has(w, 'go-today')).toBe(false);
    await click(w, 'next-month');
    expect(w.get('[data-test="go-today"]').text()).toBe('今天');
    expect(monthName(w)).toBe('2026年12月');
    // Predicted over new year: filled on both months; not the next period, so no possible days around it.
    expect(['2026-12-29', '2026-12-31', '2027-01-02', '2027-01-03'].map((d) => stateOf(w, d))).toEqual(['predicted', 'predicted', 'predicted', 'none']);
    await click(w, 'prev-month');
    await click(w, 'prev-month');
    expect(monthName(w)).toBe('2026年10月');

    // Left: the next month; right: the previous one.
    await swipe(w, [300, 400], [150, 410]);
    expect(monthName(w)).toBe('2026年11月');
    await swipe(w, [150, 400], [300, 390]);
    expect(monthName(w)).toBe('2026年10月');
    // Not a swipe: too short, mostly vertical, or from the screen's edge (the system's back gesture).
    await swipe(w, [300, 400], [270, 400]);
    await swipe(w, [300, 400], [200, 600]);
    await swipe(w, [10, 400], [200, 400]);
    await swipe(w, [window.innerWidth - 10, 400], [600, 400]);
    expect(monthName(w)).toBe('2026年10月');
    // The day a swipe ends on is not chosen; the next tap is.
    await swipe(w, [300, 400], [150, 400]);
    await pickDay(w, '2026-11-10');
    expect(cell(w, '2026-11-10').attributes('aria-pressed')).toBe('false');
    await pickDay(w, '2026-11-10');
    expect(cell(w, '2026-11-10').attributes('aria-pressed')).toBe('true');
    expect(panel(w, 'day-heading')).toBe('11月10日星期二');

    // The title: a month of any year.
    await click(w, 'month-title');
    expect(w.find('[data-test="month-picker"]').exists()).toBe(true);
    expect(w.get('[data-test="picker-year"]').text()).toBe('2026');
    expect(w.findAll('[data-test="month-picker"] [data-month]').map((b) => b.text())).toHaveLength(12);
    expect(w.get('[data-month="11"]').attributes('aria-pressed')).toBe('true');
    await click(w, 'picker-next');
    expect(w.get('[data-test="picker-year"]').text()).toBe('2027');
    expect(w.get('[data-month="11"]').attributes('aria-pressed')).toBe('false');
    await w.get('[data-month="3"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="month-picker"]').exists()).toBe(false);
    expect(monthName(w)).toBe('2027年3月');

    // A day of the month around: chosen, and its month shown.
    // March 2027 starts on a Monday: no day of February before it.
    expect(w.findAll('[data-test="day"]')[0].attributes('data-day')).toBe('2027-03-01');
    await pickDay(w, '2027-04-05');
    expect(monthName(w)).toBe('2027年4月');
    expect(cell(w, '2027-04-05').attributes('aria-pressed')).toBe('true');

    await click(w, 'go-today');
    expect(monthName(w)).toBe('2026年11月');
    expect(cell(w, '2026-11-25').attributes('aria-pressed')).toBe('true');
    expect(panel(w, 'day-heading')).toBe('11月25日星期三');
    expect(has(w, 'go-today')).toBe(false);
    // Another day of this month chosen: offered again.
    await pickDay(w, '2026-11-10');
    expect(has(w, 'go-today')).toBe(true);
  });

  it('tells a recorded day, and edits or deletes its record from there', async () => {
    const { w, calls } = await openCalendar();
    await pickDay(w, '2026-11-01');
    expect(w.get('[data-test="day-panel"]').attributes('data-state')).toBe('period');
    expect(panel(w, 'day-status')).toBe('经期第 5 天');
    // Its days are on the calendar: one line, how long and the cycle.
    expect(panel(w, 'day-length')).toBe('5 天 · 周期 29 天');
    expect(panel(w, 'day-cycle')).toBe('周期 29 天');
    expect(['day-range', 'day-possible', 'day-confidence', 'day-note'].map((k) => has(w, k))).toEqual([false, false, false, false]);
    // In a recorded period: nothing to start; no period going on: nothing to end.
    expect(has(w, 'start-here')).toBe(false);
    expect(has(w, 'end-here')).toBe(false);
    setLang('en');
    await flushPromises();
    expect(panel(w, 'day-status')).toBe('Period day 5');
    expect(panel(w, 'day-length')).toBe('5 days · Cycle 29 days');
    setLang('zh');
    await flushPromises();

    await click(w, 'day-edit');
    expect(w.get('.sheet h2').text()).toBe('修改周期记录');
    expect((w.get('[data-test="start"]').element as HTMLInputElement).value).toBe('2026-10-28');
    await w.get('[data-test="end"]').setValue('2026-11-02');
    await w.get('[data-test="cycle-form"]').trigger('submit');
    await flushPromises();
    expect(writes(calls)).toEqual([{ method: 'PUT', url: 'api/cycles/3', body: { start: '2026-10-28', end: '2026-11-02' } }]);
    expect(stateOf(w, '2026-11-02')).toBe('period');
    expect(panel(w, 'day-length')).toBe('6 天 · 周期 29 天');

    // No 删除 on a day: deleting a whole period is in the list.
    expect(has(w, 'day-delete')).toBe(false);
  });

  it('tells a predicted day as an estimate and a possible one as uncertain, recording nothing ahead', async () => {
    const { w } = await openCalendar();
    await pickDay(w, '2026-11-29');
    expect(panel(w, 'day-status')).toBe('预计经期第 2 天');
    // Its days are on the calendar: the uncertainty, how sure, and the disclaimer.
    expect(panel(w, 'day-possible')).toBe('可能范围：11月26日 – 12月4日');
    expect(panel(w, 'day-note')).toBe('月经周期和经期天数都可能受压力、生病、年龄等影响而变化，预测仅供参考。');
    expect(['day-range', 'day-length', 'day-cycle'].map((k) => has(w, k))).toEqual([false, false, false]);
    expect(w.get('[data-test="day-panel"]').text()).not.toContain('经期约');
    // The confidence as three dots only; its words for screen readers.
    expect(panel(w, 'day-confidence')).toBe('');
    expect(w.get('[data-test="day-confidence"] .gauge').attributes('aria-label')).toBe('可信度：比较准');
    expect(w.findAll('[data-test="day-confidence"] .gauge-dot.on')).toHaveLength(3);
    expect(has(w, 'start-here')).toBe(false);
    expect(has(w, 'end-here')).toBe(false);
    expect(has(w, 'day-edit')).toBe(false);

    await pickDay(w, '2026-11-27');
    expect(panel(w, 'day-status')).toBe('可能是经期');
    expect(panel(w, 'day-possible')).toBe('可能范围：11月26日 – 12月4日');
    expect(w.findAll('[data-test="day-confidence"] .gauge-dot.on')).toHaveLength(3);
    expect(panel(w, 'day-note')).toBe('月经周期和经期天数都可能受压力、生病、年龄等影响而变化，预测仅供参考。');
    expect(['day-range', 'day-length', 'day-cycle', 'day-hint'].map((k) => has(w, k))).toEqual([false, false, false, false]);
    expect(w.findAll('[data-test="day-panel"] .keyed .swatch')).toHaveLength(1); // led by its colour
    expect(has(w, 'start-here')).toBe(false);
    setLang('en');
    await flushPromises();
    expect(panel(w, 'day-status')).toBe('Possibly a period day');
    await pickDay(w, '2026-11-29');
    expect(panel(w, 'day-status')).toBe('Estimated period day 2');
    expect(w.get('[data-test="day-confidence"] .gauge').attributes('aria-label')).toBe('Confidence: Fairly sure');
    setLang('zh');
    await flushPromises();

    // A plain day to come, nothing to record: no panel (the month shows the day chosen).
    await click(w, 'next-month');
    await pickDay(w, '2026-12-15');
    expect(cell(w, '2026-12-15').attributes('aria-pressed')).toBe('true');
    expect(has(w, 'day-panel')).toBe(false);
    // Over new year: the end's year.
    await pickDay(w, '2026-12-30');
    expect(panel(w, 'day-possible')).toBe('可能范围：12月25日 – 2027年1月6日');
    expect(w.findAll('[data-test="day-confidence"] .gauge-dot.on')).toHaveLength(2);
  });

  it('starts a period on a past day, then ends it on another', async () => {
    const { w, calls } = await openCalendar();
    await pickDay(w, '2026-11-20');
    expect(has(w, 'day-cycle-day')).toBe(false); // a plain day: its date only
    await click(w, 'start-here');
    expect(writes(calls)).toEqual([{ method: 'POST', url: 'api/cycles', body: { start: '2026-11-20', end: null } }]);
    // Going on: from its start up to today only.
    expect(['2026-11-19', '2026-11-20', '2026-11-25', '2026-11-26'].map((d) => stateOf(w, d))).toEqual(['none', 'period', 'period', 'possible']);
    // Its first day: just 经期第 1 天 and 编辑 — no end yet, no facts.
    expect(panel(w, 'day-status')).toBe('经期第 1 天');
    expect(['day-range', 'day-length', 'day-cycle', 'end-here'].map((k) => has(w, k))).toEqual([false, false, false, false]);
    expect(has(w, 'day-edit') && !has(w, 'day-delete')).toBe(true);
    // A later day of it: 经期第 N 天 and 经期结束, still no facts.
    await pickDay(w, '2026-11-22');
    expect(panel(w, 'day-status')).toBe('经期第 3 天');
    expect(['day-range', 'day-length', 'day-cycle'].map((k) => has(w, k))).toEqual([false, false, false]);
    expect(has(w, 'end-here')).toBe(true);
    // While it goes on: no second start, before it or in the future.
    await pickDay(w, '2026-11-15');
    expect(has(w, 'start-here')).toBe(false);
    expect(has(w, 'end-here')).toBe(false);
    await pickDay(w, '2026-11-26');
    expect(has(w, 'end-here')).toBe(false);

    await pickDay(w, '2026-11-24');
    expect(has(w, 'end-preview')).toBe(false); // the calendar shows it, then the panel once ended
    expect(panel(w, 'end-here')).toBe('经期结束');
    setLang('fr');
    await flushPromises();
    expect(panel(w, 'end-here')).toBe('Fin des règles');
    setLang('zh');
    await flushPromises();
    await click(w, 'end-here');
    expect(writes(calls)[1]).toEqual({ method: 'PUT', url: 'api/cycles/9', body: { start: '2026-11-20', end: '2026-11-24' } });
    expect(['2026-11-24', '2026-11-25'].map((d) => stateOf(w, d))).toEqual(['period', 'none']);
    // Ended: its length on one line (the cycle after it comes from the server's statistics).
    expect(panel(w, 'day-length').startsWith('5 天 · ')).toBe(true);
    expect(has(w, 'day-range')).toBe(false);
    // Ended: a new period can start again, from the day after it.
    await pickDay(w, '2026-11-25');
    expect(has(w, 'start-here')).toBe(true);
  });

  it('shows the refusal of a day’s record in the panel', async () => {
    const { w } = await openCalendar({ 'POST api/cycles': () => new Response('another record starts on 2026-11-20', { status: 400 }) });
    await pickDay(w, '2026-11-20');
    await click(w, 'start-here');
    expect(panel(w, 'day-error')).toBe('保存失败：another record starts on 2026-11-20');
    expect(stateOf(w, '2026-11-20')).toBe('none');
    await pickDay(w, '2026-11-19');
    expect(has(w, 'day-error')).toBe(false);
  });

  it('adds an older period whole, both dates at once', async () => {
    const { w, calls } = await openCalendar();
    await click(w, 'prev-month');
    await pickDay(w, '2026-10-12'); // between two recorded periods
    expect(has(w, 'start-here')).toBe(false);
    await click(w, 'backfill-here');
    const field = (name: string) => document.querySelector<HTMLInputElement>(`[data-test="${name}"]`)!;
    const set = async (name: string, value: string) => {
      field(name).value = value;
      field(name).dispatchEvent(new Event('input'));
      await flushPromises();
    };
    const submit = async () => {
      document.querySelector('[data-test="cycle-form"]')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await flushPromises();
    };
    const error = () => document.querySelector('[data-test="form-error"]')?.textContent?.trim();
    expect(field('start').value).toBe('2026-10-12');
    expect(document.querySelector('[data-test="gap-hint"]')?.textContent).toContain('很长的周期');
    await submit();
    expect(error()).toBe('请填写结束日期');
    await set('end', '2026-11-20'); // over a recorded period
    await submit();
    expect(error()).toBe('这些日子和已经记录的经期重叠');
    expect(writes(calls)).toEqual([]);
    await set('end', '2026-10-16');
    await submit();
    expect(writes(calls)).toEqual([{ method: 'POST', url: 'api/cycles', body: { start: '2026-10-12', end: '2026-10-16' } }]);
    expect(['2026-10-12', '2026-10-16', '2026-10-17'].map((d) => stateOf(w, d))).toEqual(['period', 'period', 'none']);
  });

  it('says a start or an end is done, and takes back the latest at any time', async () => {
    const { w, calls } = await openCalendar();
    const latest = CAL_CYCLES[0]!;
    if (latest.end!.slice(0, 7) !== '2026-11') await click(w, 'prev-month');
    // The end of the latest period: said, and taken back: going on again.
    await pickDay(w, latest.end!);
    expect(panel(w, 'day-done')).toContain('经期已在这一天结束');
    await click(w, 'day-undo');
    expect(writes(calls).at(-1)).toMatchObject({ method: 'PUT', body: { start: latest.start, end: null } });
    expect(has(w, 'end-here')).toBe(true);
    // Ended again, another day, back: still there.
    await click(w, 'end-here');
    await pickDay(w, latest.start);
    expect(panel(w, 'day-done')).toContain('经期从这一天开始');
    expect(has(w, 'day-undo')).toBe(false); // the record holds an end too
    await pickDay(w, latest.end!);
    expect(has(w, 'day-undo')).toBe(true);
    // Open again, its start can be taken back: the record goes.
    await click(w, 'day-undo');
    await pickDay(w, latest.start);
    await click(w, 'day-undo');
    expect(writes(calls).at(-1)).toMatchObject({ method: 'DELETE' });
    expect(stateOf(w, latest.start)).toBe('none');
  });

  it('paints no expected day before today when late', async () => {
    // Expected 11-20..11-24, possible 11-18..11-26; nothing recorded: late on the 25th.
    const late: YearlyPrediction = { ...NEXT, date: '2026-11-20', 'end-date': '2026-11-24', 'range-min': '2026-11-18', 'range-max': '2026-11-22' };
    const { w } = await openCalendar({}, [late, AFTER]);
    expect(['2026-11-18', '2026-11-20', '2026-11-24'].map((d) => stateOf(w, d))).toEqual(['none', 'none', 'none']);
    expect(['2026-11-25', '2026-11-26', '2026-11-27'].map((d) => stateOf(w, d))).toEqual(['possible', 'possible', 'none']);
    // A past expected day is a plain day: no "预计", and a period can be started on it.
    await pickDay(w, '2026-11-21');
    expect(w.get('[data-test="day-panel"]').attributes('data-state')).toBe('none');
    expect(has(w, 'day-status')).toBe(false);
    expect(w.get('[data-test="day-panel"]').text()).not.toMatch(/预计|可能/);
    expect(panel(w, 'start-here')).toBe('经期开始');
    await pickDay(w, '2026-11-25');
    expect(panel(w, 'day-status')).toBe('可能是经期');
  });

  it('switches to the list of the records only, and remembers the choice', async () => {
    localStorage.setItem('yueyun.list', 'predictions'); // the former predictions list: ignored
    const { w } = await openCalendar();
    expect(w.get('[data-view="month"]').attributes('aria-pressed')).toBe('true');
    // The switch stands in place of the title: no visible 「日历」 heading.
    expect(w.findAll('.calendar .screen-title')).toHaveLength(0);
    expect(w.findAll('.screen-head [data-test="view-switch"] button').map((b) => b.text())).toEqual(['日历', '列表']);
    await w.get('[data-view="list"]').trigger('click');
    await flushPromises();
    expect(localStorage.getItem('yueyun.calendar')).toBe('list');
    expect(has(w, 'month')).toBe(false);
    expect(has(w, 'go-today')).toBe(false);
    // The records, nothing else: no sub-switch, no predictions, no forecast note.
    expect(has(w, 'list-switch')).toBe(false);
    expect(w.findAll('[data-test="record"]')).toHaveLength(3);
    expect(has(w, 'prediction')).toBe(false);
    expect(has(w, 'trend')).toBe(false);
    expect(has(w, 'forecast-note')).toBe(false);
    expect(has(w, 'calendar-note')).toBe(false);
    // The list's records are edited with the same form.
    await recordAction(w, 3, 'edit');
    expect((w.get('[data-test="start"]').element as HTMLInputElement).value).toBe('2026-10-28');
    await w.get('[aria-label="关闭"]').trigger('click');

    // Back on the screen later: the list again.
    await tabTo(w, 'today');
    await tabTo(w, 'calendar');
    expect(w.findAll('[data-test="record"]')).toHaveLength(3);
    await w.get('[data-view="month"]').trigger('click');
    await flushPromises();
    expect(has(w, 'month')).toBe(true);
    expect(has(w, 'calendar-note')).toBe(false); // gone from under the month too
    expect(w.findAll('[data-test="calendar-legend"] li')).toHaveLength(4);
    expect(localStorage.getItem('yueyun.calendar')).toBe('month');
  });
});

describe('Backup and restore in Settings', () => {
  const DESKTOP_NAME = 'data.json';
  const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');

  async function openData(overrides: Record<string, () => Response | Promise<Response>> = {}) {
    const server = fakeServer(
      { records: recordsOf(CYCLES), today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] }, forecast: EMPTY_FORECAST },
      overrides,
    );
    showList('records');
    const w = await mountApp();
    return { w, ...server };
  }

  /** Choose `text` as the file of the hidden input, as the picker would. */
  async function chooseFile(w: VueWrapper, text: string): Promise<void> {
    const input = w.get('[data-test="restore-file"]');
    const file = new File([text], DESKTOP_NAME, { type: 'application/json' });
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
    await input.trigger('change');
    await vi.waitFor(() => expect(dialog()).not.toBeNull());
  }

  it('is in Settings, not on Records', async () => {
    const { w } = await openData();
    expect(w.findAll('[data-test="record"]')).toHaveLength(3);
    expect(w.find('[data-test="data"]').exists()).toBe(false);
    expect(w.find('[data-test="restore-file"]').exists()).toBe(false);
    await toggleSettings(w);
    const card = w.get('[data-test="data"]');
    expect(card.text()).toContain('备份与恢复');
    expect(card.text()).toContain('备份数据');
    expect(card.text()).toContain('恢复数据');
    expect(card.text()).toContain('还没有备份过');
    // Sought first at the top, the devices together, the relay servers near the end.
    const order = w
      .findAll(
        ['language', 'knowledge-setting', 'profile', 'data', 'devices', 'pairing', 'this-device', 'relays', 'about']
          .map((name) => `[data-test="${name}"]`)
          .join(', '),
      )
      .map((e) => e.attributes('data-test'));
    expect(order).toEqual(['language', 'knowledge-setting', 'profile', 'data', 'devices', 'pairing', 'this-device', 'relays', 'about']);
  });

  it('backs up with the server name and remembers only a successful save', async () => {
    fakeTimers(); // the object URL is revoked by a timer, after the test
    // jsdom has no object URLs and does not download: record the link clicked.
    const original = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:yueyun', configurable: true });
    const clicked: string[] = [];
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.download);
    });
    try {
      const today = todayLocal();
      const { w, calls } = await openData({
        [`GET api/export?today=${today}`]: () =>
          new Response('{"cycles":[]}', { headers: { 'Content-Disposition': `attachment; filename="yueyun-${today}.json"` } }),
      });
      await toggleSettings(w);
      await w.get('[data-test="backup"]').trigger('click');
      await flushPromises();
      expect(calls.some((c) => c.url === `api/export?today=${today}`)).toBe(true);
      expect(clicked).toEqual([`yueyun-${today}.json`]);
      expect(w.get('[data-test="data-note"]').text()).toBe(`备份已保存：yueyun-${today}.json`);
      expect(w.get('[data-test="last-backup"]').text()).toContain(`上次备份：`);
      expect(calls.some((c) => c.url === 'api/settings/last-backup')).toBe(true);
      expect(w.find('[data-test="data-error"]').exists()).toBe(false);
    } finally {
      anchorClick.mockRestore();
      if (original) Object.defineProperty(URL, 'createObjectURL', original);
      else Reflect.deleteProperty(URL, 'createObjectURL');
    }
  });

  it('shows why a backup failed', async () => {
    const { w } = await openData({ [`GET api/export?today=${todayLocal()}`]: () => new Response('disk full', { status: 500 }) });
    await toggleSettings(w);
    await w.get('[data-test="backup"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="data-error"]').text()).toBe('备份没有保存成功：disk full');
    expect(w.get('[data-test="last-backup"]').text()).toBe('还没有备份过');
    expect(w.find('[data-test="data-note"]').exists()).toBe(false);
  });

  it('restores only after a short preview, warning about newer phone records', async () => {
    const imported = recordsOf(CYCLES.slice(0, 2));
    let refuse = true;
    const { w, calls } = await openData({
      'POST api/import/preview': () =>
        new Response(JSON.stringify({ 'last-saved': new Date(2026, 9, 1, 12).getTime(), imported: 2, current: 3, newer: true })),
      'POST api/import': () =>
        refuse
          ? new Response('unknown field `secret`', { status: 400 })
          : new Response(JSON.stringify({ imported: 2, records: imported })),
    });
    await toggleSettings(w);
    await chooseFile(w, '{"cycles":[]}');
    const lines = Array.from(dialog()?.querySelectorAll('.confirm-message p') ?? []).map((p) => p.textContent);
    expect(lines).toEqual([
      '备份日期：2026年10月1日',
      '备份里有 2 条记录，手机里现在有 3 条。',
      '注意：备份之后，手机里的记录有新增或改动，恢复后会丢失。',
      '恢复会替换手机里的周期记录，之后也会同步到配对设备。',
    ]);
    expect(dialog()?.querySelector('.confirm-ok')?.textContent?.trim()).toBe('确认恢复');

    // Refused: the dialog stays, with the server's reason.
    dialog()?.querySelector<HTMLButtonElement>('.confirm-ok')?.click();
    await flushPromises();
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe('恢复失败：unknown field `secret`');
    expect(calls.filter((c) => c.method === 'POST' && c.url === 'api/import')).toHaveLength(1);

    // Cancelled: nothing more is sent.
    dialog()?.querySelector<HTMLButtonElement>('.confirm-actions .btn:not(.confirm-ok)')?.click();
    await flushPromises();
    expect(dialog()).toBeNull();

    refuse = false;
    await chooseFile(w, '{"cycles":[]}');
    dialog()?.querySelector<HTMLButtonElement>('.confirm-ok')?.click();
    await flushPromises();
    expect(dialog()).toBeNull();
    expect(w.get('[data-test="data-note"]').text()).toBe('已恢复 2 条记录');
    const posted = calls.filter((c) => c.method === 'POST' && c.url === 'api/import');
    expect(posted).toHaveLength(2);
    expect(posted[1].body).toEqual({ cycles: [] });

    // The new records are those shown on Records.
    await tabTo(w, 'calendar');
    expect(w.findAll('[data-test="record"]')).toHaveLength(2);
  });
});

describe('Settings', () => {
  const base = (extra: Partial<Backend> = {}): Backend => ({
    records: recordsOf(CYCLES),
    today: { stats: STATS, prediction: null, phase: phase(), stage: STAGE, signs: [] },
    forecast: EMPTY_FORECAST,
    ...extra,
  });
  const recordLoads = (calls: Call[]) => calls.filter((c) => c.method === 'GET' && c.url === 'api/records').length;
  /** Timers the tests drive; promises (flushPromises) keep running for real. */

  it('opens from the menu in place of the tab, and a tab leaves it', async () => {
    fakeServer(base());
    localStorage.setItem('yueyun.tab', 'records');
    const w = await mountApp();
    const menu = w.get('[data-test="menu"]');
    expect(menu.attributes('aria-label')).toBe('设置');
    expect(menu.attributes('aria-pressed')).toBe('false');
    expect(w.find('.top [data-lang]').exists()).toBe(false);

    await toggleSettings(w);
    expect(w.get('[data-test="menu"]').attributes('aria-pressed')).toBe('true');
    expect(w.find('[data-test="settings"]').exists()).toBe(true);
    expect(w.find('[data-test="month"]').exists()).toBe(false);
    expect(w.findAll('[aria-current="page"]')).toHaveLength(0);
    // The name is shown, not a field to fill.
    expect(w.get('[data-test="device-name-shown"]').text()).toBe('Test phone');
    expect(w.find('[data-test="device-name"]').exists()).toBe(false);
    expect(w.get('[data-test="sync-status"]').text()).toBe('同步已开启 · 已连接中继服务器');
    expect(w.get('[data-test="devices-empty"]').text()).toBe('还没有配对的设备');
    expect(w.get('[data-test="pairing-hint"]').text()).toContain('两台设备都需要打开应用');
    expect(w.find('[data-test="pairing-code"]').exists()).toBe(false);

    // The menu again: back to the tab that was open.
    await toggleSettings(w);
    expect(w.find('[data-test="settings"]').exists()).toBe(false);
    expect(w.get('[data-tab="calendar"]').attributes('aria-current')).toBe('page');
    expect(w.find('[data-test="month"]').exists()).toBe(true);

    // A tab, even another one, leaves Settings.
    await toggleSettings(w);
    await tabTo(w, 'today');
    expect(w.find('[data-test="settings"]').exists()).toBe(false);
    expect(w.get('[data-tab="today"]').attributes('aria-current')).toBe('page');
    expect(w.find('[data-test="phase-name"]').exists()).toBe(true);
    expect(localStorage.getItem('yueyun.tab')).toBe('today');
  });

  it('switches the language from Settings and remembers it', async () => {
    fakeServer(base());
    const w = await mountApp();
    await toggleSettings(w);
    expect(w.get('[data-lang="zh"]').attributes('aria-pressed')).toBe('true');
    expect(w.get('.screen-title').text()).toBe('设置');
    await w.get('[data-lang="en"]').trigger('click');
    expect(w.get('[data-lang="en"]').attributes('aria-pressed')).toBe('true');
    expect(w.get('.screen-title').text()).toBe('Settings');
    expect(document.title).toBe('Yueyun');
    expect(w.get('[data-test="menu"]').attributes('aria-label')).toBe('Settings');
    expect(w.get('[data-test="devices-empty"]').text()).toBe('No paired device yet');
    expect(localStorage.getItem('yueyun.lang')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('saves the device name and shows the server refusal', async () => {
    let refuse = false;
    const { calls } = fakeServer(base(), {
      'PUT api/settings': () =>
        refuse ? new Response('invalid name: too long', { status: 400 }) : new Response(JSON.stringify({ ...SETTINGS, device: { ...THIS_DEVICE, name: 'My phone' } })),
    });
    const w = await mountApp();
    await toggleSettings(w);
    const puts = () => calls.filter((c) => c.method === 'PUT');

    // Edit, then Save without a change: back to the name, nothing sent or said.
    await click(w, 'edit-name');
    expect((w.get('[data-test="device-name"]').element as HTMLInputElement).value).toBe('Test phone');
    expect(w.get('[data-test="save-name"]').attributes('disabled')).toBeUndefined();
    await click(w, 'save-name');
    expect(w.find('[data-test="device-name"]').exists()).toBe(false);
    expect(w.get('[data-test="device-name-shown"]').text()).toBe('Test phone');
    expect(w.find('[data-test="name-note"]').exists()).toBe(false);
    expect(puts()).toEqual([]);

    // Cancel and Save side by side, Cancel first.
    await click(w, 'edit-name');
    expect(w.get('[data-test="this-device"]').findAll('.field-actions button').map((b) => b.attributes('data-test'))).toEqual(['cancel-name', 'save-name']);
    // No name: Save waits for one.
    await w.get('[data-test="device-name"]').setValue('   ');
    expect(w.get('[data-test="save-name"]').attributes('disabled')).toBeDefined();

    // Then Cancel: nothing sent, the name shown again.
    await w.get('[data-test="device-name"]').setValue('Draft');
    await click(w, 'cancel-name');
    expect(w.find('[data-test="device-name"]').exists()).toBe(false);
    expect(w.get('[data-test="device-name-shown"]').text()).toBe('Test phone');
    expect(puts()).toEqual([]);

    // Edit again starts from the saved name; Save closes the field.
    await click(w, 'edit-name');
    expect((w.get('[data-test="device-name"]').element as HTMLInputElement).value).toBe('Test phone');
    await w.get('[data-test="device-name"]').setValue('  My phone ');
    await click(w, 'save-name');
    expect(puts()).toEqual([{ method: 'PUT', url: 'api/settings', body: { name: 'My phone', relays: [] } }]);
    expect(w.get('[data-test="name-note"]').text()).toBe('已保存');
    expect(w.find('[data-test="device-name"]').exists()).toBe(false);
    expect(w.get('[data-test="device-name-shown"]').text()).toBe('My phone');

    // A refusal keeps the field open with what was typed.
    refuse = true;
    await click(w, 'edit-name');
    expect(w.find('[data-test="name-note"]').exists()).toBe(false);
    await w.get('[data-test="device-name"]').setValue('x'.repeat(100));
    await click(w, 'save-name');
    expect(w.get('[data-test="name-note"]').attributes('role')).toBe('alert');
    expect(w.get('[data-test="name-note"]').text()).toBe('invalid name: too long');
    expect((w.get('[data-test="device-name"]').element as HTMLInputElement).value).toBe('x'.repeat(100));
  });

  it('says when sync did not start or no relay is connected', async () => {
    fakeServer(base({ settings: { ...SETTINGS, 'relay-connected': false } }));
    const w = await mountApp();
    await toggleSettings(w);
    expect(w.get('[data-test="sync-status"]').text()).toBe('同步已开启 · 尚未连接中继服务器');
    w.unmount();
    fakeServer(base({ settings: { ...SETTINGS, sync: false, 'relay-connected': false } }));
    const again = await mountApp();
    await toggleSettings(again);
    expect(again.get('[data-test="sync-status"]').text()).toBe('本机的同步未能启动');
  });

  it('saves the relay servers: custom list, then the default', async () => {
    const { calls, state } = fakeServer(base());
    const w = await mountApp();
    await toggleSettings(w);
    // Folded: the head shows the saved choice; the head opens it.
    const card = w.get('[data-test="relays"]').element as HTMLDetailsElement;
    expect(card.tagName).toBe('DETAILS');
    expect(card.open).toBe(false);
    expect(w.get('[data-test="relays-current"]').text()).toBe('n0 公共中继（默认）');
    (w.get('[data-test="relays-head"]').element as HTMLElement).click();
    expect(card.open).toBe(true);

    expect((w.get('[data-test="relays-default"]').element as HTMLInputElement).checked).toBe(true);
    expect(w.find('[data-test="relays-list"]').exists()).toBe(false);

    await w.get('[data-test="relays-custom"]').setValue(true);
    // A custom choice needs at least one URL; nothing is sent.
    await click(w, 'save-relays');
    expect(w.get('[data-test="relays-note"]').text()).toBe('请至少填写一个中继服务器地址');
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([]);

    await w.get('[data-test="relays-list"]').setValue(' https://relay.example.org \n\nhttps://relay2.example.org\n');
    await click(w, 'save-relays');
    const puts = () => calls.filter((c) => c.method === 'PUT').map((c) => c.body);
    expect(puts()).toEqual([{ name: 'Test phone', relays: ['https://relay.example.org', 'https://relay2.example.org'] }]);
    expect(state.settings.relays).toEqual(['https://relay.example.org', 'https://relay2.example.org']);
    expect(w.get('[data-test="relays-note"]').text()).toBe('已保存');
    expect(w.get('[data-test="relays-current"]').text()).toBe('我的中继服务器');
    expect(card.open).toBe(true); // saving keeps it open

    await w.get('[data-test="relays-default"]').setValue(true);
    await click(w, 'save-relays');
    expect(puts()[1]).toEqual({ name: 'Test phone', relays: [] });
    expect(w.get('[data-test="relays-current"]').text()).toBe('n0 公共中继（默认）');
  });

  it('shows the server refusal of the relay servers', async () => {
    fakeServer(base(), { 'PUT api/settings': () => new Response('invalid relay URL "ftp://x"', { status: 400 }) });
    const w = await mountApp();
    await toggleSettings(w);
    await w.get('[data-test="relays-custom"]').setValue(true);
    await w.get('[data-test="relays-list"]').setValue('ftp://x');
    await click(w, 'save-relays');
    expect(w.get('[data-test="relays-note"]').text()).toBe('invalid relay URL "ftp://x"');
  });

  it('lists the paired devices with when they last synced', async () => {
    fakeTimers();
    const devices: PairedDevice[] = [
      { ...LAPTOP, 'last-seen': null, error: null },
      { ...TABLET, 'last-seen': Date.now() - 3 * 60_000, error: 'connection timed out' },
    ];
    fakeServer(base({ devices }));
    const w = await mountApp();
    await toggleSettings(w);
    const rows = w.findAll('[data-test="device"]');
    expect(rows.map((r) => r.get('[data-test="device-label"]').text())).toEqual(['Laptop', 'Tablet']);
    expect(rows[0].get('[data-test="device-seen"]').text()).toBe('尚未同步');
    expect(rows[1].get('[data-test="device-seen"]').text()).toBe('上次同步：3分钟前');
    expect(rows[1].get('[data-test="device-error"]').text()).toBe('connection timed out');
    expect(rows[0].find('[data-test="device-error"]').exists()).toBe(false);
    // The time moves on while the screen stays open.
    await vi.advanceTimersByTimeAsync(2 * 3_600_000);
    expect(rows[1].get('[data-test="device-seen"]').text()).toBe('上次同步：2小时前');
    setLang('en');
    await flushPromises();
    expect(rows[0].get('[data-test="device-seen"]').text()).toBe('Never synced');
    expect(rows[1].get('[data-test="device-seen"]').text()).toBe('Last synced 2 hours ago');
  });

  it('syncs now: reloads the records when synced, shows why when unreachable', async () => {
    let answer: unknown = { outcome: 'synced', changed: true };
    const { calls } = fakeServer(base({ devices: [{ ...LAPTOP, 'last-seen': null, error: null }] }), {
      [`POST api/devices/${LAPTOP.id}/sync`]: () => new Response(JSON.stringify(answer)),
    });
    const w = await mountApp();
    await toggleSettings(w);
    const loadsBefore = recordLoads(calls);
    await click(w, 'device-sync');
    expect(calls.some((c) => c.method === 'POST' && c.url === `api/devices/${LAPTOP.id}/sync`)).toBe(true);
    expect(w.get('[data-test="device-note"]').text()).toBe('已与「Laptop」同步');
    expect(recordLoads(calls)).toBe(loadsBefore + 1);
    expect(calls.filter((c) => c.url === 'api/devices').length).toBe(2);

    answer = { outcome: 'unreachable', detail: 'no route to the device' };
    await click(w, 'device-sync');
    expect(w.get('[data-test="device-note"]').text()).toBe('无法连接「Laptop」no route to the device');
    expect(w.get('[data-test="device-note"] .detail').text()).toBe('no route to the device');
    expect(recordLoads(calls)).toBe(loadsBefore + 1);
  });

  it('unpairs a device after confirmation', async () => {
    const { calls } = fakeServer(base({ devices: [{ ...LAPTOP, 'last-seen': null, error: null }] }));
    const w = await mountApp();
    await toggleSettings(w);
    // The dialog is at the page level (Teleport), outside the app's own tree.
    const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
    await click(w, 'device-unpair');
    expect(dialog()?.textContent).toContain('取消与「Laptop」的配对？');
    dialog()?.querySelector<HTMLButtonElement>('.btn:not(.confirm-ok)')?.click();
    await flushPromises();
    expect(dialog()).toBeNull();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await click(w, 'device-unpair');
    dialog()?.querySelector<HTMLButtonElement>('.confirm-ok')?.click();
    await flushPromises();
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([{ method: 'DELETE', url: `api/devices/${LAPTOP.id}`, body: undefined }]);
    expect(dialog()).toBeNull();
    expect(w.findAll('[data-test="device"]')).toHaveLength(0);
    expect(w.find('[data-test="devices-empty"]').exists()).toBe(true);
  });

  it('shows a pairing code, accepts the device asking, and stops polling', async () => {
    fakeTimers();
    const { calls, state } = fakeServer(base());
    const w = await mountApp();
    await toggleSettings(w);
    await click(w, 'show-code');
    expect(calls.some((c) => c.method === 'POST' && c.url === 'api/pairing')).toBe(true);
    expect(w.get('[data-test="pairing-code"]').text()).toBe(CODE);
    const src = w.get('[data-test="pairing-qr"]').attributes('src') ?? '';
    expect(src).toBe(`api/pairing/qr.svg?v=${state.invitation?.['expires-at']}`);
    expect(w.get('[data-test="pairing-countdown"]').text()).toBe('还可使用 10 分钟');

    // Polled every 1.5 s.
    const polls = () => calls.filter((c) => c.method === 'GET' && c.url === 'api/pairing').length;
    const before = polls();
    await vi.advanceTimersByTimeAsync(1500);
    expect(polls()).toBe(before + 1);
    expect(w.find('[data-test="pairing-request"]').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(w.get('[data-test="pairing-countdown"]').text()).toBe('还可使用 7 分钟');

    // A device asks: the question replaces the code.
    if (state.invitation) state.invitation = { ...state.invitation, request: LAPTOP };
    await vi.advanceTimersByTimeAsync(1500);
    expect(w.get('[data-test="pairing-request"]').text()).toContain('要与「Laptop」配对吗？');
    expect(w.find('[data-test="pairing-code"]').exists()).toBe(false);

    const loadsBefore = recordLoads(calls);
    await click(w, 'accept-pairing');
    expect(calls.filter((c) => c.url === 'api/pairing/answer')).toEqual([
      { method: 'POST', url: 'api/pairing/answer', body: { accept: true } },
    ]);
    expect(w.get('[data-test="pairing-outcome"]').text()).toBe('已与「Laptop」配对');
    expect(w.find('[data-test="pairing-request"]').exists()).toBe(false);
    expect(w.find('[data-test="pairing-code"]').exists()).toBe(false);
    expect(w.get('[data-test="device-label"]').text()).toBe('Laptop');
    expect(recordLoads(calls)).toBe(loadsBefore + 1);

    const after = polls();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(polls()).toBe(after);
  });

  it('refuses the device asking', async () => {
    fakeTimers();
    const { calls, state } = fakeServer(base({ invitation: { code: CODE, 'expires-at': Date.now() + 600_000, request: TABLET } }));
    const w = await mountApp();
    await toggleSettings(w);
    // A code still valid from before is shown again, with its request.
    expect(w.get('[data-test="pairing-request"]').text()).toContain('Tablet');
    await click(w, 'refuse-pairing');
    expect(calls.filter((c) => c.url === 'api/pairing/answer').map((c) => c.body)).toEqual([{ accept: false }]);
    expect(w.get('[data-test="pairing-outcome"]').text()).toBe('已拒绝「Tablet」的配对请求');
    expect(w.get('[data-test="pairing-outcome"]').classes()).toContain('notice-rose');
    expect(state.devices).toEqual([]);
    expect(w.find('[data-test="show-code"]').exists()).toBe(true);
  });

  it('notices an expired code and cancels a code', async () => {
    fakeTimers();
    const { calls, state } = fakeServer(base());
    const w = await mountApp();
    await toggleSettings(w);
    await click(w, 'show-code');
    state.invitation = null; // expired on the server
    await vi.advanceTimersByTimeAsync(1500);
    expect(w.get('[data-test="pairing-expired"]').text()).toBe('配对码已过期');
    expect(w.find('[data-test="pairing-code"]').exists()).toBe(false);
    expect(w.get('[data-test="show-code"]').text()).toBe('显示新的配对码');

    await click(w, 'show-code');
    expect(w.find('[data-test="pairing-expired"]').exists()).toBe(false);
    await click(w, 'cancel-code');
    expect(calls.some((c) => c.method === 'DELETE' && c.url === 'api/pairing')).toBe(true);
    expect(w.find('[data-test="pairing-code"]').exists()).toBe(false);
    expect(w.get('[data-test="show-code"]').text()).toBe('显示配对码');
  });

  it('copies the code, or selects it when there is no clipboard', async () => {
    fakeServer(base());
    const w = await mountApp();
    await toggleSettings(w);
    await click(w, 'show-code');
    await click(w, 'copy-code');
    expect(w.get('[data-test="copy-feedback"]').text()).toBe('已选中配对码，请手动复制');
    expect(window.getSelection()?.toString()).toBe(CODE);

    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      await click(w, 'copy-code');
      expect(writeText).toHaveBeenCalledWith(CODE);
      expect(w.get('[data-test="copy-feedback"]').text()).toBe('已复制');
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('follows background sync while open', async () => {
    fakeTimers();
    const { state } = fakeServer(base({ devices: [{ ...LAPTOP, 'last-seen': null, error: null }] }));
    const w = await mountApp();
    await toggleSettings(w);
    expect(w.get('[data-test="device"]').text()).toContain('尚未同步');
    state.devices = [{ ...LAPTOP, 'last-seen': Date.now(), error: null }];
    await vi.advanceTimersByTimeAsync(3000);
    await flushPromises();
    expect(w.get('[data-test="device"]').text()).not.toContain('尚未同步');
  });

  it('leaves no timer behind when Settings close', async () => {
    fakeTimers();
    fakeServer(base({ devices: [{ ...LAPTOP, 'last-seen': null, error: null }] }));
    // A clipboard: the fallback's text selection makes jsdom queue its own timers.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.resolve() }, configurable: true });
    try {
      const w = await mountApp();
      expect(vi.getTimerCount()).toBe(1); // following the records
      await toggleSettings(w);
      await click(w, 'show-code');
      await click(w, 'copy-code');
      expect(w.get('[data-test="copy-feedback"]').text()).toBe('已复制');
      // The refresh of the lists, the clock of "last synced", the poll, the "copied" feedback.
      expect(vi.getTimerCount()).toBe(5);
      await toggleSettings(w);
      expect(vi.getTimerCount()).toBe(1);
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('keeps the date of birth and tells the age', async () => {
    const { calls } = fakeServer(base());
    const w = await mountApp();
    await toggleSettings(w);
    const births = () => calls.filter((c) => c.url === 'api/birth').map((c) => c.body);
    // Shown, not a field: none yet.
    expect(w.get('[data-test="birth-shown"]').text()).toBe('还没有填写出生日期');
    expect(w.find('[data-test="birth"]').exists()).toBe(false);

    // Edit, Save with no change: back, nothing sent or said.
    await click(w, 'edit-birth');
    expect(w.get('[data-test="profile"]').findAll('.field-actions button').map((b) => b.attributes('data-test'))).toEqual(['cancel-birth', 'save-birth']);
    await click(w, 'save-birth');
    expect(w.find('[data-test="birth"]').exists()).toBe(false);
    expect(w.find('[data-test="birth-note"]').exists()).toBe(false);

    // Edit, Cancel: the typed date is dropped.
    await click(w, 'edit-birth');
    await w.get('[data-test="birth"]').setValue('1990-01-01');
    await click(w, 'cancel-birth');
    expect(w.get('[data-test="birth-shown"]').text()).toBe('还没有填写出生日期');
    expect(births()).toEqual([]);

    // Edit, a date, Save: closed, the date and the age shown.
    await click(w, 'edit-birth');
    expect((w.get('[data-test="birth"]').element as HTMLInputElement).value).toBe('');
    await w.get('[data-test="birth"]').setValue('1982-05-14');
    await click(w, 'save-birth');
    await flushPromises();
    expect(births()).toEqual([{ birth: '1982-05-14' }]);
    expect(w.find('[data-test="birth"]').exists()).toBe(false);
    expect(w.get('[data-test="birth-note"]').text()).toBe('已保存');
    const [y, md] = [Number(todayLocal().slice(0, 4)), todayLocal().slice(5)];
    const age = y - 1982 - (md < '05-14' ? 1 : 0);
    expect(w.get('[data-test="birth-shown"]').text()).toBe(`1982年5月14日 · ${age} 岁`);
    expect(w.get('[data-test="age"]').text()).toBe(`${age} 岁`);

    // The date is optional: emptied and saved, it is removed.
    await click(w, 'edit-birth');
    expect((w.get('[data-test="birth"]').element as HTMLInputElement).value).toBe('1982-05-14');
    await w.get('[data-test="birth"]').setValue('');
    expect(w.get('[data-test="save-birth"]').attributes('disabled')).toBeUndefined();
    await click(w, 'save-birth');
    await flushPromises();
    expect(births()).toEqual([{ birth: '1982-05-14' }, { birth: null }]);
    expect(w.get('[data-test="birth-shown"]').text()).toBe('还没有填写出生日期');
  });

  it('backs up through the verified native writer in the phone app', async () => {
    const exported = () =>
      new Response('{"cycles":[]}', { headers: { 'Content-Disposition': 'attachment; filename="yueyun-x.json"' } });
    fakeServer(base(), { [`GET api/export?today=${todayLocal()}`]: exported });
    const calls: { command: string; args: unknown }[] = [];
    let done = true;
    vi.stubGlobal('__TAURI_INTERNALS__', {
      invoke: (command: string, args: unknown) => {
        calls.push({ command, args });
        return Promise.resolve(command === 'save_file' ? { done } : null);
      },
    });
    const w = await mountApp();
    await toggleSettings(w);
    await click(w, 'backup');
    await flushPromises();
    expect(calls.map((c) => c.command)).toEqual(['save_file']);
    expect(calls[0].args).toEqual({ name: 'yueyun-x.json', text: '{"cycles":[]}' });
    expect(w.get('[data-test="data-note"]').text()).toContain('yueyun-x.json');
    // Cancelled picker: nothing written, nothing said.
    done = false;
    calls.length = 0;
    await click(w, 'backup');
    await flushPromises();
    expect(calls.map((c) => c.command)).toEqual(['save_file']);
    expect(w.find('[data-test="data-note"]').exists()).toBe(false);
  });

  it('restores a file picked in the phone app; a cancelled, wrong or failed one changes nothing', async () => {
    let refuse = false;
    const { calls } = fakeServer(base(), {
      'POST api/import/preview': () =>
        refuse ? new Response('expected value at line 1', { status: 400 }) : new Response(JSON.stringify({ 'last-saved': null, imported: 1, current: 3, newer: false })),
    });
    let answer: () => Promise<unknown> = () => Promise.resolve({ done: false });
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke: (command: string) => (command === 'open_file' ? answer() : Promise.resolve(null)) });
    const dialog = () => document.querySelector('[role="alertdialog"]');
    const w = await mountApp();
    await toggleSettings(w);
    await click(w, 'restore');
    await flushPromises();
    expect([dialog(), w.find('[data-test="data-error"]').exists()]).toEqual([null, false]);

    refuse = true;
    answer = () => Promise.resolve({ done: true, text: '[]' });
    await click(w, 'restore');
    await flushPromises();
    expect(w.get('[data-test="data-error"]').text()).toBe('这个文件不是月韵的备份，或者已经损坏。手机里的记录没有变。');

    answer = () => Promise.reject('cannot read the file');
    await click(w, 'restore');
    await flushPromises();
    expect(w.get('[data-test="data-error"]').text()).toBe('恢复失败：cannot read the file');

    refuse = false;
    answer = () => Promise.resolve({ done: true, text: '{"cycles":[]}' });
    await click(w, 'restore');
    await flushPromises();
    expect(w.find('[data-test="data-error"]').exists()).toBe(false);
    expect(Array.from(dialog()?.querySelectorAll('.confirm-message p') ?? []).map((p) => p.textContent)).toEqual([
      '备份日期：未知',
      '备份里有 1 条记录，手机里现在有 3 条。',
      '恢复会替换手机里的周期记录，之后也会同步到配对设备。',
    ]);
    expect(calls.some((c) => c.url === 'api/import')).toBe(false);
  });

  it('does not count a backup the phone could not write whole', async () => {
    const { calls } = fakeServer(base(), { [`GET api/export?today=${todayLocal()}`]: () => new Response('{"cycles":[]}') });
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke: () => Promise.reject('the file was not written completely (0 of 13 bytes)') });
    const w = await mountApp();
    await toggleSettings(w);
    await click(w, 'backup');
    await flushPromises();
    expect(w.get('[data-test="data-error"]').text()).toBe('备份没有保存成功：the file was not written completely (0 of 13 bytes)');
    expect(w.get('[data-test="last-backup"]').text()).toBe('还没有备份过');
    expect(calls.some((c) => c.url === 'api/settings/last-backup')).toBe(false);
  });

  it('tells what the app is not for, its version, and links the website in the language', async () => {
    fakeServer(base());
    const w = await mountApp();
    await toggleSettings(w);
    expect(w.get('[data-test="version"]').text()).toBe('版本 0.1.0');
    expect(w.get('[data-test="about-purpose"]').text()).toContain('不能用来避孕');
    expect(w.get('[data-test="about-privacy"]').text()).toContain('我们收不到你的记录');
    const privacy = w.get('[data-test="link-privacy"]');
    expect(privacy.text()).toBe('隐私政策');
    expect(privacy.attributes('href')).toBe('https://yueyun.0k.io/privacy/?lang=zh');
    expect(privacy.attributes('target')).toBe('_blank');
    setLang('en');
    await flushPromises();
    expect(w.get('[data-test="link-terms"]').attributes('href')).toBe('https://yueyun.0k.io/terms/?lang=en');
    expect(w.get('[data-test="version"]').text()).toBe('Version 0.1.0');
  });

  it('opens the website in the browser from the phone app', async () => {
    fakeServer(base());
    const opened: unknown[] = [];
    let answer: Promise<unknown> = Promise.resolve(null);
    vi.stubGlobal('__TAURI_INTERNALS__', {
      invoke: (command: string, args: unknown) => {
        opened.push([command, args]);
        return answer;
      },
    });
    const w = await mountApp();
    await toggleSettings(w);
    const event = new MouseEvent('click', { cancelable: true });
    w.get('[data-test="link-privacy"]').element.dispatchEvent(event);
    await flushPromises();
    expect(event.defaultPrevented).toBe(true); // not followed in the app's window
    expect(opened).toEqual([['plugin:opener|open_url', { url: 'https://yueyun.0k.io/privacy/?lang=zh' }]]);
    expect(w.find('[data-test="about"] [role="alert"]').exists()).toBe(false);
    answer = Promise.reject(new Error('not allowed'));
    answer.catch(() => {});
    await w.get('[data-test="link-terms"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="about"] [role="alert"]').text()).toContain('not allowed');
  });

  it('scans a code in the phone app only', async () => {
    const { calls } = fakeServer(base(), {
      'POST api/pairing/join': () =>
        new Response(JSON.stringify({ outcome: 'paired', device: { id: 'f'.repeat(64), name: 'Laptop' } })),
    });
    const w = await mountApp();
    await toggleSettings(w);
    expect(w.find('[data-test="scan-code"]').exists()).toBe(false); // a browser cannot scan
    w.unmount();
    wrapper = null;

    vi.stubGlobal('__TAURI_INTERNALS__', { invoke: () => Promise.resolve(null) });
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: {
        getUserMedia: async () => {
          camera.current = await camera.open();
          return { getVideoTracks: () => [{ applyConstraints: () => Promise.resolve() }] };
        },
      },
    });
    const until = async (test: () => boolean) => {
      for (let i = 0; i < 50 && !test(); i++) await new Promise((r) => setTimeout(r, 2));
    };
    const app = await mountApp();
    await toggleSettings(app);

    // Two frames without a code, then the code: paired.
    let openCamera: (c: unknown) => void = () => {};
    camera.open = () => new Promise((resolve) => (openCamera = resolve));
    camera.frames = [undefined, undefined, 'YUEYUN1SCANNED'];
    camera.stopped = 0;
    await click(app, 'scan-code');
    expect(document.documentElement.classList.contains('scanning')).toBe(true);
    expect(document.querySelector('[data-test="scan-overlay"] video')).not.toBeNull();
    openCamera(fakeCamera());
    await until(() => calls.some((c) => c.url === 'api/pairing/join'));
    await flushPromises();
    expect(document.documentElement.classList.contains('scanning')).toBe(false);
    expect(camera.stopped).toBe(1); // the camera is released
    expect(calls.find((c) => c.url === 'api/pairing/join')?.body).toEqual({ code: 'YUEYUN1SCANNED' });
    expect(app.get('[data-test="join-outcome"]').text()).toContain('Laptop');

    // Cancelled: the camera is released, nothing to tell.
    camera.open = () => Promise.resolve(fakeCamera());
    camera.frames = [];
    camera.stopped = 0;
    await click(app, 'scan-code');
    await flushPromises();
    (document.querySelector('[data-test="scan-cancel"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(document.documentElement.classList.contains('scanning')).toBe(false);
    expect(camera.stopped).toBe(1);
    expect(app.find('[data-test="join-outcome"]').exists()).toBe(false);

    // Camera refused, or busy: said, with the way out.
    const failing = (name: string) => () => Promise.reject(new DOMException('no', name));
    for (const [name, text] of [
      ['NotAllowedError', '没有相机权限'],
      ['NotReadableError', '相机打不开'],
    ] as const) {
      camera.open = failing(name);
      await click(app, 'scan-code');
      await flushPromises();
      expect(document.documentElement.classList.contains('scanning')).toBe(false);
      expect(app.get('[data-test="join-outcome"]').text()).toContain(text);
    }
  });

  it('enters a code and tells each outcome', async () => {
    let answer: () => Response | Promise<Response> = () => new Response('');
    const { calls } = fakeServer(base(), { 'POST api/pairing/join': () => answer() });
    const w = await mountApp();
    await toggleSettings(w);
    const joinWith = async (result: () => Response | Promise<Response>) => {
      answer = result;
      await w.get('[data-test="join-code"]').setValue(` ${CODE}\n`);
      await click(w, 'join');
    };
    const ok = (v: unknown) => () => new Response(JSON.stringify(v));
    expect(w.get('[data-test="join"]').attributes('disabled')).toBeDefined();

    // Waiting for the other user: busy, inputs locked.
    let release: (r: Response) => void = () => undefined;
    await joinWith(() => new Promise<Response>((resolve) => (release = resolve)));
    expect(w.get('[data-test="join-waiting"]').text()).toBe('正在等待另一台设备确认…');
    expect(w.get('[data-test="join-code"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-test="join"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-test="show-code"]').attributes('disabled')).toBeDefined();
    release(new Response(JSON.stringify({ outcome: 'refused', refusal: 'expired' })));
    await flushPromises();
    expect(w.find('[data-test="join-waiting"]').exists()).toBe(false);
    expect(w.get('[data-test="join-outcome"]').text()).toBe('配对码已过期或已取消，请在另一台设备上重新显示配对码');
    expect(calls.filter((c) => c.url === 'api/pairing/join')[0].body).toEqual({ code: CODE });

    const refusals: [string, string][] = [
      ['invalid', '配对码不正确，请检查后重试'],
      ['busy', '另一台设备正在处理其他配对请求，请稍后再试'],
      ['refused', '另一台设备拒绝了配对'],
      ['no-answer', '另一台设备没有及时回应'],
    ];
    for (const [refusal, text] of refusals) {
      await joinWith(ok({ outcome: 'refused', refusal }));
      expect(w.get('[data-test="join-outcome"]').text()).toBe(text);
    }

    await joinWith(ok({ outcome: 'unreachable', detail: 'timed out after 30 s' }));
    expect(w.get('[data-test="join-outcome"]').text()).toBe('无法连接另一台设备timed out after 30 s');
    expect(w.get('[data-test="join-outcome"] .detail').text()).toBe('timed out after 30 s');

    await joinWith(() => new Response('this is the code of this device', { status: 400 }));
    expect(w.get('[data-test="join-outcome"]').text()).toBe('this is the code of this device');
    await joinWith(() => new Response('sync could not start on this device', { status: 503 }));
    expect(w.get('[data-test="join-outcome"]').text()).toBe('sync could not start on this device');

    const loadsBefore = recordLoads(calls);
    const devicesBefore = calls.filter((c) => c.url === 'api/devices').length;
    await joinWith(ok({ outcome: 'paired', device: LAPTOP }));
    expect(w.get('[data-test="join-outcome"]').text()).toBe('已与「Laptop」配对');
    expect((w.get('[data-test="join-code"]').element as HTMLTextAreaElement).value).toBe('');
    expect(recordLoads(calls)).toBe(loadsBefore + 1);
    expect(calls.filter((c) => c.url === 'api/devices').length).toBe(devicesBefore + 1);

    setLang('en');
    await flushPromises();
    expect(w.get('[data-test="join-outcome"]').text()).toBe('Paired with “Laptop”');
  });
});
