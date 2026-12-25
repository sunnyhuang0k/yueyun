<script setup lang="ts">
// The chosen day of the calendar, under the month: what it is — a day of
// a recorded period (with 编辑), of a predicted one (said to be an
// estimate), a day that could be one — with the period's lengths, and
// what can be recorded on it: start a period there, or end the one going
// on (today or before only).  Not its date: the month shows the chosen
// day.  A plain day with nothing to record shows no panel.  Never a phase
// name nor any fertile day.
import { computed, ref, watch } from 'vue';
import { dayAction, dayInfo, spanLength, type CalendarData, type Span } from '../calendar';
import { formatDayNear } from '../dates';
import { confidenceName, daysText, errorText, lang, t, textAround, type MessageKey } from '../i18n';
import { useStore } from '../state';
import type { Confidence, Cycle } from '../types';
import AppIcon from './AppIcon.vue';
import DayRange from './DayRange.vue';

const props = defineProps<{ day: string; data: CalendarData }>();
const emit = defineEmits<{ edit: [cycle: Cycle]; backfill: [day: string] }>();

const store = useStore();

const info = computed(() => dayInfo(props.day, props.data));
/** A day of a period not ended yet: only 经期第 N 天, 编辑 and 经期结束
 *  (from its second day) — the calendar shows the rest. */
const notEnded = computed(() => {
  const i = info.value;
  return i.state === 'period' && (i.ongoing || i.endMissing);
});
const action = computed(() => dayAction(props.day, props.data));
const stats = computed(() => store.data.todayInfo.value?.stats ?? null);

/** Month and day; the year only when not this year. */
const near = (day: string): string => formatDayNear(day, lang.value, props.data.today);

/** "11月22日" and "11月26日": the end's year only when it differs from the start's. */
const rangeOf = (span: Span): { from: string; to: string } => ({
  from: near(span.start),
  to: formatDayNear(span.end, lang.value, span.start),
});

/** The words of a line around its span of days, other values filled in. */
const around = (key: MessageKey, params: Record<string, string> = {}): [string, string] => textAround(key, 'range', params);

/** Days between this record's start and the previous one (stats['cycle-lengths'], as on the list). */
const cycleLength = computed(() => {
  const i = info.value;
  if (i.state !== 'period' || i.index >= props.data.cycles.length - 1) return null;
  return stats.value?.['cycle-lengths'][i.index] ?? null;
});

const CONFIDENCE_DOTS: Record<Confidence, number> = { high: 3, medium: 2, low: 1 };

// --- Recording on this day ------------------------------------------------

const ACTION_LABEL = { start: 'startHere', end: 'endHere', backfill: 'backfillHere' } as const;

const busy = ref(false);
const failure = ref<unknown>(null);

/** What is recorded on this day for the latest period: its start or its
 *  end.  Said as done, and can be taken back at any time; older periods
 *  are only edited, so that nothing old is lost by a tap. */
const mark = computed<{ kind: 'started' | 'ended'; cycle: Cycle; undo: boolean } | null>(() => {
  const latest = props.data.cycles[0];
  if (!latest) return null;
  if (latest.end === props.day) {
    // Not while an older record is open: one period at a time has no end.
    const undo = props.data.cycles.every((c) => c.id === latest.id || c.end !== null);
    return { kind: 'ended', cycle: latest, undo };
  }
  // Taking back a start removes the record: only while it holds nothing else.
  if (latest.start === props.day) return { kind: 'started', cycle: latest, undo: latest.end === null };
  return null;
});

// Another day, another question: the last refusal no longer applies.
watch(
  () => props.day,
  () => {
    failure.value = null;
  },
);

async function run(change: () => Promise<unknown>): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  failure.value = null;
  try {
    await change();
  } catch (e) {
    failure.value = e;
  } finally {
    busy.value = false;
  }
}

function record(): void {
  const a = action.value;
  const day = props.day;
  if (!a) return;
  if (a.kind === 'backfill') emit('backfill', day);
  else if (a.kind === 'start') void run(() => store.add({ start: day, end: null }));
  else void run(() => store.update(a.cycle.id, { start: a.cycle.start, end: day }));
}

/** The period just started goes, or the end is removed (going on again). */
function undo(): void {
  const m = mark.value;
  if (!m?.undo) return;
  const { id, start } = m.cycle;
  if (m.kind === 'started') void run(() => store.remove(id));
  else void run(() => store.update(id, { start, end: null }));
}
</script>

<template>
  <article v-if="info.state !== 'none' || action" class="card panel" :data-state="info.state" data-test="day-panel">
    <!-- The day is chosen on the month above: its date for screen readers only. -->
    <h3 class="visually-hidden" data-test="day-heading">{{ formatDayNear(day, lang, data.today, true) }}</h3>

    <template v-if="info.state === 'period'">
      <!-- Edit on the line of what the day is; deleting a whole period is in
           the list, where a row is a period. -->
      <div class="panel-head">
        <p class="status status-period" data-test="day-status">
          <span class="swatch" aria-hidden="true" />{{ t('periodDayN', { n: info.dayN }) }}
        </p>
        <button type="button" class="btn btn-soft btn-small side" data-test="day-edit" @click="emit('edit', info.cycle)">
          <AppIcon name="edit" class="icon-s" />{{ t('edit') }}
        </button>
      </div>
      <!-- Its days are on the calendar: only how long, and the cycle. -->
      <p v-if="!notEnded" class="facts-line" data-test="day-length">
        {{ daysText(spanLength(info.span)) }}<template v-if="cycleLength !== null"> · <span data-test="day-cycle">{{ t('cycleDays', { days: daysText(cycleLength) }) }}</span></template>
      </p>
    </template>

    <template v-else-if="info.state === 'predicted'">
      <p class="status status-predicted" data-test="day-status">
        <span class="swatch" aria-hidden="true" />{{ t('predictedDayN', { n: info.dayN }) }}
      </p>
      <!-- Its days are on the calendar: what it cannot show, the range of
           the uncertainty and how sure. -->
      <ul class="facts">
        <li data-test="day-possible">{{ around('possibleDays')[0] }}<DayRange v-bind="rangeOf(info.possible)" />{{ around('possibleDays')[1] }}</li>
        <li class="confidence" data-test="day-confidence">
          <span class="gauge" role="img" :aria-label="t('confidenceLevel', { level: confidenceName(info.prediction.confidence) })">
            <span v-for="k in 3" :key="k" class="gauge-dot" :class="{ on: k <= CONFIDENCE_DOTS[info.prediction.confidence] }" />
          </span>
        </li>
      </ul>
      <p class="note" data-test="day-note">{{ t('forecastNote') }}</p>
    </template>

    <template v-else-if="info.state === 'possible'">
      <!-- Said like the legend: the colour of the cell names the range. -->
      <p class="status status-possible" data-test="day-status">{{ t('possibleDay') }}</p>
      <ul class="facts keyed">
        <li class="fact-strong key-possible" data-test="day-possible">
          <span class="swatch" aria-hidden="true" /><span>{{ around('possibleDays')[0] }}<DayRange v-bind="rangeOf(info.span)" />{{ around('possibleDays')[1] }}</span>
        </li>
        <li class="confidence" data-test="day-confidence">
          <span class="gauge" role="img" :aria-label="t('confidenceLevel', { level: confidenceName(info.prediction.confidence) })">
            <span v-for="k in 3" :key="k" class="gauge-dot" :class="{ on: k <= CONFIDENCE_DOTS[info.prediction.confidence] }" />
          </span>
        </li>
      </ul>
      <p class="note" data-test="day-note">{{ t('forecastNote') }}</p>
    </template>


    <div v-if="mark" class="done" data-test="day-done">
      <p class="done-text" role="status">
        <AppIcon name="check" class="icon-s" />{{ t(mark.kind === 'started' ? 'startedThisDay' : 'endedThisDay') }}
      </p>
      <button v-if="mark.undo" type="button" class="btn btn-soft btn-small side" :disabled="busy" data-test="day-undo" @click="undo">
        <AppIcon name="undo" class="icon-s" />{{ t('undo') }}
      </button>
    </div>

    <!-- What can be recorded on this day: today or before only -->
    <div v-if="action" class="record">
      <button
        type="button"
        class="btn btn-primary btn-block period-action"
        :disabled="busy"
        :data-test="{ start: 'start-here', end: 'end-here', backfill: 'backfill-here' }[action.kind]"
        @click="record"
      >
        <AppIcon :name="action.kind === 'end' ? 'check' : 'drop'" />{{ busy ? t('saving') : t(ACTION_LABEL[action.kind]) }}
      </button>
    </div>
    <p v-if="failure" class="alert failure" role="alert" data-test="day-error">{{ t('saveFailed', { message: errorText(failure) }) }}</p>

  </article>
</template>

<style scoped>
/* 经期开始 / 经期结束: the colour of a recorded period on the calendar. */
.period-action { border-color: var(--day-period); background: var(--day-period); box-shadow: 0 3px 10px rgb(181 41 80 / 0.18); }

.period-action:active:not(:disabled) { background: var(--day-period); filter: brightness(0.92); }

.panel { padding: var(--s-4) var(--s-5); }

.panel-head { display: flex; align-items: center; justify-content: space-between; }

.panel-head > * + * { margin-left: var(--s-3); }

.panel-head .status { margin-top: 0; }

/* 编辑 and 撤销: the same button, one above the other on the right. */
.side { flex: none; min-width: 7rem; }

.done { display: flex; align-items: center; justify-content: space-between; margin-top: var(--s-3); }

.done > * + * { margin-left: var(--s-3); }

.done-text { display: flex; align-items: center; color: var(--ink-strong); font-size: var(--fs-s); font-weight: var(--fw-semi); }

.done-text > .icon { margin-right: var(--s-2); }

/* What the day is: one line in the colour of its cell. */
.status {
  display: flex;
  align-items: center;
  margin-top: var(--s-1);
  color: var(--accent-deep);
  font-size: var(--fs-m);
  font-weight: var(--fw-semi);
}

.status > .swatch { margin-right: var(--s-2); }

.swatch { flex: none; width: var(--s-3); height: var(--s-3); border-radius: var(--r-xs); background: var(--swatch); }

.status-period { --swatch: var(--day-period); color: var(--day-period); }

.status-predicted { --swatch: var(--day-predicted); }

/* As small as the legend's words. */
.status-possible { color: var(--muted); font-size: var(--fs-xs); font-weight: var(--fw-regular); }

/* Lines led by the swatch of their colour, like the legend. */
.facts.keyed { padding-left: 0; }

.keyed li { display: flex; align-items: center; }

.keyed li > * + * { margin-left: var(--s-2); }

.key-possible { --swatch: var(--day-possible); }

.key-predicted { --swatch: var(--day-predicted); }


.facts {
  display: flex;
  flex-direction: column;
  margin: var(--s-3) 0 0;
  padding: 0 0 0 calc(var(--s-3) + var(--s-2));
  list-style: none;
  color: var(--muted);
  font-size: var(--fs-s);
  line-height: var(--lh-snug);
}

.facts > * + * { margin-top: var(--s-1); }

.fact-strong { color: var(--ink-strong); font-weight: var(--fw-medium); }

.confidence { display: inline-flex; align-items: center; }

.confidence > * + * { margin-left: var(--s-2); }

.hint { margin-top: var(--s-3); padding-left: calc(var(--s-3) + var(--s-2)); color: var(--muted); font-size: var(--fs-xs); }

.facts-line { margin-top: var(--s-2); padding-left: calc(var(--s-3) + var(--s-2)); color: var(--muted); font-size: var(--fs-s); }

/* The disclaimer, where a prediction is told. */
.note { margin-top: var(--s-3); color: var(--muted); font-size: var(--fs-xs); line-height: var(--lh-snug); }

.record { margin-top: var(--s-4); }

.failure { margin-top: var(--s-3); }


</style>
