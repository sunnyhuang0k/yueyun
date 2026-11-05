import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../App.vue';
import { todayLocal } from '../dates';
import { setLang } from '../i18n';
import type {
  CurrentPhase,
  Cycle,
  ForecastInfo,
  Mutation,
  NewCycle,
  PhaseKnowledge,
  Phases,
  Records,
  Stats,
  TodayInfo,
  YearlyPrediction,
} from '../types';

// Synthetic records only.
const knowledge = (zh: string, en: string, emoji: string): PhaseKnowledge => ({
  emoji,
  name: { zh: `${zh}期`, en: `${en} phase` },
  description: { zh: `${zh}说明`, en: `${en} description` },
  'hormone-info': { zh: `${zh}激素`, en: `${en} hormones` },
  symptoms: { zh: [`${zh}症状一`, `${zh}症状二`], en: [`${en} symptom 1`, `${en} symptom 2`] },
  precautions: { zh: [`${zh}注意一`], en: [`${en} precaution 1`] },
  relief: { zh: [`${zh}缓解一`], en: [`${en} relief 1`] },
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
  'end-date': '2026-11-05',
  'predicted-cycle-length': 31,
  confidence,
  'range-min': '2026-10-29',
  'range-max': '2026-11-03',
  'predicted-duration': 6,
  'cycle-number': n,
});

const EMPTY_TODAY: TodayInfo = { stats: null, prediction: null, phase: null };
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
}

/** A fake backend: answers by method + URL, records every request. */
function fakeServer(initial: Backend, overrides: Record<string, () => Response> = {}) {
  const calls: Call[] = [];
  const state = { ...initial };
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
      case 'GET api/phases':
        return json(PHASES);
      case `GET api/today?today=${today}`:
        return json(state.today);
      case `GET api/forecast?today=${today}`:
        return json(state.forecast);
      case 'POST api/cycles': {
        const cycle = { id: 9, ...(body as object), length: null } as Cycle;
        state.records = { ...state.records, cycles: [cycle, ...state.records.cycles] };
        return json({ id: 9, records: state.records } satisfies Mutation);
      }
    }
    const put = /^PUT api\/cycles\/(\d+)$/.exec(key);
    if (put) {
      const id = Number(put[1]);
      const b = body as NewCycle;
      const length = b.end ? Math.round((Date.parse(b.end) - Date.parse(b.start)) / 86_400_000) + 1 : null;
      const cycle: Cycle = { id, start: b.start, end: b.end, length };
      state.records = { ...state.records, cycles: state.records.cycles.map((c) => (c.id === id ? cycle : c)) };
      return json({ id, records: state.records } satisfies Mutation);
    }
    const del = /^DELETE api\/cycles\/(\d+)$/.exec(key);
    if (del) {
      const id = Number(del[1]);
      state.records = { ...state.records, cycles: state.records.cycles.filter((c) => c.id !== id) };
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

const tabTo = async (w: VueWrapper, tab: string) => {
  await w.get(`[data-tab="${tab}"]`).trigger('click');
  await flushPromises();
};

beforeEach(() => {
  localStorage.clear();
  setLang('zh');
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('no data', () => {
  it('shows the empty states of the three screens', async () => {
    fakeServer({ records: { age: 44, cycles: [] }, today: EMPTY_TODAY, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    expect(w.get('[data-test="today-empty"]').text()).toContain('还没有周期记录');
    await tabTo(w, 'records');
    expect(w.get('[data-test="records-empty"]').text()).toContain('还没有记录，点击上方按钮添加');
    await tabTo(w, 'forecast');
    expect(w.get('[data-test="forecast-empty"]').text()).toContain('需要至少3条经期记录才能进行年度预测');
    expect(localStorage.getItem('yueyun.tab')).toBe('forecast');
  });

  it('adds a first record from Today, prefilled with today and no end', async () => {
    const { calls } = fakeServer({ records: { age: 44, cycles: [] }, today: EMPTY_TODAY, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    await w.get('[data-test="today-add"]').trigger('click');
    await flushPromises();
    const today = todayLocal();
    expect((w.get('[data-test="start"]').element as HTMLInputElement).value).toBe(today);
    expect((w.get('[data-test="end"]').element as HTMLInputElement).value).toBe('');
    expect(w.get('[data-test="end-hint"]').text()).toContain('进行中');
    await w.get('[data-test="cycle-form"]').trigger('submit');
    await flushPromises();
    expect(calls.find((c) => c.method === 'POST')).toEqual({
      method: 'POST',
      url: 'api/cycles',
      body: { start: today, end: null },
    });
    expect(w.find('[data-test="cycle-form"]').exists()).toBe(false);
    expect(w.findAll('[data-test="record"]')).toHaveLength(1);
    expect(w.get('[data-test="record-range"]').text()).toContain('进行中');
    // Today and the forecast were fetched again after the change.
    expect(calls.filter((c) => c.url.startsWith('api/today?')).length).toBe(2);
  });
});

describe('Today', () => {
  it('shows the phase, the bar and the knowledge', async () => {
    fakeServer({ records: { age: 44, cycles: CYCLES }, today: { stats: STATS, prediction: null, phase: phase() }, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    expect(w.get('[data-test="phase-name"]').text()).toBe('卵期');
    expect(w.get('[data-test="cycle-day"]').text()).toBe('8');
    expect(w.get('[data-test="days-until-next"]').text()).toBe('23');
    expect(w.get('[data-test="next-period"]').text()).toBe('10月31日');
    expect(w.find('[data-test="ongoing-hint"]').exists()).toBe(false);
    expect(w.find('[data-test="late-notice"]').exists()).toBe(false);
    const widths = w.findAll('[data-segment]').map((s) => (s.element as HTMLElement).style.width);
    expect(widths).toEqual(['20%', `${(8 / 30) * 100}%`, `${(4 / 30) * 100}%`, '40%']);
    expect(w.get('[data-segment="follicular"]').attributes('aria-current')).toBe('step');
    expect((w.get('[data-test="marker"]').element as HTMLElement).style.getPropertyValue('--at')).toBe(`${(7.5 / 30) * 100}%`);
    expect(w.get('[data-test="symptoms"]').text()).toContain('卵症状二');
    expect(w.get('[data-test="precautions"]').text()).toContain('卵注意一');
    expect(w.get('[data-test="relief"]').text()).toContain('卵缓解一');
    expect(w.get('[data-test="hormones"]').text()).toContain('卵激素');
  });

  it('folds the knowledge cards on every visit', async () => {
    fakeServer({ records: { age: 44, cycles: CYCLES }, today: { stats: STATS, prediction: null, phase: phase() }, forecast: EMPTY_FORECAST });
    const folds = ['hormones', 'symptoms', 'precautions', 'relief'];
    const isOpen = (w: VueWrapper, name: string) => (w.get(`[data-test="${name}"]`).element as HTMLDetailsElement).open;
    const w = await mountApp();
    expect(folds.map((name) => isOpen(w, name))).toEqual([false, false, false, false]);
    await w.get('[data-test="symptoms"] summary').trigger('click');
    expect(folds.map((name) => isOpen(w, name))).toEqual([false, true, false, false]);
    w.unmount();
    const again = await mountApp();
    expect(folds.map((name) => isOpen(again, name))).toEqual([false, false, false, false]);
  });

  it('shows the ongoing-period hint', async () => {
    const p = phase({ phase: 'menstruation', 'cycle-day': 2, 'is-ongoing-period': true, 'show-ongoing-hint': true });
    fakeServer({ records: { age: 44, cycles: CYCLES }, today: { stats: STATS, prediction: null, phase: p }, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    expect(w.get('[data-test="ongoing-hint"]').text()).toContain('经期进行中');
    expect(w.get('[data-phase]').attributes('data-phase')).toBe('menstruation');
  });

  it('shows a late period', async () => {
    const p = phase({ phase: 'luteal', 'cycle-day': 34, 'days-until-next': -4, 'is-late': true });
    fakeServer({ records: { age: 44, cycles: CYCLES }, today: { stats: STATS, prediction: null, phase: p }, forecast: EMPTY_FORECAST });
    const w = await mountApp();
    expect(w.get('[data-test="days-until-next"]').text()).toBe('+4');
    expect(w.text()).toContain('已推迟(天)');
    expect(w.get('[data-test="late-notice"]').text()).toBe('月经已推迟 4 天，如持续推迟建议关注');
    expect((w.get('[data-test="marker"]').element as HTMLElement).style.getPropertyValue('--at')).toBe('100%');
    setLang('en');
    await flushPromises();
    expect(w.get('[data-test="late-notice"]').text()).toContain('4 days late');
    expect(w.get('[data-test="phase-name"]').text()).toBe('Lut phase');
  });

  it('shows the server message when a request fails', async () => {
    fakeServer(
      { records: { age: 44, cycles: CYCLES }, today: EMPTY_TODAY, forecast: EMPTY_FORECAST },
      { [`GET api/today?today=${todayLocal()}`]: () => new Response('invalid today "x": expected YYYY-MM-DD', { status: 400 }) },
    );
    const w = await mountApp();
    expect(w.get('[role="alert"]').text()).toContain('invalid today "x": expected YYYY-MM-DD');
  });
});

describe('Records', () => {
  it('lists records with lengths, prefills the end from the average and deletes after confirmation', async () => {
    const { calls } = fakeServer({ records: { age: 44, cycles: CYCLES }, today: { stats: STATS, prediction: null, phase: phase() }, forecast: EMPTY_FORECAST });
    localStorage.setItem('yueyun.tab', 'records');
    const w = await mountApp();
    const rows = w.findAll('[data-test="record"]');
    expect(rows).toHaveLength(3);
    expect(rows[0].get('[data-test="record-range"]').text()).toBe('2026年10月1日 - 2026年10月6日');
    expect(rows[0].get('[data-test="record-meta"]').text()).toBe('经期 6 天 · 周期 31 天');
    expect(rows[0].get('[data-test="length-class"]').text()).toBe('正常');
    expect(rows[1].get('[data-test="length-class"]').text()).toBe('较短');
    expect(rows[2].get('[data-test="record-meta"]').text()).toBe('经期 7 天');
    expect(rows[2].get('[data-test="length-class"]').text()).toBe('较长');

    await w.get('[data-test="add"]').trigger('click');
    const today = todayLocal();
    expect((w.get('[data-test="start"]').element as HTMLInputElement).value).toBe(today);
    const [y, m, d] = today.split('-').map(Number);
    const end = new Date(y, m - 1, d + 5); // round(5.5) - 1
    expect((w.get('[data-test="end"]').element as HTMLInputElement).value).toBe(todayLocal(end));
    await w.get('[aria-label="关闭"]').trigger('click');

    await rows[1].get('[data-test="delete"]').trigger('click');
    expect(w.get('[role="alertdialog"]').text()).toContain('确定要删除这条记录吗？');
    await w.get('.confirm-ok').trigger('click');
    await flushPromises();
    expect(calls.some((c) => c.method === 'DELETE' && c.url === 'api/cycles/2')).toBe(true);
    expect(w.findAll('[data-test="record"]')).toHaveLength(2);
    expect(w.find('[role="alertdialog"]').exists()).toBe(false);
  });

  it('shows the server refusal inside the form after a translated label', async () => {
    fakeServer(
      { records: { age: 44, cycles: CYCLES }, today: { stats: STATS, prediction: null, phase: phase() }, forecast: EMPTY_FORECAST },
      { 'POST api/cycles': () => new Response('cycle 7: something the server refuses', { status: 400 }) },
    );
    localStorage.setItem('yueyun.tab', 'records');
    const w = await mountApp();
    await w.get('[data-test="add"]').trigger('click');
    await w.get('[data-test="start"]').setValue('2030-01-01');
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

describe('Form validation (nothing is sent)', () => {
  const writes = (calls: Call[]) => calls.filter((c) => c.method === 'POST' || c.method === 'PUT');

  async function openForm(edit?: number) {
    const server = fakeServer({ records: { age: 44, cycles: CYCLES }, today: { stats: STATS, prediction: null, phase: phase() }, forecast: EMPTY_FORECAST });
    localStorage.setItem('yueyun.tab', 'records');
    const w = await mountApp();
    if (edit === undefined) await w.get('[data-test="add"]').trigger('click');
    else await w.get(`[data-test="record"][data-id="${edit}"] [data-test="edit"]`).trigger('click');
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
    expect(writes(calls)).toEqual([{ method: 'POST', url: 'api/cycles', body: { start: '2030-11-05', end: '2030-11-05' } }]);
  });

  it('refuses a start date another record already has, but not the edited one', async () => {
    const { w, calls } = await openForm();
    await w.get('[data-test="start"]').setValue('2026-08-31');
    await w.get('[data-test="end"]').setValue('');
    await submit(w);
    expect(w.get('[data-test="form-error"]').text()).toBe('已有一条开始日期为 2026年8月31日 的记录');
    setLang('en');
    await flushPromises();
    expect(w.get('[data-test="form-error"]').text()).toBe('Another record already starts on Aug 31, 2026');
    expect(writes(calls)).toEqual([]);
    await w.get('[aria-label="Close"]').trigger('click');

    // Editing record 2 keeps its own start date.
    await w.get('[data-test="record"][data-id="2"] [data-test="edit"]').trigger('click');
    expect((w.get('[data-test="start"]').element as HTMLInputElement).value).toBe('2026-08-31');
    await w.get('[data-test="end"]').setValue('2026-09-04');
    await submit(w);
    expect(writes(calls)).toEqual([{ method: 'PUT', url: 'api/cycles/2', body: { start: '2026-08-31', end: '2026-09-04' } }]);
    expect(w.find('[data-test="cycle-form"]').exists()).toBe(false);

    // ...but cannot take another record's.
    await w.get('[data-test="record"][data-id="2"] [data-test="edit"]').trigger('click');
    await w.get('[data-test="start"]').setValue('2026-10-01');
    await w.get('[data-test="end"]').setValue('');
    await submit(w);
    expect(w.get('[data-test="form-error"]').text()).toBe('Another record already starts on Oct 1, 2026');
    expect(writes(calls)).toHaveLength(1);
  });
});

describe('Forecast', () => {
  it('lists the predictions with confidence, range and the trend', async () => {
    const forecast: ForecastInfo = {
      stats: STATS,
      predictions: [prediction(1, '2026-10-31', 'high'), prediction(2, '2026-12-01', 'medium'), prediction(3, '2027-01-01', 'low')],
    };
    fakeServer({ records: { age: 44, cycles: CYCLES }, today: { stats: STATS, prediction: null, phase: phase() }, forecast });
    localStorage.setItem('yueyun.tab', 'forecast');
    const w = await mountApp();
    const items = w.findAll('[data-test="prediction"]');
    expect(items).toHaveLength(3);
    expect(w.get('[data-test="schedule-count"]').text()).toBe('共预测 3 个周期，越远的预测不确定性越大');
    expect(items[0].get('[data-test="prediction-date"]').text()).toBe('2026年10月31日');
    expect(items[0].get('[data-test="prediction-period"]').text()).toBe('经期约 6 天，至 11月5日');
    expect(items.map((i) => i.get('[data-test="prediction-confidence"]').text())).toEqual(['高置信度', '中置信度', '低置信度']);
    expect(items[0].get('[data-test="prediction-cycle"]').text()).toBe('周期 31 天');
    expect(items[0].get('[data-test="prediction-range"]').text()).toBe('可能范围：10月29日 - 11月3日');
    expect(w.get('[data-test="trend"]').text()).toBe('当前周期趋势：周期在逐渐延长，预测已纳入这一趋势');
    await w.get('[data-lang="en"]').trigger('click');
    expect(items[0].get('[data-test="prediction-date"]').text()).toBe('Oct 31, 2026');
    expect(w.get('[data-test="trend"]').text()).toBe(
      'Current cycle trend: cycles are gradually getting longer; the forecast takes it into account',
    );
    expect(localStorage.getItem('yueyun.lang')).toBe('en');
  });
});
