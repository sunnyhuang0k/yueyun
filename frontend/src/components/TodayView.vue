<script setup lang="ts">
// Today: the current cycle phase, where today sits in the cycle, and what
// the phase means (hormones, symptoms, precautions, relief), the latter
// folded by default so the page opens on the phase and the bar only.
import { computed } from 'vue';
import { formatDay } from '../dates';
import { lang, localList, localText, phaseBarName, t } from '../i18n';
import { useStore } from '../state';
import { PHASE_IDS, type CurrentPhase, type PhaseId } from '../types';
import AppIcon, { type IconName } from './AppIcon.vue';
import LoadState from './LoadState.vue';

defineEmits<{ add: [] }>();

const store = useStore();
const data = store.data;

const PHASE_ICONS: Record<PhaseId, IconName> = {
  menstruation: 'drop',
  follicular: 'sun',
  ovulation: 'heart',
  luteal: 'moon',
};

const info = computed(() => data.todayInfo.value);
const phase = computed<CurrentPhase | null>(() => info.value?.phase ?? null);
const knowledge = computed(() => (phase.value && data.phases.value ? data.phases.value[phase.value.phase] : null));
const ready = computed(() => info.value !== null && data.phases.value !== null);
const error = computed(() => data.todayInfo.error ?? data.phases.error);
const loading = computed(() => data.todayInfo.loading || data.phases.loading);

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
            <span class="hero-emoji">{{ knowledge.emoji }}</span>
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
                <span>{{ phaseBarName(s.id) }}</span>
              </div>
            </div>
          </div>
          <p v-if="phase['is-late']" class="notice notice-amber late-notice" data-test="late-notice">
            <AppIcon name="alert" class="icon-s" />{{ t('lateNotice', { n: lateBy }) }}
          </p>
        </article>

        <!-- What the phase means: folded, opened on demand, never remembered -->
        <details class="card fold rise" style="--i: 3" data-test="hormones">
          <summary class="card-head">
            <span class="chip-icon tint-purple"><AppIcon name="activity" /></span>
            <h3>{{ t('hormones') }}</h3>
            <AppIcon name="chevron" class="fold-arrow" />
          </summary>
          <p class="body-text">{{ localText(knowledge['hormone-info']) }}</p>
        </details>

        <details class="card fold rise" style="--i: 4" data-test="symptoms">
          <summary class="card-head">
            <span class="chip-icon phase-chip"><AppIcon :name="PHASE_ICONS[phase.phase]" /></span>
            <h3>{{ t('symptoms') }}</h3>
            <AppIcon name="chevron" class="fold-arrow" />
          </summary>
          <ul class="badges">
            <li v-for="(s, i) in localList(knowledge.symptoms)" :key="i" class="badge">{{ s }}</li>
          </ul>
        </details>

        <details class="card fold rise" style="--i: 5" data-test="precautions">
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

        <details class="card fold rise" style="--i: 6" data-test="relief">
          <summary class="card-head">
            <span class="chip-icon tint-teal"><AppIcon name="heart" /></span>
            <h3>{{ t('relief') }}</h3>
            <AppIcon name="chevron" class="fold-arrow" />
          </summary>
          <ul class="dotted">
            <li v-for="(item, i) in localList(knowledge.relief)" :key="i">{{ item }}</li>
          </ul>
        </details>
      </div>
    </LoadState>
  </section>
</template>

<style scoped>
.hero { position: relative; overflow: hidden; text-align: center; padding-top: var(--s-6); }

/* A soft moon of the phase colour rising behind the emoji. */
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

.hero-emoji { font-size: var(--fs-3xl); line-height: 1; }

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

.bar { display: flex; height: 1.75rem; overflow: hidden; border-radius: var(--r-full); box-shadow: inset 0 0 0 1px var(--card-edge); }

.segment {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: 0;
  background: var(--phase);
  color: var(--on-phase);
  font-size: var(--fs-xs);
}

.segment span { overflow: hidden; padding: 0 var(--s-1); text-overflow: ellipsis; white-space: nowrap; }

.segment[aria-current] { box-shadow: inset 0 -0.2rem 0 var(--phase-ink); }

.late-notice { margin-top: var(--s-4); }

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
</style>
