<script setup lang="ts">
// Today: one main card — the days until the next period (or late by), the
// days it is expected on and how long it should last, then the phase, the cycle day and where today sits
// among the four phases — and below it, folded, what deserves a doctor,
// the stage of the transition and what the phase means (hormones,
// symptoms, precautions, relief).
import { computed } from 'vue';
import { showKnowledge } from '../prefs';
import { addDays, formatDayNear, yearsBetween } from '../dates';
import { daysAround, daysText, lang, localList, localText, phaseBarName, t, textAround, type MessageKey } from '../i18n';
import { useStore } from '../state';
import { PHASE_IDS, type CurrentPhase, type PhaseId, type SignId, type StageId } from '../types';
import AppIcon from './AppIcon.vue';
import LoadState from './LoadState.vue';
import PhaseIcon from './PhaseIcon.vue';

defineEmits<{ add: [] }>();

const store = useStore();
const data = store.data;

const info = computed(() => data.todayInfo.value);
const phase = computed<CurrentPhase | null>(() => info.value?.phase ?? null);
const knowledge = computed(() => (phase.value && data.phases.value ? data.phases.value[phase.value.phase] : null));
const ready = computed(() => info.value !== null && data.phases.value !== null);
const error = computed(() => data.todayInfo.error ?? data.phases.error);
const loading = computed(() => data.todayInfo.loading || data.phases.loading);

/** The stages that are a change: the only ones shown (a young user with
 *  regular periods never reads about perimenopause). */
type ChangeStage = Exclude<StageId, 'not-enough' | 'no-change'>;
const STAGE_NAMES: Record<ChangeStage, MessageKey> = {
  early: 'stageEarly',
  late: 'stageLate',
  post: 'stagePost',
};

const stage = computed(() => {
  const s = info.value?.stage ?? null;
  return s && s.stage in STAGE_NAMES ? { ...s, stage: s.stage as ChangeStage } : null;
});

/** The phase knowledge cards, unless turned off in Settings. */
const knowledgeShown = showKnowledge;

const SIGN_TEXTS: Record<SignId, MessageKey> = {
  'bleeding-after-menopause': 'signBleedingAfterMenopause',
  'frequent-periods': 'signFrequentPeriods',
  'long-bleeding': 'signLongBleeding',
};

/** Bleeding patterns worth a doctor's opinion; none most of the time. */
const signs = computed(() => info.value?.signs ?? []);
const urgent = computed(() => signs.value.some((s) => s.sign === 'bleeding-after-menopause'));

/** What the records cannot show but also deserves a doctor. */
const ALSO_KEYS: readonly MessageKey[] = ['signsAlsoHeavy', 'signsAlsoBetween', 'signsAlsoSex'];

const stageWhy = computed(() => {
  const s = stage.value;
  if (!s) return '';
  const params = { n: s.cycles, k: s['variable-pairs'], days: s.stage === 'post' ? s['since-last'] : s['longest-gap'] };
  switch (s.stage) {
    case 'early':
      return t('stageWhyEarly', params);
    case 'late':
      return t('stageWhyLate', params);
    case 'post':
      return t('stageWhyPost', params);
  }
});

/** Under this age, changes of the cycle may well have other causes. */
const YOUNG_AGE = 40;

/** The user's age, if she gave her date of birth (Settings). */
const age = computed(() => {
  const birth = data.records.value?.birth;
  return birth ? yearsBetween(birth, data.today) : null;
});

/** Changes seen while young: worth a doctor's opinion. */
const youngWithChanges = computed(() => stage.value !== null && age.value !== null && age.value < YOUNG_AGE);

const lateBy = computed(() => (phase.value ? Math.abs(phase.value['days-until-next']) : 0));

/** The big number: days until the next period, or days late (never negative). */
const countdown = computed(() => {
  const p = phase.value;
  if (!p) return 0;
  return p['is-late'] ? lateBy.value : p['days-until-next'];
});

/**
 * How long the next period should last: the forecast's first prediction,
 * else the average period rounded as the desktop app does.  Its start
 * stays Today's own next-period date (the desktop app's two algorithms
 * may differ by a day; neither is changed).
 */
const nextDuration = computed<number | null>(() => {
  const first = data.forecast.value?.predictions?.[0];
  if (first) return first['predicted-duration'];
  const avg = info.value?.stats?.['avg-period-length'];
  return avg ? Math.round(avg) : null;
});

/** "11月30日 – 12月4日": the expected days; the end's year only when it differs from the start's. */
const nextRange = computed(() => {
  const p = phase.value;
  const days = nextDuration.value;
  if (!p || days === null) return null;
  const start = p['next-period-date'];
  const end = addDays(start, days - 1);
  return t('dayRange', { from: formatDayNear(start, lang.value, data.today), to: formatDayNear(end, lang.value, start) });
});

/** "天" / "days" after the big number. */
const countdownUnit = computed(() => daysAround(countdown.value)[1]);

/** "周期第 " and " 天" around the cycle day. */
const cycleDayText = computed(() => textAround('cycleDayN', 'n'));

/** Share of the average cycle (in %) between two cycle days. */
const share = (from: number, to: number, avg: number): number => Math.max(0, ((to - from) / avg) * 100);

const segments = computed(() => {
  const p = phase.value;
  if (!p) return [];
  const avg = p['avg-cycle-length'];
  const ends: Record<PhaseId, [number, number]> = {
    menstruation: [0, p['menstruation-end']],
    follicular: [p['menstruation-end'], p['follicular-end']],
    ovulation: [p['follicular-end'], p['ovulation-end']],
    luteal: [p['ovulation-end'], avg],
  };
  return PHASE_IDS.map((id) => ({ id, width: share(ends[id][0], ends[id][1], avg) }));
});

/** Where today sits on the bar, in % (desktop: centre of the day, capped at the end). */
const markerAt = computed(() => {
  const p = phase.value;
  return p ? Math.min(((p['cycle-day'] - 0.5) / p['avg-cycle-length']) * 100, 100) : 0;
});

const retry = () => void store.load();
</script>

<template>
  <section class="today" :aria-label="t('tabToday')">
    <header class="screen-head">
      <h2 class="screen-title" data-test="today-date">{{ formatDayNear(data.today, lang, data.today, true) }}</h2>
    </header>

    <LoadState :loading="loading" :error="error" :ready="ready" @retry="retry">
      <div v-if="!phase" class="card empty rise" data-test="today-empty">
        <div class="orb"><AppIcon name="calendar" /></div>
        <h2>{{ t('todayEmptyTitle') }}</h2>
        <p>{{ t('todayEmptyText') }}</p>
        <button type="button" class="btn btn-primary" data-test="today-add" @click="$emit('add')">
          <AppIcon name="plus" />{{ t('addRecord') }}
        </button>
      </div>

      <div v-else-if="knowledge" class="stack" :class="`phase-${phase.phase}`" :data-phase="phase.phase">
        <!-- The main card: the countdown first, then the expected day, then
             the phase and the cycle, quieter -->
        <article class="card hero rise" :class="{ late: phase['is-late'] }" style="--i: 0" data-test="hero">
          <div class="hero-top">
            <div class="hero-main">
              <p class="eyebrow hero-label" data-test="countdown-label">{{ phase['is-late'] ? t('daysLate') : t('daysUntilNext') }}</p>
              <p class="hero-count">
                <span class="hero-number" data-test="days-until-next">{{ countdown }}</span><span class="hero-unit">{{ countdownUnit }}</span>
              </p>
            </div>
            <!-- The phase's picture in its soft glow: warmth, not information -->
            <div class="hero-orb" aria-hidden="true">
              <PhaseIcon :phase="phase.phase" class="hero-icon" data-test="phase-icon" />
            </div>
          </div>
          <!-- Late: the day it was due only.  Otherwise the days expected,
               and how many (the whole card's width: it is a long line) -->
          <p v-if="phase['is-late'] || !nextRange || nextDuration === null" class="hero-next">
            <span class="hero-next-label">{{ phase['is-late'] ? t('nextPeriodWas') : t('nextPeriod') }}</span> <span class="date-strong" data-test="next-period">{{ formatDayNear(phase['next-period-date'], lang, data.today) }}</span>
          </p>
          <p v-else class="hero-next">
            <span class="hero-next-label">{{ t('nextPeriodExpected') }}</span> <span class="date-strong" data-test="next-period">{{ nextRange }}</span><span class="hero-next-days" data-test="next-duration"> · {{ t('aboutDays', { days: daysText(nextDuration) }) }}</span>
          </p>

          <div class="phase-row">
            <div class="phase-text">
              <p class="phase-line">
                <span class="phase-name"><span class="phase-dot" aria-hidden="true" /><span data-test="phase-name">{{ localText(knowledge.name) }}</span></span>
                <span class="phase-day">{{ cycleDayText[0] }}<span class="phase-day-n" data-test="cycle-day">{{ phase['cycle-day'] }}</span>{{ cycleDayText[1] }}</span>
              </p>
              <p class="phase-desc" data-test="phase-description">{{ localText(knowledge.description) }}</p>
            </div>
          </div>

          <!-- Where today sits among the four phases -->
          <div class="progress" role="group" :aria-label="t('progressTitle')" data-test="progress">
            <div class="track">
              <div class="bar">
                <div
                  v-for="s in segments"
                  :key="s.id"
                  class="segment"
                  :class="`phase-${s.id}`"
                  :style="{ width: `${s.width}%` }"
                  :data-segment="s.id"
                  :aria-current="s.id === phase.phase ? 'step' : undefined"
                />
              </div>
              <span class="marker" :style="{ '--at': `${markerAt}%` }" data-test="marker"><span class="marker-tip" /></span>
            </div>
            <ul class="legend" data-test="legend">
              <li v-for="id in PHASE_IDS" :key="id" :class="[`phase-${id}`, { current: id === phase.phase }]" :data-legend="id">
                <span class="legend-dot" aria-hidden="true" />{{ phaseBarName(id) }}
              </li>
            </ul>
          </div>

          <p v-if="phase['is-late']" class="notice notice-amber late-notice" data-test="late-notice">
            <AppIcon name="alert" class="icon-s" />{{ t('lateNotice', { n: lateBy }) }}
          </p>
        </article>

        <p v-if="phase['show-ongoing-hint']" class="notice notice-rose rise" style="--i: 1" data-test="ongoing-hint">
          <AppIcon name="drop" class="icon-s" />{{ t('ongoingHint') }}
        </p>

        <!-- Worth a doctor's opinion: only when the records show it; why, when tapped -->
        <details v-if="signs.length" class="card fold signs rise" style="--i: 2" data-test="signs">
          <summary class="fold-head">
            <span class="chip-icon fold-chip tint-amber"><AppIcon name="alert" /></span>
            <div class="signs-head">
              <h3>{{ t('signsTitle') }}</h3>
              <p v-for="s in signs" :key="s.sign" class="sign" :data-sign="s.sign">{{ t(SIGN_TEXTS[s.sign], { days: s.days }) }}</p>
            </div>
            <AppIcon name="chevron" class="fold-arrow" />
          </summary>
          <div class="fold-body">
            <p v-if="urgent" class="notice notice-amber signs-urgent" data-test="signs-urgent">
              <AppIcon name="alert" class="icon-s" />{{ t('signsUrgent') }}
            </p>
            <p class="body-text">{{ t('signsWhy') }}</p>
            <p class="body-text signs-also">{{ t('signsAlso') }}</p>
            <ul class="dotted">
              <li v-for="key in ALSO_KEYS" :key="key">{{ t(key) }}</li>
            </ul>
            <p class="fold-note">{{ t('signsSource') }}</p>
          </div>
        </details>

        <!-- The stage of the transition, only once the records show a change
             (folded: why, and what it is worth) -->
        <details v-if="stage" class="card fold rise" style="--i: 3" :data-stage="stage.stage" data-test="stage">
          <summary class="fold-head">
            <span class="chip-icon fold-chip tint-rose"><AppIcon name="trend" /></span>
            <h3>{{ t(STAGE_NAMES[stage.stage]) }}</h3>
            <AppIcon name="chevron" class="fold-arrow" />
          </summary>
          <div class="fold-body">
            <p class="body-text" data-test="stage-why">{{ stageWhy }}</p>
            <p v-if="age !== null" class="body-text stage-age" data-test="stage-age">{{ t('stageAge', { n: age }) }}</p>
            <p v-if="youngWithChanges" class="notice notice-amber stage-young" data-test="stage-young">
              <AppIcon name="alert" class="icon-s" />{{ t('stageYoung') }}
            </p>
            <p class="fold-note">{{ t('stageDisclaimer') }}</p>
          </div>
        </details>

        <!-- What the phase means: one card, four folded rows, opened on
             demand, never remembered; hidden when turned off in Settings -->
        <section v-if="knowledgeShown" class="card card-flush hairlines knowledge rise" style="--i: 4" data-test="knowledge">
          <details class="fold" data-test="hormones">
            <summary class="fold-head">
              <span class="chip-icon fold-chip tint-purple"><AppIcon name="activity" /></span>
              <h3>{{ t('hormones') }}</h3>
              <AppIcon name="chevron" class="fold-arrow" />
            </summary>
            <div class="fold-body">
              <p class="body-text">{{ localText(knowledge['hormone-info']) }}</p>
            </div>
          </details>

          <details class="fold" data-test="symptoms">
            <summary class="fold-head">
              <span class="chip-icon fold-chip phase-chip"><PhaseIcon :phase="phase.phase" class="chip-phase-icon" /></span>
              <h3>{{ t('symptoms') }}</h3>
              <AppIcon name="chevron" class="fold-arrow" />
            </summary>
            <ul class="fold-body badges">
              <li v-for="(s, i) in localList(knowledge.symptoms)" :key="i" class="badge">{{ s }}</li>
            </ul>
          </details>

          <details class="fold" data-test="precautions">
            <summary class="fold-head">
              <span class="chip-icon fold-chip tint-amber"><AppIcon name="alert" /></span>
              <h3>{{ t('precautions') }}</h3>
              <AppIcon name="chevron" class="fold-arrow" />
            </summary>
            <ol class="fold-body numbered">
              <li v-for="(item, i) in localList(knowledge.precautions)" :key="i">
                <span class="num" aria-hidden="true">{{ i + 1 }}</span><span>{{ item }}</span>
              </li>
            </ol>
          </details>

          <details class="fold" data-test="relief">
            <summary class="fold-head">
              <span class="chip-icon fold-chip tint-teal"><AppIcon name="heart" /></span>
              <h3>{{ t('relief') }}</h3>
              <AppIcon name="chevron" class="fold-arrow" />
            </summary>
            <ul class="fold-body dotted">
              <li v-for="(item, i) in localList(knowledge.relief)" :key="i">{{ item }}</li>
            </ul>
          </details>
        </section>
      </div>
    </LoadState>
  </section>
</template>

<style scoped>
/* --- Main card ------------------------------------------------------ */

.hero { --bar: 0.625rem; position: relative; overflow: hidden; padding: var(--s-5); }

/* A soft moon of the phase colour rising behind the orb, top right. */
.hero::before {
  content: '';
  position: absolute;
  top: -7rem;
  right: -6rem;
  width: 18rem;
  height: 18rem;
  border-radius: var(--r-full);
  background: radial-gradient(circle, var(--phase-soft) 0%, transparent 68%);
  pointer-events: none;
}

.hero > * { position: relative; }

.hero-top { display: flex; align-items: center; gap: var(--s-4); }

.hero-main { flex: 1; min-width: 0; }

.hero-label { color: var(--muted); }

.hero-count { margin-top: var(--s-1); color: var(--muted); white-space: pre; }

/* The one big number of the app: light serif, rose to wine. */
.hero-number {
  font-family: var(--font-display);
  font-size: var(--fs-hero);
  font-weight: var(--fw-regular);
  font-variant-numeric: lining-nums tabular-nums;
  line-height: var(--lh-tight);
  letter-spacing: -0.02em;
  background: linear-gradient(160deg, var(--title-from), var(--title-to));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.hero-unit { font-size: var(--fs-l); }

.hero-next { margin-top: var(--s-2); }

.hero-next .date-strong { white-space: nowrap; }

.hero-next-label, .hero-next-days { color: var(--muted); font-size: var(--fs-s); }

.hero-next-days { white-space: nowrap; }

/* Late: the number and its label in amber, the words say it. */
.hero.late .hero-label, .hero.late .hero-unit { color: var(--amber-ink); }

.hero.late .hero-number { background-image: linear-gradient(160deg, var(--amber-from), var(--amber-ink)); }

/* The phase picture, smaller than the number, in a glowing pearl. */
.hero-orb {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--orb);
  height: var(--orb);
  border-radius: var(--r-full);
  background: radial-gradient(circle at 35% 30%, var(--card-solid), var(--phase-soft) 70%);
  box-shadow: 0 0 0 0.3125rem var(--card-edge), 0 10px 28px var(--phase-soft);
}

.hero-icon { width: calc(var(--orb) * 0.56); height: calc(var(--orb) * 0.56); }

/* Phase and cycle day: secondary, under a faint line. */
.phase-row {
  margin-top: var(--s-5);
  padding-top: var(--s-4);
  border-top: var(--hairline) solid var(--line-soft);
}

.phase-text { flex: 1; min-width: 0; }

.phase-line { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; column-gap: var(--s-3); }

.phase-name { display: inline-flex; align-items: center; gap: var(--s-2); color: var(--phase-ink); font-size: var(--fs-m); font-weight: var(--fw-semi); }

.phase-dot { width: var(--dot); height: var(--dot); border-radius: var(--r-full); background: var(--phase); box-shadow: 0 0 0 0.1875rem var(--phase-soft); }

.phase-day { color: var(--muted); font-size: var(--fs-s); }

.phase-day-n { color: var(--ink-strong); font-weight: var(--fw-semi); }

.phase-desc { margin-top: var(--s-1); padding-left: calc(var(--dot) + var(--s-2)); color: var(--muted); font-size: var(--fs-s); line-height: var(--lh-snug); }

/* Phase bar, today's marker on it, the legend under it. */
.progress { margin-top: var(--s-4); }

.track { position: relative; padding: var(--s-1) 0; }

.bar { display: flex; height: var(--bar); overflow: hidden; border-radius: var(--r-full); }

/* A hairline of paper between two phases (inside the box: widths stay exact). */
.segment { flex: none; min-width: 0; background: var(--phase); }

.segment + .segment { border-left: var(--stroke) solid var(--card-solid); }

.marker {
  position: absolute;
  top: 50%;
  left: var(--at);
  transform: translate(-50%, -50%);
  transition: left var(--slow) var(--ease);
}

.marker-tip {
  display: block;
  width: 0.875rem;
  height: 0.875rem;
  border: var(--stroke) solid var(--marker);
  border-radius: var(--r-full);
  background: var(--card-solid);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-1) var(--s-4);
  margin: var(--s-3) 0 0;
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: var(--fs-xs);
}

.legend li { display: inline-flex; align-items: center; gap: var(--s-1); }

.legend li.current { color: var(--ink-strong); font-weight: var(--fw-semi); }

.legend-dot { width: var(--dot); height: var(--dot); border-radius: var(--r-full); background: var(--phase); }

.late-notice { margin-top: var(--s-4); }

/* --- Folded cards ---------------------------------------------------- */

.fold { padding: 0; }

.fold-head {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  min-height: calc(var(--tap) + var(--s-2));
  padding: var(--s-2) var(--s-4);
  cursor: pointer;
  list-style: none;
  -webkit-tap-highlight-color: transparent;
}

.fold-head::-webkit-details-marker { display: none; }

.fold-head h3 { flex: 1; min-width: 0; color: var(--ink); font-family: var(--font-body); font-size: var(--fs-m); font-weight: var(--fw-medium); }

.fold-chip { width: var(--chip-s); height: var(--chip-s); }

.fold-chip .icon { width: var(--icon-s); height: var(--icon-s); }

.phase-chip { --tint-soft: var(--phase-soft); }

.chip-phase-icon { width: var(--icon-m); height: var(--icon-m); }

/* The faint line between the knowledge rows starts after the chips. */
.knowledge { --rule-from: calc(var(--s-4) + var(--chip-s) + var(--s-3)); }

.fold-arrow { flex: none; margin-left: auto; color: var(--faint); transition: transform var(--slow) var(--ease); }

.fold[open] .fold-arrow { transform: rotate(180deg); }

.fold-body { margin: 0; padding: 0 var(--s-4) var(--s-4) calc(var(--s-4) + var(--chip-s) + var(--s-3)); }

.fold-note { margin-top: var(--s-3); color: var(--muted); font-size: var(--fs-xs); }

.body-text { color: var(--ink); font-size: var(--fs-s); line-height: var(--lh-loose); }

.stage-age { margin-top: var(--s-2); }

.stage-young { margin-top: var(--s-3); font-size: var(--fs-xs-plus); }

/* Amber like the other warnings, so it stands out above the folded cards. */
.signs { background: var(--amber-wash); }

.signs .fold-head { align-items: flex-start; padding-top: var(--s-3); padding-bottom: var(--s-3); }

.signs .fold-arrow { margin-top: var(--s-2); }

.signs-head { flex: 1; min-width: 0; }

.signs-head h3 { color: var(--amber-ink); font-weight: var(--fw-semi); }

.sign { margin-top: var(--s-1); color: var(--ink); font-size: var(--fs-s); line-height: var(--lh-loose); }

.signs-urgent { margin-bottom: var(--s-3); font-weight: var(--fw-semi); }

.signs-also { margin-top: var(--s-3); }

.signs .dotted { margin-top: var(--s-2); }

.signs .dotted li { font-size: var(--fs-s); line-height: var(--lh-loose); }

/* Knowledge contents */
.badges { display: flex; flex-wrap: wrap; gap: var(--s-2); list-style: none; }

.badge {
  padding: var(--s-1) var(--s-3);
  border-radius: var(--r-full);
  background: var(--phase-soft);
  color: var(--phase-ink);
  font-size: var(--fs-xs-plus);
}

.numbered, .dotted { display: flex; flex-direction: column; gap: var(--s-2); list-style: none; }

.numbered li { display: flex; align-items: flex-start; gap: var(--s-3); color: var(--ink); font-size: var(--fs-s); line-height: var(--lh-body); }

.num {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--icon-m);
  height: var(--icon-m);
  margin-top: 0.0625rem;
  border-radius: var(--r-full);
  background: var(--amber-soft);
  color: var(--amber-ink);
  font-size: var(--fs-xs);
  font-weight: var(--fw-semi);
}

.dotted li { position: relative; padding-left: var(--s-4); color: var(--ink); font-size: var(--fs-s); line-height: var(--lh-body); }

.dotted li::before {
  content: '';
  position: absolute;
  top: 0.6em;
  left: 0;
  width: 0.375rem;
  height: 0.375rem;
  border-radius: var(--r-full);
  background: var(--teal);
}

.signs .dotted li::before { background: var(--amber); }
</style>
