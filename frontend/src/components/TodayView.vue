<script setup lang="ts">
// Today: the current cycle phase, where today sits in the cycle, and what
// the phase means (hormones, symptoms, precautions, relief), the latter
// folded by default so the page opens on the phase and the bar only.
import { computed } from 'vue';
import { showKnowledge } from '../prefs';
import { formatDay, yearsBetween } from '../dates';
import { lang, localList, localText, phaseBarName, t, type MessageKey } from '../i18n';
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
        <!-- Hero: today's date, the phase, three numbers -->
        <article class="card hero rise" style="--i: 0">
          <p class="hero-date" data-test="today-date">{{ formatDay(data.today, lang, 'weekday') }}</p>
          <div class="hero-orb" aria-hidden="true">
            <PhaseIcon :phase="phase.phase" class="hero-icon" data-test="phase-icon" />
          </div>
          <h2 class="hero-name" data-test="phase-name">{{ localText(knowledge.name) }}</h2>
          <p class="hero-desc" data-test="phase-description">{{ localText(knowledge.description) }}</p>
          <dl class="figures">
            <div class="figure">
              <dt>{{ t('cycleDay') }}</dt>
              <dd class="figure-value" data-test="cycle-day">{{ phase['cycle-day'] }}</dd>
            </div>
            <div class="figure" :class="{ late: phase['is-late'] }">
              <dt>{{ phase['is-late'] ? t('daysLate') : t('daysUntilNext') }}</dt>
              <dd class="figure-value" data-test="days-until-next">
                {{ phase['is-late'] ? `+${lateBy}` : phase['days-until-next'] }}
              </dd>
            </div>
            <div class="figure">
              <dt>{{ t('nextPeriod') }}</dt>
              <dd class="figure-date" data-test="next-period">{{ formatDay(phase['next-period-date'], lang, 'short') }}</dd>
            </div>
          </dl>
        </article>

        <p v-if="phase['show-ongoing-hint']" class="notice notice-rose rise" style="--i: 1" data-test="ongoing-hint">
          <AppIcon name="drop" class="icon-s" />{{ t('ongoingHint') }}
        </p>

        <!-- Where today sits among the four phases -->
        <article class="card progress rise" style="--i: 2" :aria-label="t('progressTitle')" data-test="progress">
          <div class="track">
            <div class="marker" :style="{ '--at': `${markerAt}%` }" data-test="marker">
              <span class="marker-label">{{ t('dayMarker', { n: phase['cycle-day'] }) }}</span>
              <span class="marker-tip" />
            </div>
            <div class="bar">
              <div
                v-for="s in segments"
                :key="s.id"
                class="segment"
                :class="`phase-${s.id}`"
                :style="{ width: `${s.width}%` }"
                :data-segment="s.id"
                :aria-current="s.id === phase.phase ? 'step' : undefined"
              >
                <span class="visually-hidden">{{ phaseBarName(s.id) }}</span>
              </div>
            </div>
          </div>
          <p v-if="phase['is-late']" class="notice notice-amber late-notice" data-test="late-notice">
            <AppIcon name="alert" class="icon-s" />{{ t('lateNotice', { n: lateBy }) }}
          </p>
        </article>

        <!-- Worth a doctor's opinion: only when the records show it; why, when tapped -->
        <details v-if="signs.length" class="card fold signs rise" style="--i: 3" data-test="signs">
          <summary class="card-head">
            <span class="chip-icon tint-amber"><AppIcon name="alert" /></span>
            <div class="signs-head">
              <h3>{{ t('signsTitle') }}</h3>
              <p v-for="s in signs" :key="s.sign" class="sign" :data-sign="s.sign">{{ t(SIGN_TEXTS[s.sign], { days: s.days }) }}</p>
            </div>
            <AppIcon name="chevron" class="fold-arrow" />
          </summary>
          <p v-if="urgent" class="notice notice-amber signs-urgent" data-test="signs-urgent">
            <AppIcon name="alert" class="icon-s" />{{ t('signsUrgent') }}
          </p>
          <p class="body-text">{{ t('signsWhy') }}</p>
          <p class="body-text signs-also">{{ t('signsAlso') }}</p>
          <ul class="dotted">
            <li v-for="key in ALSO_KEYS" :key="key">{{ t(key) }}</li>
          </ul>
          <p class="stage-note">{{ t('signsSource') }}</p>
        </details>

        <!-- The stage of the transition, only once the records show a change
             (folded like the cards below: why, and what it is worth) -->
        <details v-if="stage" class="card fold rise" style="--i: 4" :data-stage="stage.stage" data-test="stage">
          <summary class="card-head">
            <span class="chip-icon tint-rose"><AppIcon name="trend" /></span>
            <h3>{{ t(STAGE_NAMES[stage.stage]) }}</h3>
            <AppIcon name="chevron" class="fold-arrow" />
          </summary>
          <p class="body-text" data-test="stage-why">{{ stageWhy }}</p>
          <p v-if="age !== null" class="body-text stage-age" data-test="stage-age">{{ t('stageAge', { n: age }) }}</p>
          <p v-if="youngWithChanges" class="notice notice-amber stage-young" data-test="stage-young">
            <AppIcon name="alert" class="icon-s" />{{ t('stageYoung') }}
          </p>
          <p class="stage-note">{{ t('stageDisclaimer') }}</p>
        </details>

        <!-- What the phase means: folded, opened on demand, never remembered;
             all four hidden when turned off in Settings -->
        <template v-if="knowledgeShown">
        <details class="card fold rise" style="--i: 5" data-test="hormones">
          <summary class="card-head">
            <span class="chip-icon tint-purple"><AppIcon name="activity" /></span>
            <h3>{{ t('hormones') }}</h3>
            <AppIcon name="chevron" class="fold-arrow" />
          </summary>
          <p class="body-text">{{ localText(knowledge['hormone-info']) }}</p>
        </details>

        <details class="card fold rise" style="--i: 6" data-test="symptoms">
          <summary class="card-head">
            <span class="chip-icon phase-chip"><PhaseIcon :phase="phase.phase" class="chip-phase-icon" /></span>
            <h3>{{ t('symptoms') }}</h3>
            <AppIcon name="chevron" class="fold-arrow" />
          </summary>
          <ul class="badges">
            <li v-for="(s, i) in localList(knowledge.symptoms)" :key="i" class="badge">{{ s }}</li>
          </ul>
        </details>

        <details class="card fold rise" style="--i: 7" data-test="precautions">
          <summary class="card-head">
            <span class="chip-icon tint-amber"><AppIcon name="alert" /></span>
            <h3>{{ t('precautions') }}</h3>
            <AppIcon name="chevron" class="fold-arrow" />
          </summary>
          <ol class="numbered">
            <li v-for="(item, i) in localList(knowledge.precautions)" :key="i">
              <span class="num" aria-hidden="true">{{ i + 1 }}</span><span>{{ item }}</span>
            </li>
          </ol>
        </details>

        <details class="card fold rise" style="--i: 8" data-test="relief">
          <summary class="card-head">
            <span class="chip-icon tint-teal"><AppIcon name="heart" /></span>
            <h3>{{ t('relief') }}</h3>
            <AppIcon name="chevron" class="fold-arrow" />
          </summary>
          <ul class="dotted">
            <li v-for="(item, i) in localList(knowledge.relief)" :key="i">{{ item }}</li>
          </ul>
        </details>
        </template>
      </div>
    </LoadState>
  </section>
</template>

<style scoped>
.hero { position: relative; overflow: hidden; text-align: center; padding-top: var(--s-6); }

/* A soft moon of the phase colour rising behind the phase icon. */
.hero::before {
  content: '';
  position: absolute;
  top: -6rem;
  left: 50%;
  width: 18rem;
  height: 18rem;
  border-radius: var(--r-full);
  background: radial-gradient(circle, var(--phase-soft) 0%, transparent 68%);
  transform: translateX(-50%);
  pointer-events: none;
}

.hero > * { position: relative; }

.hero-date { color: var(--muted); font-size: var(--fs-s); }

.hero-orb {
  display: grid;
  place-items: center;
  width: 5.5rem;
  height: 5.5rem;
  margin: var(--s-4) auto var(--s-3);
  border-radius: var(--r-full);
  background: radial-gradient(circle at 35% 30%, var(--card-solid), var(--phase-soft) 70%);
  box-shadow: 0 0 0 0.375rem var(--card-edge), 0 12px 32px var(--phase-soft);
}

/* In the colour of the phase's part of the bar below: no words needed
   there, the colour says which phase it is. */
.hero-icon { width: 3rem; height: 3rem; }

.hero-name { color: var(--phase-ink); font-size: var(--fs-xl); letter-spacing: 0.04em; }

.hero-desc { margin-top: var(--s-1); color: var(--muted); font-size: var(--fs-s); }

.figures {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin: var(--s-6) 0 0;
  padding-top: var(--s-4);
  border-top: 1px solid var(--line-soft);
}

.figure { display: flex; flex-direction: column-reverse; justify-content: flex-end; gap: var(--s-1); padding: 0 var(--s-1); }

.figure + .figure { border-left: 1px solid var(--line); }

.figure dt { color: var(--muted); font-size: var(--fs-xs); line-height: 1.3; }

.figure dd { margin: 0; color: var(--ink-strong); }

.figure-value { font-family: var(--font-display); font-size: var(--fs-2xl); font-weight: 600; line-height: 1.2; }

.figure-date { display: flex; align-items: center; justify-content: center; min-height: 2.1rem; font-weight: 600; }

.figure.late dd, .figure.late dt { color: var(--amber-ink); }

/* Phase bar with the "day n" marker above it: the card's own top padding
   is the marker's room. */
.progress { padding: var(--s-2) var(--s-4) var(--s-4); }

.track { position: relative; margin-top: var(--s-7); }

.marker { position: absolute; bottom: calc(100% + var(--s-1)); left: 0; right: 0; height: 1.75rem; }

.marker-label {
  position: absolute;
  bottom: 0.3rem;
  left: clamp(1.75rem, var(--at), calc(100% - 1.75rem));
  padding: 0.0625rem var(--s-2);
  border-radius: var(--r-full);
  background: var(--marker);
  color: var(--on-marker);
  font-size: var(--fs-xs);
  white-space: nowrap;
  transform: translateX(-50%);
  transition: left var(--slow) var(--ease);
}

.marker-tip {
  position: absolute;
  bottom: 0;
  left: var(--at);
  border: 0.3rem solid transparent;
  border-bottom: 0;
  border-top-color: var(--marker);
  transform: translateX(-50%);
}

.bar { display: flex; height: 1.25rem; overflow: hidden; border-radius: var(--r-full); box-shadow: inset 0 0 0 1px var(--card-edge); }

.segment {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: 0;
  background: var(--phase);
}

.late-notice { margin-top: var(--s-4); }

.stage-age { margin-top: var(--s-2); }

/* Amber like the other warnings, so it stands out among the folded cards. */
.signs { background: var(--amber-wash); border-color: var(--amber-soft); }

.signs .card-head { align-items: flex-start; }

.signs-head { flex: 1; min-width: 0; }

.signs-head h3 { color: var(--amber-ink); }

/* Same text size as the other cards' explanations (.body-text). */
.sign { margin-top: var(--s-1); color: var(--ink); font-size: var(--fs-s); line-height: 1.7; }

.signs .dotted li { font-size: var(--fs-s); line-height: 1.7; }

.signs-urgent { margin-bottom: var(--s-3); font-weight: 600; }

.signs-also { margin-top: var(--s-3); }

.stage-young { margin-top: var(--s-3); font-size: var(--fs-xs-plus); }

.stage-note { margin-top: var(--s-2); color: var(--muted); font-size: var(--fs-xs); }

/* Folded knowledge cards: the head is the toggle. */
.fold > .card-head {
  min-height: 2.75rem;
  margin: 0;
  cursor: pointer;
  list-style: none;
  -webkit-tap-highlight-color: transparent;
}

.fold > .card-head::-webkit-details-marker { display: none; }

.fold[open] > .card-head { margin-bottom: var(--s-3); }

.fold[open] { padding-bottom: var(--s-4); }

/* Smaller cards, heads and icons than elsewhere: four of them in a row. */
.fold { padding: var(--s-3) var(--s-4); }


.fold > .card-head h3 { font-size: var(--fs-m); }

.fold > .card-head .chip-icon { width: 2rem; height: 2rem; }

.fold-arrow { margin-left: auto; color: var(--muted); transition: transform var(--slow) var(--ease); }

.fold[open] .fold-arrow { transform: rotate(180deg); }

.body-text { color: var(--ink); font-size: var(--fs-s); line-height: 1.7; }

.phase-chip { --tint: var(--phase-ink); --tint-soft: var(--phase-soft); }

.chip-phase-icon { width: 1.25rem; height: 1.25rem; }

.badges { display: flex; flex-wrap: wrap; gap: var(--s-2); margin: 0; padding: 0; list-style: none; }

.badge {
  padding: var(--s-2) var(--s-4);
  border-radius: var(--r-full);
  background: var(--phase-soft);
  color: var(--phase-ink);
  font-size: var(--fs-xs-plus);
}

.numbered, .dotted { display: flex; flex-direction: column; gap: var(--s-2); margin: 0; padding: 0; list-style: none; }

.numbered li {
  display: flex;
  align-items: flex-start;
  gap: var(--s-3);
  padding: var(--s-3);
  border-radius: var(--r-m);
  background: var(--amber-wash);
  font-size: var(--fs-xs-plus);
}

.num {
  display: grid;
  place-items: center;
  flex: none;
  width: 1.25rem;
  height: 1.25rem;
  margin-top: 0.1rem;
  border-radius: var(--r-full);
  background: var(--amber-soft);
  color: var(--amber-ink);
  font-size: var(--fs-xs);
  font-weight: 600;
}

.dotted li { position: relative; padding-left: var(--s-5); color: var(--ink); font-size: var(--fs-xs-plus); }

.dotted li::before {
  content: '';
  position: absolute;
  top: 0.55rem;
  left: var(--s-1);
  width: 0.375rem;
  height: 0.375rem;
  border-radius: var(--r-full);
  background: var(--teal);
}

.signs .dotted li::before { background: var(--amber); }
</style>
