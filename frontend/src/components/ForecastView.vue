<script setup lang="ts">
// Yearly forecast: the current cycle trend under the title, then every
// period expected within a year — the day it should start, how sure that
// is, and the days it could start on, drawn on one time scale shared by
// all the predictions so the uncertainty visibly grows with the distance.
// The next three first, the rest on demand.
import { computed, ref } from 'vue';
import { daysBetween, formatDayNear } from '../dates';
import { confidenceName, daysText, lang, t, trendName } from '../i18n';
import { useStore } from '../state';
import type { Confidence, YearlyPrediction } from '../types';
import AppIcon from './AppIcon.vue';
import LoadState from './LoadState.vue';

const store = useStore();
const data = store.data;

const forecast = computed(() => data.forecast.value);
const predictions = computed(() => forecast.value?.predictions ?? null);
const stats = computed(() => forecast.value?.stats ?? null);

/** Shown before "show more": the next three periods. */
const FIRST = 3;
const expanded = ref(false);
const shownPredictions = computed(() => {
  const list = predictions.value ?? [];
  return expanded.value ? list : list.slice(0, FIRST);
});
const moreCount = computed(() => Math.max(0, (predictions.value?.length ?? 0) - FIRST));

/** Filled dots of the three-dot gauge next to the words. */
const CONFIDENCE_DOTS: Record<Confidence, number> = { high: 3, medium: 2, low: 1 };

// --- The shared time scale of the range charts ---------------------------

/** Days of air on each side beyond the widest range. */
const AXIS_MARGIN = 3;
/** A faint tick every week from the predicted day. */
const TICK_DAYS = 7;

/** Half the axis, in days: every chart spans the same days, centred on its predicted day. */
const halfAxis = computed(() => {
  const list = predictions.value ?? [];
  const widest = Math.max(
    0,
    ...list.map((p) => Math.max(daysBetween(p['range-min'], p.date), daysBetween(p.date, p['range-max']))),
  );
  return widest + AXIS_MARGIN;
});

/** Where the start of day `offset` (days from the predicted day, centred on 0) falls, in %. */
const at = (offset: number): number => ((offset + halfAxis.value + 0.5) / (2 * halfAxis.value + 1)) * 100;

/** The band of the possible days, whole days included. */
function band(p: YearlyPrediction): { left: string; width: string } {
  const from = daysBetween(p.date, p['range-min']);
  const to = daysBetween(p.date, p['range-max']);
  return { left: `${at(from - 0.5)}%`, width: `${at(to + 0.5) - at(from - 0.5)}%` };
}

const ticks = computed(() => {
  const out: number[] = [];
  for (let d = TICK_DAYS; d <= halfAxis.value; d += TICK_DAYS) out.push(at(-d), at(d));
  return out;
});

/** Month and day; the year only when not this year. */
const near = (day: string): string => formatDayNear(day, lang.value, data.today);
/** A date inside a prediction (its range, its end): the year only when it
 *  differs from the prediction's own date, like the rows of a year group. */
const within = (day: string, of: string): string => formatDayNear(day, lang.value, of);

const retry = () => void store.load();
</script>

<template>
  <section class="forecast" :aria-label="t('tabForecast')">
    <header class="screen-head">
      <h2 class="screen-title">{{ t('forecastTitle') }}</h2>
      <p class="screen-sub">{{ t('forecastSubtitle') }}</p>
      <p v-if="stats" class="trend-line" data-test="trend">
        <AppIcon name="trend" class="icon-s" />{{ t('trendLine', { trend: trendName(stats.trend) }) }}
      </p>
    </header>

    <LoadState :loading="data.forecast.loading" :error="data.forecast.error" :ready="forecast !== null" @retry="retry">
      <div v-if="!predictions" class="card empty rise" data-test="forecast-empty">
        <div class="orb"><AppIcon name="trend" /></div>
        <h3>{{ t('notEnoughTitle') }}</h3>
        <p>{{ t('notEnoughText') }}</p>
      </div>

      <template v-else>
        <p class="schedule-count" data-test="schedule-count">{{ t('scheduleText', { n: predictions.length }) }}</p>
        <!-- How to read the charts, once for all of them -->
        <ul class="chart-legend" data-test="chart-legend">
          <li><span class="key-dot" aria-hidden="true" />{{ t('legendPredicted') }}</li>
          <li><span class="key-band" aria-hidden="true" />{{ t('legendRange') }}</li>
          <li><span class="key-ticks" aria-hidden="true" />{{ t('legendTicks', { n: TICK_DAYS }) }}</li>
        </ul>
        <ol class="card card-flush hairlines timeline rise" data-test="schedule">
          <li
            v-for="p in shownPredictions"
            :key="p['cycle-number']"
            class="item"
            :data-confidence="p.confidence"
            data-test="prediction"
          >
            <div class="item-head">
              <span class="item-number" aria-hidden="true">{{ p['cycle-number'] }}</span>
              <p class="item-date date-strong" data-test="prediction-date">{{ near(p.date) }}</p>
              <span class="confidence">
                <span class="gauge" aria-hidden="true">
                  <span v-for="k in 3" :key="k" class="gauge-dot" :class="{ on: k <= CONFIDENCE_DOTS[p.confidence] }" />
                </span>
                <span data-test="prediction-confidence">{{ confidenceName(p.confidence) }}</span>
              </span>
            </div>

            <!-- Possible start days (band) around the predicted one (dot), same scale for all -->
            <div class="chart" aria-hidden="true" data-test="prediction-chart">
              <span class="axis" />
              <span v-for="(x, k) in ticks" :key="k" class="tick" :style="{ left: `${x}%` }" />
              <span class="band" :style="band(p)" data-test="prediction-band" />
              <span class="dot" :style="{ left: `${at(0)}%` }" data-test="prediction-dot" />
            </div>

            <p class="item-range" data-test="prediction-range">
              {{ t('range', { from: within(p['range-min'], p.date), to: within(p['range-max'], p.date) }) }}
            </p>
            <p class="item-meta">
              <span data-test="prediction-period">
                {{ t('periodAbout', { days: daysText(p['predicted-duration']), date: within(p['end-date'], p.date) }) }}
              </span>
              <span class="item-cycle" data-test="prediction-cycle">{{ t('cycleDays', { days: daysText(p['predicted-cycle-length']) }) }}</span>
            </p>
          </li>
        </ol>
        <button
          v-if="moreCount > 0"
          type="button"
          class="btn btn-block more-predictions"
          :aria-expanded="expanded"
          data-test="more-predictions"
          @click="expanded = !expanded"
        >
          {{ expanded ? t('showFewerPredictions') : t('showMorePredictions', { n: moreCount }) }}
          <AppIcon name="chevron" class="more-arrow" :class="{ up: expanded }" />
        </button>
        <p class="forecast-note" data-test="forecast-note">{{ t('forecastNote') }}</p>
      </template>
    </LoadState>
  </section>
</template>

<style scoped>
/* The trend, under the subtitle: a teal-washed chip. */
.trend-line {
  display: inline-flex;
  align-items: flex-start;
  align-self: flex-start;
  gap: var(--s-2);
  margin-top: var(--s-3);
  padding: var(--s-1) var(--s-3);
  border-radius: var(--r-m);
  background: var(--teal-wash);
  color: var(--teal-ink);
  font-size: var(--fs-xs-plus);
  font-weight: var(--fw-medium);
}

.trend-line .icon { margin-top: 0.125rem; }

.schedule-count { margin: 0 var(--s-2); color: var(--muted); font-size: var(--fs-xs-plus); }

/* The legend of the charts: their own marks, drawn small. */
.chart-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s-1) var(--s-4);
  margin: var(--s-2) var(--s-2) var(--s-3);
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: var(--fs-xs);
}

.chart-legend li { display: inline-flex; align-items: center; gap: var(--s-2); }

.key-dot { width: var(--s-3); height: var(--s-3); border: var(--stroke) solid var(--card-solid); border-radius: var(--r-full); background: var(--accent); box-shadow: 0 0 0 var(--hairline) var(--accent-soft); }

.key-band { width: var(--s-6); height: var(--s-3); border-radius: var(--r-full); background: var(--menstruation-soft); box-shadow: inset 0 0 0 var(--hairline) var(--menstruation-light); }

/* Two ticks on a bit of axis. */
.key-ticks {
  width: var(--s-7);
  height: var(--s-2);
  background:
    linear-gradient(var(--axis), var(--axis)) 25% 0 / var(--hairline) 100% no-repeat,
    linear-gradient(var(--axis), var(--axis)) 75% 0 / var(--hairline) 100% no-repeat,
    linear-gradient(var(--axis), var(--axis)) center / 100% var(--hairline) no-repeat;
}

/* Faint lines between the predictions, from the dates on. */
.timeline { --rule-from: calc(var(--s-4) + var(--num) + var(--s-3)); --num: var(--icon-l); margin: 0; list-style: none; }

.item { padding: var(--s-4); }

.item-head { display: flex; align-items: center; gap: var(--s-3); }

/* The prediction's number in a small rose pearl. */
.item-number {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--num);
  height: var(--num);
  border-radius: var(--r-full);
  background: var(--accent-soft);
  color: var(--accent-deep);
  font-size: var(--fs-xs);
  font-weight: var(--fw-semi);
  font-variant-numeric: tabular-nums;
}

/* The predicted start: the line one reads first (.date-strong, by weight and colour). */
.item-date { flex: 1; min-width: 0; line-height: var(--lh-snug); }

.confidence { display: inline-flex; flex: none; align-items: center; gap: var(--s-2); color: var(--muted); font-size: var(--fs-xs-plus); }

.gauge { display: inline-flex; gap: 0.1875rem; }

.gauge-dot { width: 0.375rem; height: 0.375rem; border-radius: var(--r-full); background: var(--line); }

.gauge-dot.on { background: var(--accent); }

/* Range chart: a hairline axis, weekly ticks, the band, the dot. */
.chart {
  position: relative;
  height: var(--s-5);
  margin: var(--s-3) 0 var(--s-2) calc(var(--num) + var(--s-3));
}

.axis, .tick, .band, .dot { position: absolute; top: 50%; }

.axis { left: 0; right: 0; height: var(--hairline); background: var(--axis); }

.tick { width: var(--hairline); height: var(--s-2); background: var(--axis); transform: translate(-50%, -50%); }

.band {
  height: var(--s-3);
  border-radius: var(--r-full);
  background: var(--menstruation-soft);
  box-shadow: inset 0 0 0 var(--hairline) var(--menstruation-light);
  transform: translateY(-50%);
}

.dot {
  width: var(--s-3);
  height: var(--s-3);
  border: var(--stroke) solid var(--card-solid);
  border-radius: var(--r-full);
  background: var(--accent);
  transform: translate(-50%, -50%);
}

.item-range,
.item-meta { margin-left: calc(var(--num) + var(--s-3)); color: var(--muted); font-size: var(--fs-xs-plus); line-height: var(--lh-snug); }

.item-range { color: var(--ink); }

/* The cycle length wraps as a whole under the period when both do not fit. */
.item-meta { display: flex; flex-wrap: wrap; column-gap: var(--s-3); margin-top: var(--s-1); }

.item-cycle { white-space: nowrap; }

.more-predictions { margin-top: var(--s-3); color: var(--muted); font-size: var(--fs-s); }

.more-arrow { width: var(--icon-s); height: var(--icon-s); transition: transform var(--slow) var(--ease); }

.more-arrow.up { transform: rotate(180deg); }

.forecast-note { margin: var(--s-4) var(--s-2) 0; color: var(--muted); font-size: var(--fs-xs); text-align: center; }
</style>
