// Application state: what the server sent, and the one way to change
// the records (every change answers the whole record list, which
// replaces ours, then the computed views are fetched again for today).
// Created once by App.vue and handed to components by inject.

import { inject, reactive, type InjectionKey } from 'vue';
import * as api from './api';
import { todayLocal } from './dates';
import type { ForecastInfo, Mutation, NewCycle, Phases, Records, RecordVersion, TodayInfo } from './types';

/** One request's outcome: its value, whether it is running, its failure. */
export interface Loaded<T> {
  value: T | null;
  loading: boolean;
  error: unknown;
}

export const loaded = <T>(): Loaded<T> => ({ value: null, loading: false, error: null });

/** How often the page asks whether the records changed (by sync). */
export const FOLLOW_MS = 3000;

export interface AppData {
  /** The phone's local day, `YYYY-MM-DD`, sent to every dated request. */
  today: string;
  records: Loaded<Records>;
  phases: Loaded<Phases>;
  todayInfo: Loaded<TodayInfo>;
  forecast: Loaded<ForecastInfo>;
}

/** Run `get` into `slot`: its value on success, its failure otherwise. */
export async function fill<T>(slot: Loaded<T>, get: () => Promise<T>): Promise<void> {
  slot.loading = true;
  try {
    slot.value = await get();
    slot.error = null;
  } catch (e) {
    slot.error = e;
  } finally {
    slot.loading = false;
  }
}

export function createStore(now: () => Date = () => new Date()) {
  const data = reactive<AppData>({
    today: todayLocal(now()),
    records: loaded(),
    phases: loaded(),
    todayInfo: loaded(),
    forecast: loaded(),
  });

  /** The views that depend on today and on the records. */
  const loadComputed = (): Promise<unknown> =>
    Promise.all([
      fill(data.todayInfo, () => api.fetchToday(data.today)),
      fill(data.forecast, () => api.fetchForecast(data.today)),
    ]);

  async function load(): Promise<void> {
    data.today = todayLocal(now());
    await Promise.all([
      fill(data.records, api.fetchRecords),
      fill(data.phases, api.fetchPhases),
      loadComputed(),
    ]);
  }

  /** Back on screen: a new day changes the phase and the forecast. */
  async function refreshDay(): Promise<void> {
    const today = todayLocal(now());
    if (today === data.today) return;
    data.today = today;
    await loadComputed();
  }

  function setRecords(records: Records): Promise<unknown> {
    data.records.value = records;
    data.records.error = null;
    return loadComputed();
  }

  /** Run a change of the records; throws the server's refusal for the caller to show. */
  async function change(action: () => Promise<Mutation>): Promise<number> {
    const mutation = await action();
    await setRecords(mutation.records);
    return mutation.id;
  }

  const add = (cycle: NewCycle) => change(() => api.addCycle(cycle));
  const update = (id: number, cycle: NewCycle) => change(() => api.updateCycle(id, cycle));
  const remove = (id: number) => change(() => api.deleteCycle(id));
  /** Settle a sync conflict: keep the version in effect… */
  const keepCurrent = (id: number) => change(() => api.keepConflict(id));
  /** …or make the other one current (sent back exactly as the server noted it). */
  const takeOther = (id: number, version: RecordVersion) =>
    change(() => api.takeConflict(id, { start: version.start, end: version.end, deleted: version.deleted }));

  /** Replace every record with a desktop file's; answers how many came in. */
  async function importFile(text: string): Promise<number> {
    const result = await api.importDesktop(text);
    await setRecords(result.records);
    return result.imported;
  }

  const exportFile = () => api.exportDesktop(data.today);

  /**
   * Records also change by sync with another device: while the page is
   * shown, ask every few seconds whether they changed, and if so fetch
   * them again, quietly (what is shown stays until the new data is here;
   * a failed check is tried again at the next one).
   */
  let revision: string | null = null;
  let following: ReturnType<typeof setInterval> | undefined;

  async function checkRevision(): Promise<void> {
    if (document.visibilityState !== 'visible') return;
    let current: string;
    try {
      current = (await api.fetchRevision()).revision;
    } catch {
      return; // Tried again at the next check.
    }
    const first = revision === null;
    if (current === revision) return;
    revision = current;
    if (first) return;
    try {
      const [records, todayInfo, forecast] = await Promise.all([
        api.fetchRecords(),
        api.fetchToday(data.today),
        api.fetchForecast(data.today),
      ]);
      data.records.value = records;
      data.todayInfo.value = todayInfo;
      data.forecast.value = forecast;
    } catch {
      revision = null; // Not taken in: fetch again at the next check.
    }
  }

  /** Load everything, then follow changes (the revision is taken first, so none is missed in between). */
  async function start(): Promise<void> {
    stopFollowing();
    await checkRevision();
    following = setInterval(() => void checkRevision(), FOLLOW_MS);
    await load();
  }

  function stopFollowing(): void {
    clearInterval(following);
    following = undefined;
  }

  /** The user's date of birth (null: forget it). */
  async function setBirth(birth: string | null): Promise<void> {
    await setRecords(await api.saveBirth(birth));
  }

  return { data, load, refreshDay, add, update, remove, keepCurrent, takeOther, importFile, exportFile, setBirth, start, stopFollowing, checkRevision };
}

export type Store = ReturnType<typeof createStore>;

export const STORE: InjectionKey<Store> = Symbol('yueyun-store');

export function useStore(): Store {
  const store = inject(STORE);
  if (!store) throw new Error('yueyun store not provided');
  return store;
}
