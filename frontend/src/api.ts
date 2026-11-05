import type { ForecastInfo, ImportResult, Mutation, NewCycle, Phases, Records, TodayInfo } from './types';
import { dispositionFilename } from './download';

// Every URL is RELATIVE (no leading `/`): it resolves against the page,
// so the app works at the root of a host and behind a path prefix such
// as vigil-ui's `/serve/~<entity-id>/yueyun/` preview tab.

/** A request the server answered with an error status; its plain-text body is the message. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly serverMessage: string,
  ) {
    super(serverMessage || `HTTP ${status}`);
    this.name = 'ApiError';
  }
}

async function send(method: string, url: string, body?: string): Promise<Response> {
  const response =
    body === undefined
      ? await fetch(url, method === 'GET' ? undefined : { method })
      : await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body });
  if (!response.ok) {
    throw new ApiError(response.status, (await response.text()).trim());
  }
  return response;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await send(method, url, body === undefined ? undefined : JSON.stringify(body));
  return (await response.json()) as T;
}

const day = (today: string): string => `today=${encodeURIComponent(today)}`;

export const fetchRecords = (): Promise<Records> => request('GET', 'api/records');
export const fetchPhases = (): Promise<Phases> => request('GET', 'api/phases');
/** Statistics, next period and current phase as of `today` (the phone's local day). */
export const fetchToday = (today: string): Promise<TodayInfo> => request('GET', `api/today?${day(today)}`);
/** The periods expected within a year of `today`. */
export const fetchForecast = (today: string): Promise<ForecastInfo> => request('GET', `api/forecast?${day(today)}`);

export const addCycle = (cycle: NewCycle): Promise<Mutation> => request('POST', 'api/cycles', cycle);
export const updateCycle = (id: number, cycle: NewCycle): Promise<Mutation> =>
  request('PUT', `api/cycles/${encodeURIComponent(id)}`, cycle);
export const deleteCycle = (id: number): Promise<Mutation> => request('DELETE', `api/cycles/${encodeURIComponent(id)}`);

/**
 * Replace every record with those of a desktop `data.json`.  The file's
 * text is sent as is: the server says what is wrong with it, if anything.
 */
export async function importDesktop(text: string): Promise<ImportResult> {
  const response = await send('POST', 'api/import', text);
  return (await response.json()) as ImportResult;
}

export interface ExportFile {
  blob: Blob;
  filename: string;
}

/** The records as a desktop `data.json`, with the name the server gives it. */
export async function exportDesktop(today: string): Promise<ExportFile> {
  const response = await send('GET', `api/export?${day(today)}`);
  const filename = dispositionFilename(response.headers.get('Content-Disposition')) ?? `yueyun-${today}.json`;
  return { blob: await response.blob(), filename };
}
