<script setup lang="ts">
// Yearly forecast: the current cycle trend under the title, then every
// period expected within a year, with confidence and range.
import { computed } from 'vue';
import { formatDay } from '../dates';
import { confidenceName, daysText, lang, t, trendName } from '../i18n';
import { useStore } from '../state';
import type { Confidence } from '../types';
import AppIcon from './AppIcon.vue';
import LoadState from './LoadState.vue';

const store = useStore();
const data = store.data;

const forecast = computed(() => data.forecast.value);
const predictions = computed(() => forecast.value?.predictions ?? null);
const stats = computed(() => forecast.value?.stats ?? null);

const CONFIDENCE_TONES: Record<Confidence, string> = {
  high: 'pill-emerald',
  medium: 'pill-amber',
  low: 'pill-rose',
};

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
        <article class="card rise" data-test="schedule">
          <div class="card-head">
            <span class="chip-icon gem"><AppIcon name="calendar" /></span>
            <div>
              <h3>{{ t('scheduleTitle') }}</h3>
              <p class="muted tiny" data-test="schedule-count">{{ t('scheduleText', { n: predictions.length }) }}</p>
            </div>
          </div>
          <ol class="timeline">
            <li
              v-for="p in predictions"
              :key="p['cycle-number']"
              class="item"
              :style="{ '--i': Math.min(p['cycle-number'], 10) }"
              data-test="prediction"
            >
              <div class="item-main">
                <span class="item-number" aria-hidden="true">{{ p['cycle-number'] }}</span>
                <p class="item-date" data-test="prediction-date">{{ formatDay(p.date, lang) }}</p>
                <span class="pill item-confidence" :class="CONFIDENCE_TONES[p.confidence]" data-test="prediction-confidence">
                  {{ confidenceName(p.confidence) }}
                </span>
                <p class="item-meta tiny">
                  <span class="muted" data-test="prediction-period">
                    {{ t('periodAbout', { days: daysText(p['predicted-duration']), date: formatDay(p['end-date'], lang, 'short') }) }}
                  </span>
                  <span class="faint item-cycle" data-test="prediction-cycle">
                    {{ t('cycleDays', { days: daysText(p['predicted-cycle-length']) }) }}
                  </span>
                </p>
              </div>
              <p class="item-range tiny" data-test="prediction-range">
                {{ t('range', { from: formatDay(p['range-min'], lang, 'short'), to: formatDay(p['range-max'], lang, 'short') }) }}
              </p>
            </li>
          </ol>
        </article>
        <p class="forecast-note tiny" data-test="forecast-note">{{ t('forecastNote') }}</p>
      </template>
    </LoadState>
  </section>
</template>

<style scoped>
.gem {
  background: linear-gradient(135deg, var(--menstruation), var(--accent));
  color: var(--on-accent);
}

.timeline { display: flex; flex-direction: column; gap: var(--s-2); margin: 0; padding: 0; list-style: none; }

.item {
  padding: var(--s-3) var(--s-3) var(--s-3) var(--s-3);
  border-radius: var(--r-m);
  background: var(--accent-wash);
  animation: rise var(--slow) var(--ease) both;
  animation-delay: calc(var(--i, 0) * 50ms);
}

.item-main {
  display: grid;
  grid-template-columns: auto 1fr auto;
  grid-template-areas: 'num date confidence' 'num meta meta';
  align-items: center;
  column-gap: var(--s-3);
  row-gap: var(--s-1);
}

.item-number {
  grid-area: num;
  align-self: start;
  display: grid;
  place-items: center;
  width: 1.625rem;
  height: 1.625rem;
  border-radius: var(--r-full);
  background: linear-gradient(135deg, var(--menstruation), var(--accent));
  color: var(--on-accent);
  font-size: var(--fs-xs);
  font-weight: 600;
}

.item-date { grid-area: date; color: var(--ink-strong); font-size: var(--fs-s); font-weight: 600; }

.item-confidence { grid-area: confidence; }

.item-meta { grid-area: meta; display: flex; flex-direction: column; }

.faint { color: var(--faint); }

.item-range {
  margin-top: var(--s-2);
  padding-top: var(--s-2);
  border-top: 1px solid var(--line-soft);
  color: var(--faint);
}

/* The trend, one line under the subtitle: a teal-washed chip. */
.trend-line {
  display: inline-flex;
  align-items: center;
  gap: var(--s-2);
  margin-top: var(--s-2);
  padding: var(--s-1) var(--s-3);
  border-radius: var(--r-full);
  background: var(--teal-wash);
  color: var(--teal-ink);
  font-size: var(--fs-xs-plus);
  font-weight: 500;
  animation: rise var(--slow) var(--ease) both;
}

.forecast-note { margin: var(--s-3) var(--s-2) 0; color: var(--faint); text-align: center; }

.forecast .card { padding: var(--s-4); }

.forecast .card-head { margin-bottom: var(--s-3); }

.forecast .card-head h3 { font-size: var(--fs-m); }

.forecast .chip-icon { width: 2rem; height: 2rem; }
</style>
