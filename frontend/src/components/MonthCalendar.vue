<script setup lang="ts">
// One month of days in a card: the month and its arrows on top, the
// weekdays (Monday first), six weeks of day tiles — every day its own
// square, filled by what it is: a recorded period day, a predicted one,
// a possible one — and the legend.  Today has a dot under its number,
// the chosen day is lifted off the card.  A sideways swipe on the days
// turns the month; the title opens the month picker.
import { computed } from 'vue';
import { monthDays, type CalendarData, type DayState, type GridDay, type Month } from '../calendar';
import { formatDay, formatMonth, weekdayNames } from '../dates';
import { lang, t, type MessageKey } from '../i18n';
import AppIcon from './AppIcon.vue';

const props = defineProps<{
  month: Month;
  /** The chosen day, `YYYY-MM-DD`. */
  selected: string;
  data: CalendarData;
  /** Which way the month just turned, for the slide of the days. */
  slide: 'next' | 'prev' | null;
}>();
const emit = defineEmits<{ select: [day: string]; move: [months: number]; pick: [] }>();

const days = computed<GridDay[]>(() => monthDays(props.month, props.data));
const title = computed(() => formatMonth(props.month.year, props.month.month, lang.value));
const weekdays = computed(() => weekdayNames(lang.value));

const STATE_NAMES: Record<Exclude<DayState, 'none'>, MessageKey> = {
  period: 'legendPeriod',
  predicted: 'legendPredictedPeriod',
  possible: 'legendRange',
};

/** The legend, in the order of the colours' strength. */
const LEGEND = (['period', 'predicted', 'possible'] as const).map((state) => ({ state, label: STATE_NAMES[state] }));

/** "2026年12月1日星期二，预计经期" for screen readers. */
function dayLabel(g: GridDay): string {
  const date = formatDay(g.day, lang.value, 'weekday');
  const state = g.info.state;
  return state === 'none' ? date : `${date} · ${t(STATE_NAMES[state])}`;
}

const dayNumber = (day: string): number => Number(day.slice(8));

// --- Sideways swipe on the days: left = next month, right = previous ---

/** Shorter moves are taps or scrolls gone sideways; slower ones, a hesitation. */
const SWIPE_MIN_PX = 48;
const SWIPE_MAX_MS = 700;
/** Moves starting this close to a screen side belong to the system (back gesture). */
const EDGE_PX = 24;

let swipe: { x: number; y: number; at: number } | null = null;
/** A swipe ends on a day: that day is not tapped. */
let swallowClick = false;

function onPointerDown(event: PointerEvent): void {
  swallowClick = false;
  const nearEdge = event.clientX < EDGE_PX || event.clientX > window.innerWidth - EDGE_PX;
  // A second finger is no swipe (isPrimary is false); a mouse is one too.
  swipe = event.isPrimary !== false && !nearEdge ? { x: event.clientX, y: event.clientY, at: event.timeStamp } : null;
}

function onPointerUp(event: PointerEvent): void {
  const from = swipe;
  swipe = null;
  if (!from) return;
  const dx = event.clientX - from.x;
  const dy = event.clientY - from.y;
  if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < 1.5 * Math.abs(dy) || event.timeStamp - from.at > SWIPE_MAX_MS) return;
  swallowClick = true;
  emit('move', dx < 0 ? 1 : -1);
}

function onClickCapture(event: Event): void {
  if (!swallowClick) return;
  swallowClick = false;
  event.stopPropagation();
  event.preventDefault();
}
</script>

<template>
  <article class="card month" data-test="month">
    <header class="month-head">
      <button type="button" class="btn btn-quiet btn-icon nav" :aria-label="t('prevMonth')" data-test="prev-month" @click="emit('move', -1)">
        <AppIcon name="chevron" class="nav-prev" />
      </button>
      <button
        type="button"
        class="month-title"
        aria-haspopup="dialog"
        :aria-label="`${title} · ${t('pickMonth')}`"
        data-test="month-title"
        @click="emit('pick')"
      >
        <span data-test="month-name">{{ title }}</span><AppIcon name="chevron" class="title-arrow" />
      </button>
      <button type="button" class="btn btn-quiet btn-icon nav" :aria-label="t('nextMonth')" data-test="next-month" @click="emit('move', 1)">
        <AppIcon name="chevron" class="nav-next" />
      </button>
    </header>

    <ol class="weekdays" aria-hidden="true" data-test="weekdays">
      <li v-for="(name, k) in weekdays" :key="k">{{ name }}</li>
    </ol>

    <div
      :key="`${month.year}-${month.month}`"
      class="grid"
      :class="slide ? `slide-${slide}` : null"
      data-test="grid"
      @pointerdown="onPointerDown"
      @pointerup="onPointerUp"
      @pointercancel="swipe = null"
      @click.capture="onClickCapture"
    >
      <button
        v-for="g in days"
        :key="g.day"
        type="button"
        class="day"
        :class="[
          `day-${g.info.state}`,
          { outside: g.outside, today: g.day === data.today, selected: g.day === selected },
        ]"
        :aria-label="dayLabel(g)"
        :aria-pressed="g.day === selected"
        :aria-current="g.day === data.today ? 'date' : undefined"
        :data-day="g.day"
        :data-state="g.info.state"
        data-test="day"
        @click="emit('select', g.day)"
      >
        {{ dayNumber(g.day) }}
      </button>
    </div>

    <ul class="legend" data-test="calendar-legend">
      <li v-for="item in LEGEND" :key="item.state" :data-legend="item.state">
        <span class="swatch" :class="`day-${item.state}`" aria-hidden="true" />{{ t(item.label) }}
      </li>
      <!-- Said once here, so the panels show the dots alone. -->
      <li data-legend="confidence">
        <span class="gauge" aria-hidden="true"><span v-for="k in 3" :key="k" class="gauge-dot on" /></span>{{ t('legendConfidence') }}
      </li>
    </ul>
  </article>
</template>

<style scoped>
.month { padding: var(--s-3) var(--s-2) var(--s-4); }

/* ‹  2026年12月 ▾  › */
.month-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--s-1); }

.nav { color: var(--muted); }

.nav-prev { transform: rotate(90deg); }

.nav-next { transform: rotate(-90deg); }

.month-title {
  display: inline-flex;
  align-items: center;
  min-height: var(--tap);
  padding: 0 var(--s-3);
  border: 0;
  border-radius: var(--r-full);
  background: transparent;
  color: var(--ink-strong);
  font-family: var(--font-display);
  font-size: var(--fs-l);
  font-weight: var(--fw-display);
  font-variant-numeric: lining-nums;
  letter-spacing: var(--track-title);
  transition: background var(--fast) var(--ease);
}

.month-title > * + * { margin-left: var(--s-1); }

.month-title:active { background: var(--accent-wash); }

.title-arrow { width: var(--icon-s); height: var(--icon-s); color: var(--faint); }

.weekdays,
.grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: var(--tile-gap); }

.weekdays {
  margin: 0 0 var(--s-2);
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: var(--fs-xs);
  text-align: center;
}

.grid { touch-action: pan-y; }

.slide-next { animation: slide-next var(--slow) var(--ease); }

.slide-prev { animation: slide-prev var(--slow) var(--ease); }

@keyframes slide-next {
  from { transform: translateX(1.5rem); opacity: 0; }
}

@keyframes slide-prev {
  from { transform: translateX(-1.5rem); opacity: 0; }
}

/* A day: its own square tile, filled on its own, the number in the middle. */
.day {
  --fill: transparent;
  --mark: var(--day-period); /* today's dot */
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: var(--tap);
  min-height: var(--tap);
  padding: 0;
  border: 0;
  border-radius: var(--r-tile);
  background: var(--fill);
  color: var(--ink);
  font-family: var(--font-body);
  font-size: var(--fs-m);
  font-weight: var(--fw-regular);
  font-variant-numeric: lining-nums tabular-nums;
  line-height: 1;
  transition: transform var(--fast) var(--ease), box-shadow var(--fast) var(--ease), filter var(--fast) var(--ease),
    background var(--fast) var(--ease);
}

/* As high as wide (aspect-ratio is too recent for old phones). */
.day::before { content: ''; padding-top: 100%; }

.day-period { --fill: var(--day-period); --mark: var(--on-day-period); color: var(--on-day-period); }

.day-predicted { --fill: var(--day-predicted); --mark: var(--ink-strong); color: var(--ink-strong); }

.day-possible { --fill: var(--day-possible); color: var(--ink-strong); }

/* Days of the months around: faint, fill and number alike. */
.outside { opacity: var(--tile-faint); }

/* Today: a small dot under its number, on any fill. */
.today { font-weight: var(--fw-semi); }

.today::after {
  content: '';
  position: absolute;
  bottom: 18%;
  left: 50%;
  width: var(--today-dot);
  height: var(--today-dot);
  border-radius: var(--r-full);
  background: var(--mark);
  transform: translateX(-50%);
}

/* The chosen day: lifted off the card on a soft rose shadow, its fill a
   touch brighter; a plain day takes a milky fill so it shows.  Today
   keeps its dot.  (aria-pressed says it to assistive technology.) */
.selected {
  z-index: 1;
  box-shadow: var(--day-lift);
  filter: brightness(1.07);
  transform: translateY(-2px) scale(1.06);
}

.day-none.selected { --fill: var(--card-solid); filter: none; }

@media (prefers-reduced-motion: reduce) {
  .selected { transform: none; }
}

.legend {
  display: flex;
  flex-wrap: wrap;
  margin: var(--s-3) var(--s-1) calc(-1 * var(--s-1));
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: var(--fs-xs);
}

.legend li { margin-right: var(--s-4); margin-bottom: var(--s-1); }

.legend li { display: inline-flex; align-items: center; }

.legend li > :first-child { margin-right: var(--s-2); }

.swatch { width: var(--s-3); height: var(--s-3); border-radius: var(--r-xs); background: var(--fill); }
</style>
