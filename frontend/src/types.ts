// Shapes of the backend's JSON (see src/server/mod.rs).  Field names are
// kebab-case, dates are `YYYY-MM-DD` local calendar days.

export type Lang = 'zh' | 'en' | 'fr';

export type Localized = Record<Lang, string>;
export type LocalizedList = Record<Lang, string[]>;

export interface Cycle {
  id: number;
  start: string;
  end: string | null;
  /** Period length in days, end included; null while ongoing. */
  length: number | null;
}

export interface Records {
  age: number;
  /** The user's date of birth, `YYYY-MM-DD`, if given (synced). */
  birth: string | null;
  /** Newest first. */
  cycles: Cycle[];
  /** Records changed differently on two devices before they synced. */
  conflicts: Conflict[];
  /** The same period recorded on two devices (same start day). */
  duplicates: Duplicate[];
}

/** One version of a record, as some device made it. */
export interface RecordVersion {
  start: string;
  end: string | null;
  deleted: boolean;
  /** When it was made, ms since the epoch; null if unknown. */
  at: number | null;
  /** The name of the device that made it; null if unknown here. */
  by: string | null;
}

/** Record `id`: the version in effect, and the one that lost. */
export interface Conflict {
  id: number;
  current: RecordVersion;
  other: RecordVersion;
}

export interface CycleVersion extends RecordVersion {
  id: number;
}

/** Two records of one period: `shown` is in the list, `hidden` is not. */
export interface Duplicate {
  shown: CycleVersion;
  hidden: CycleVersion;
}

/** A conflict's other version, sent back to make it the current one. */
export interface TakenVersion {
  start: string;
  end: string | null;
  deleted: boolean;
}

export interface NewCycle {
  start: string;
  end: string | null;
}

export interface Mutation {
  id: number;
  records: Records;
}

export interface ImportResult {
  imported: number;
  records: Records;
}

export interface ImportPreview {
  /** When the file was made, ms since the epoch; null if it does not say. */
  'last-saved': number | null;
  imported: number;
  current: number;
  /** Records changed on this device after the backup: restoring loses these changes. */
  newer: boolean;
}

export type Trend = 'lengthening' | 'shortening' | 'stable';
export type Confidence = 'high' | 'medium' | 'low';
export type PhaseId = 'menstruation' | 'follicular' | 'ovulation' | 'luteal';

export const PHASE_IDS: readonly PhaseId[] = ['menstruation', 'follicular', 'ovulation', 'luteal'];

export interface Stats {
  'avg-cycle-length': number;
  'avg-period-length': number;
  'cycle-variation': number;
  /** Days between consecutive starts, newest first. */
  'cycle-lengths': number[];
  trend: Trend;
  'trend-diff': number;
}

export interface Prediction {
  date: string;
  'predicted-cycle-length': number;
  confidence: Confidence;
  'range-min': string;
  'range-max': string;
  'predicted-duration': number;
}

export interface YearlyPrediction extends Prediction {
  'end-date': string;
  'cycle-number': number;
}

export interface CurrentPhase {
  phase: PhaseId;
  'cycle-day': number;
  'days-until-next': number;
  'next-period-date': string;
  'ovulation-day': number;
  'avg-cycle-length': number;
  'menstruation-end': number;
  'follicular-end': number;
  'ovulation-end': number;
  'is-late': boolean;
  'is-ongoing-period': boolean;
  'show-ongoing-hint': boolean;
}

export type StageId = 'not-enough' | 'no-change' | 'early' | 'late' | 'post';

/** Where in the menopausal transition, judged from the records (STRAW+10). */
export interface Stage {
  stage: StageId;
  /** Recent cycle lengths looked at. */
  cycles: number;
  /** Times consecutive recent cycles differed by 7 days or more. */
  'variable-pairs': number;
  /** Longest stretch without a period within the last year, in days. */
  'longest-gap': number;
  'since-last': number;
}

export type SignId = 'bleeding-after-menopause' | 'frequent-periods' | 'long-bleeding';

/** A bleeding pattern in the records worth a doctor's opinion. */
export interface Sign {
  sign: SignId;
  /** Days without a period before the last one, the last cycle's length, or the last period's length. */
  days: number;
}

export interface TodayInfo {
  stats: Stats | null;
  prediction: Prediction | null;
  phase: CurrentPhase | null;
  stage: Stage;
  signs: Sign[];
}

export interface ForecastInfo {
  stats: Stats | null;
  predictions: YearlyPrediction[] | null;
}

export interface PhaseKnowledge {
  emoji: string;
  name: Localized;
  description: Localized;
  'hormone-info': Localized;
  symptoms: LocalizedList;
  relief: LocalizedList;
}

export type Phases = Record<PhaseId, PhaseKnowledge>;

// --- Devices, sync and pairing ------------------------------------------

/** A device: its public key (64 hex digits) and the name its user gave it. */
export interface DeviceInfo {
  id: string;
  name: string;
}

export interface Settings {
  /** This device. */
  device: DeviceInfo;
  /** Relay server URLs; empty for the n0 public relays. */
  relays: string[];
  /** Whether sync runs on this device. */
  sync: boolean;
  'relay-connected': boolean;
  /** The program's version. */
  version: string;
  /** Local day of the last file written and verified on this device. */
  'last-backup': string | null;
}

export interface SettingsUpdate {
  name: string;
  relays: string[];
}

export interface PairedDevice extends DeviceInfo {
  /** Last successful sync, ms since the epoch; null if never. */
  'last-seen': number | null;
  /** Why the last sync attempt failed, if it did. */
  error: string | null;
}

export type SyncOutcome = { outcome: 'synced'; changed: boolean } | { outcome: 'unreachable'; detail: string };

export interface Invitation {
  code: string;
  /** ms since the epoch. */
  'expires-at': number;
  /** The device asking to pair with this code, waiting for an answer. */
  request: DeviceInfo | null;
}

export interface PairingState {
  invitation: Invitation | null;
}

export type Refusal = 'expired' | 'invalid' | 'busy' | 'refused' | 'no-answer';

export type JoinOutcome =
  | { outcome: 'paired'; device: DeviceInfo }
  | { outcome: 'refused'; refusal: Refusal }
  | { outcome: 'unreachable'; detail: string };
