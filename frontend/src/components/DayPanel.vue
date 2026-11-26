<script setup lang="ts">
// The chosen day of the calendar, under the month: what it is — a day of
// a recorded period, of a predicted one (said to be an estimate), a day
// that could be one, or a plain day — with the period's dates and
// lengths, and what can be recorded on it: start a period there, or end
// the one going on (today or before only).  Never a phase name nor any
// fertile day.
import { computed, ref, watch } from 'vue';
import { dayAction, dayInfo, spanLength, type CalendarData, type Span } from '../calendar';
import { formatDayNear } from '../dates';
import { confidenceName, daysText, errorText, lang, t, textAround, type MessageKey } from '../i18n';
import { useStore } from '../state';
import type { Confidence, Cycle } from '../types';
import AppIcon from './AppIcon.vue';
import DayRange from './DayRange.vue';

const props = defineProps<{ day: string; data: CalendarData }>();
const emit = defineEmits<{ edit: [cycle: Cycle]; delete: [cycle: Cycle] }>();

const store = useStore();

const info = computed(() => dayInfo(props.day, props.data));
/** The first day of a period not ended yet: only 经期第 1 天, 编辑, 删除. */
const justStarted = computed(() => {
  const i = info.value;
  return i.state === 'period' && (i.ongoing || i.endMissing) && i.dayN === 1;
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

/** A recorded period's days; without an end: going on now, or its end still to give. */
function openRange(i: { span: Span; ongoing: boolean; endMissing: boolean }): { from: string; to: string } {
  if (i.ongoing) return { from: near(i.span.start), to: t('ongoing') };
  if (i.endMissing) return { from: near(i.span.start), to: t('endMissing') };
  return rangeOf(i.span);
}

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

const busy = ref(false);
const failure = ref<unknown>(null);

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
  if (!a) return;
  const day = props.day;
  if (a.kind === 'start') void run(() => store.add({ start: day, end: null }));
  else void run(() => store.update(a.cycle.id, { start: a.cycle.start, end: day }));
}
</script>

<template>
  <article class="card panel" :data-state="info.state" data-test="day-panel">
    <h3 class="panel-date" data-test="day-heading">{{ formatDayNear(day, lang, data.today, true) }}</h3>

    <template v-if="info.state === 'period'">
      <p class="status status-period" data-test="day-status">
        <span class="swatch" aria-hidden="true" />{{ t('periodDayN', { n: info.dayN }) }}
      </p>
      <ul v-if="!justStarted" class="facts">
        <li class="fact-strong" data-test="day-range">
          {{ around('recordedPeriod')[0] }}<DayRange v-bind="openRange(info)" />{{ around('recordedPeriod')[1] }}
        </li>
        <li v-if="!info.endMissing" data-test="day-length">{{ info.ongoing ? t('recordOngoingMeta') : t('periodDays', { days: daysText(spanLength(info.span)) }) }}</li>
        <li v-if="cycleLength !== null" data-test="day-cycle">{{ t('cycleDays', { days: daysText(cycleLength) }) }}</li>
      </ul>
    </template>

    <template v-else-if="info.state === 'predicted'">
      <p class="status status-predicted" data-test="day-status">
        <span class="swatch" aria-hidden="true" />{{ t('predictedDayN', { n: info.dayN }) }}
      </p>
      <ul class="facts">
        <li class="fact-strong" data-test="day-range">{{ around('predictedPeriod')[0] }}<DayRange v-bind="rangeOf(info.span)" />{{ around('predictedPeriod')[1] }}</li>
        <li data-test="day-length">{{ t('periodAboutDays', { days: daysText(info.prediction['predicted-duration']) }) }}</li>
        <li data-test="day-possible">{{ around('possibleDays')[0] }}<DayRange v-bind="rangeOf(info.possible)" />{{ around('possibleDays')[1] }}</li>
        <li data-test="day-cycle">{{ t('cycleDays', { days: daysText(info.prediction['predicted-cycle-length']) }) }}</li>
        <li class="confidence" data-test="day-confidence">
          <span class="gauge" role="img" :aria-label="t('confidenceLevel', { level: confidenceName(info.prediction.confidence) })">
            <span v-for="k in 3" :key="k" class="gauge-dot" :class="{ on: k <= CONFIDENCE_DOTS[info.prediction.confidence] }" />
          </span>
        </li>
      </ul>
    </template>

    <template v-else-if="info.state === 'possible'">
      <!-- Said like the legend: the colour of the cell names the range. -->
      <p class="status status-possible" data-test="day-status">{{ t('possibleDay') }}</p>
      <ul class="facts keyed">
        <li class="fact-strong key-possible" data-test="day-possible">
          <span class="swatch" aria-hidden="true" />{{ around('possibleDays')[0] }}<DayRange v-bind="rangeOf(info.span)" />{{ around('possibleDays')[1] }}
        </li>
        <li class="key-predicted" data-test="day-range">
          <span class="swatch" aria-hidden="true" />{{ around('predictedPeriod')[0] }}<DayRange v-bind="rangeOf(info.predicted)" />{{ around('predictedPeriod')[1] }}
        </li>
        <li class="confidence" data-test="day-confidence">
          <span class="gauge" role="img" :aria-label="t('confidenceLevel', { level: confidenceName(info.prediction.confidence) })">
            <span v-for="k in 3" :key="k" class="gauge-dot" :class="{ on: k <= CONFIDENCE_DOTS[info.prediction.confidence] }" />
          </span>
        </li>
      </ul>
    </template>

    <p v-else-if="info.cycleDay !== null" class="cycle-day" data-test="day-cycle-day">{{ t('cycleDayN', { n: info.cycleDay }) }}</p>

    <!-- What can be recorded on this day: today or before only -->
    <div v-if="action" class="record">
      <p v-if="action.kind === 'end'" class="preview" data-test="end-preview">
        {{ around('endPreview', { days: daysText(spanLength(action.span)) })[0] }}<DayRange v-bind="rangeOf(action.span)" />{{ around('endPreview', { days: daysText(spanLength(action.span)) })[1] }}
      </p>
      <button
        type="button"
        class="btn btn-primary btn-block period-action"
        :disabled="busy"
        :data-test="action.kind === 'start' ? 'start-here' : 'end-here'"
        @click="record"
      >
        <AppIcon :name="action.kind === 'start' ? 'drop' : 'check'" />{{ busy ? t('saving') : action.kind === 'start' ? t('startHere') : t('endHere') }}
      </button>
    </div>
    <p v-if="failure" class="alert failure" role="alert" data-test="day-error">{{ t('saveFailed', { message: errorText(failure) }) }}</p>

    <div v-if="info.state === 'period'" class="manage">
      <button type="button" class="btn btn-soft btn-small" data-test="day-edit" @click="emit('edit', info.cycle)">
        <AppIcon name="edit" class="icon-s" />{{ t('edit') }}
      </button>
      <button type="button" class="btn btn-quiet btn-small danger" data-test="day-delete" @click="emit('delete', info.cycle)">
        <AppIcon name="trash" class="icon-s" />{{ t('delete') }}
      </button>
    </div>
  </article>
</template>

<style scoped>
/* 经期开始 / 经期结束: the colour of a recorded period on the calendar. */
.period-action { border-color: var(--day-period); background: var(--day-period); box-shadow: 0 6px 18px rgb(181 41 80 / 0.26); }

.period-action:active:not(:disabled) { background: var(--day-period); filter: brightness(0.92); }

.panel { padding: var(--s-4) var(--s-5) var(--s-5); }

/* Set like the month's title above. */
.panel-date { font-family: var(--font-display); font-size: var(--fs-l); font-weight: var(--fw-display); letter-spacing: var(--track-title); }

/* What the day is: one line in the colour of its cell. */
.status {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  margin-top: var(--s-1);
  color: var(--accent-deep);
  font-size: var(--fs-m);
  font-weight: var(--fw-semi);
}

.swatch { flex: none; width: var(--s-3); height: var(--s-3); border-radius: var(--r-xs); background: var(--swatch); }

.status-period { --swatch: var(--day-period); color: var(--day-period); }

.status-predicted { --swatch: var(--day-predicted); }

/* As small as the legend's words. */
.status-possible { color: var(--muted); font-size: var(--fs-xs); font-weight: var(--fw-regular); }

/* Lines led by the swatch of their colour, like the legend. */
.facts.keyed { padding-left: 0; }

.keyed li { display: flex; align-items: center; gap: var(--s-2); }

.key-possible { --swatch: var(--day-possible); }

.key-predicted { --swatch: var(--day-predicted); }


.facts {
  display: flex;
  flex-direction: column;
  gap: var(--s-1);
  margin: var(--s-3) 0 0;
  padding: 0 0 0 calc(var(--s-3) + var(--s-2));
  list-style: none;
  color: var(--muted);
  font-size: var(--fs-s);
  line-height: var(--lh-snug);
}

.fact-strong { color: var(--ink-strong); font-weight: var(--fw-medium); }

.confidence { display: inline-flex; align-items: center; gap: var(--s-2); }

.hint { margin-top: var(--s-3); padding-left: calc(var(--s-3) + var(--s-2)); color: var(--muted); font-size: var(--fs-xs); }

.cycle-day { margin-top: var(--s-1); color: var(--muted); font-size: var(--fs-s); }

.record { margin-top: var(--s-4); }

.preview { margin-bottom: var(--s-2); color: var(--ink); font-size: var(--fs-s); text-align: center; }

.failure { margin-top: var(--s-3); }

.manage { display: flex; gap: var(--s-2); margin-top: var(--s-4); }

.manage .danger { color: var(--danger); }
</style>
