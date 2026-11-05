// Shapes of the backend's JSON (see src/server/mod.rs).  Field names are
// kebab-case, dates are `YYYY-MM-DD` local calendar days.

export type Lang = 'zh' | 'en';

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
  /** Newest first. */
  cycles: Cycle[];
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

export interface TodayInfo {
  stats: Stats | null;
  prediction: Prediction | null;
  phase: CurrentPhase | null;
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
  precautions: LocalizedList;
  relief: LocalizedList;
}

export type Phases = Record<PhaseId, PhaseKnowledge>;
