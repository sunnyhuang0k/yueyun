import type {
  DeviceInfo,
  ForecastInfo,
  ImportResult,
  ImportPreview,
  JoinOutcome,
  Mutation,
  NewCycle,
  PairedDevice,
  PairingState,
  Phases,
  Records,
  Settings,
  SettingsUpdate,
  SyncOutcome,
  TakenVersion,
  TodayInfo,
} from './types';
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
/** Changes whenever the records change, here or by sync with another device. */
export const fetchRevision = (): Promise<{ revision: string }> => request('GET', 'api/revision');
export const fetchPhases = (): Promise<Phases> => request('GET', 'api/phases');
/** Statistics, next period and current phase as of `today` (the phone's local day). */
export const fetchToday = (today: string): Promise<TodayInfo> => request('GET', `api/today?${day(today)}`);
/** The periods expected within a year of `today`. */
export const fetchForecast = (today: string): Promise<ForecastInfo> => request('GET', `api/forecast?${day(today)}`);

export const addCycle = (cycle: NewCycle): Promise<Mutation> => request('POST', 'api/cycles', cycle);
export const updateCycle = (id: number, cycle: NewCycle): Promise<Mutation> =>
  request('PUT', `api/cycles/${encodeURIComponent(id)}`, cycle);
export const deleteCycle = (id: number): Promise<Mutation> => request('DELETE', `api/cycles/${encodeURIComponent(id)}`);

const conflictPath = (id: number): string => `api/conflicts/${encodeURIComponent(id)}`;

/** Settle the conflict on record `id`: its current version stays. */
export const keepConflict = (id: number): Promise<Mutation> => request('POST', `${conflictPath(id)}/keep`);
/** Settle the conflict on record `id`: `version` (its other one, exactly) becomes current. */
export const takeConflict = (id: number, version: TakenVersion): Promise<Mutation> =>
  request('POST', `${conflictPath(id)}/take`, version);

/**
 * Replace every record with those of a desktop `data.json`.  The file's
 * text is sent as is: the server says what is wrong with it, if anything.
 */
export async function importDesktop(text: string): Promise<ImportResult> {
  const response = await send('POST', 'api/import', text);
  return (await response.json()) as ImportResult;
}

/** Validate a desktop file and describe a restore without changing data. */
export async function previewDesktop(text: string): Promise<ImportPreview> {
  const response = await send('POST', 'api/import/preview', text);
  return (await response.json()) as ImportPreview;
}

export interface ExportFile {
  text: string;
  filename: string;
}

/** The records as a desktop `data.json`, with the name the server gives it. */
export async function exportDesktop(today: string): Promise<ExportFile> {
  const response = await send('GET', `api/export?${day(today)}`);
  const filename = dispositionFilename(response.headers.get('Content-Disposition')) ?? `yueyun-${today}.json`;
  return { text: new TextDecoder().decode(await response.arrayBuffer()), filename };
}

// --- This device, paired devices, pairing ---------------------------------

export const fetchSettings = (): Promise<Settings> => request('GET', 'api/settings');
/** Set (or clear, with null) the user's date of birth; answers the records. */
export const saveBirth = (birth: string | null): Promise<Records> => request('PUT', 'api/birth', { birth });
export const saveSettings = (settings: SettingsUpdate): Promise<Settings> => request('PUT', 'api/settings', settings);
/** Remember a backup only after the native writer has read it back intact. */
export const recordBackup = (date: string): Promise<Settings> => request('PUT', 'api/settings/last-backup', { date });

const devicePath = (id: string): string => `api/devices/${encodeURIComponent(id)}`;

export const fetchDevices = (): Promise<PairedDevice[]> => request('GET', 'api/devices');
/** Forget a paired device; answers the devices left. */
export const unpairDevice = (id: string): Promise<PairedDevice[]> => request('DELETE', devicePath(id));
export const syncDevice = (id: string): Promise<SyncOutcome> => request('POST', `${devicePath(id)}/sync`);

export const fetchPairing = (): Promise<PairingState> => request('GET', 'api/pairing');
/** A new one-time code for another device to pair with this one. */
export const startPairing = (): Promise<PairingState> => request('POST', 'api/pairing');
export const cancelPairing = (): Promise<PairingState> => request('DELETE', 'api/pairing');
/** This user's answer to the device asking to pair. */
export const answerPairing = (accept: boolean): Promise<{ device: DeviceInfo }> =>
  request('POST', 'api/pairing/answer', { accept });
/** Pair with the device showing `code`; answers once its user decided (minutes at most). */
export const joinPairing = (code: string): Promise<JoinOutcome> => request('POST', 'api/pairing/join', { code });

/** The QR image of the current code; `expiresAt` makes each new code a new URL. */
export const pairingQrUrl = (expiresAt: number): string => `api/pairing/qr.svg?v=${encodeURIComponent(expiresAt)}`;
