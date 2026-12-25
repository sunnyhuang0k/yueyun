<script setup lang="ts">
// Jump to a month: a year stepper and the twelve months of that year.
import { computed, ref } from 'vue';
import { monthOf, type Month } from '../calendar';
import { monthNames } from '../dates';
import { lang, t } from '../i18n';
import AppIcon from './AppIcon.vue';
import BottomSheet from './BottomSheet.vue';

const props = defineProps<{ month: Month; today: string }>();
const emit = defineEmits<{ pick: [month: Month]; close: [] }>();

const year = ref(props.month.year);
const names = computed(() => monthNames(lang.value));
const current = computed(() => monthOf(props.today));
</script>

<template>
  <BottomSheet :title="t('pickMonth')" @close="emit('close')">
    <div class="picker" data-test="month-picker">
      <div class="years">
        <button type="button" class="btn btn-quiet btn-icon" :aria-label="t('prevYear')" data-test="picker-prev" @click="year -= 1">
          <AppIcon name="chevron" class="prev" />
        </button>
        <p class="year" aria-live="polite" data-test="picker-year">{{ year }}</p>
        <button type="button" class="btn btn-quiet btn-icon" :aria-label="t('nextYear')" data-test="picker-next" @click="year += 1">
          <AppIcon name="chevron" class="next" />
        </button>
      </div>
      <ol class="months">
        <li v-for="(name, k) in names" :key="k">
          <button
            type="button"
            class="month"
            :class="{ current: year === current.year && k + 1 === current.month }"
            :aria-pressed="year === month.year && k + 1 === month.month"
            :data-month="k + 1"
            @click="emit('pick', { year, month: k + 1 })"
          >
            {{ name }}
          </button>
        </li>
      </ol>
    </div>
  </BottomSheet>
</template>

<style scoped>
.years { display: flex; align-items: center; justify-content: center; margin-bottom: var(--s-4); }

.years > * + * { margin-left: var(--s-4); }

.year {
  min-width: 5rem;
  color: var(--ink-strong);
  font-family: var(--font-display);
  font-size: var(--fs-xl);
  font-variant-numeric: lining-nums;
  text-align: center;
}

.prev { transform: rotate(90deg); }

.next { transform: rotate(-90deg); }

.months { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s-2); margin: 0; padding: 0; list-style: none; }

.month {
  width: 100%;
  min-height: var(--tap);
  border: var(--hairline) solid var(--line);
  border-radius: var(--r-m);
  background: var(--card-solid);
  color: var(--ink);
  font-size: var(--fs-m);
  transition: background var(--fast) var(--ease), transform var(--fast) var(--ease);
}

.month:active { transform: scale(0.97); }

/* This month (today's): a rose edge. */
.month.current { border-color: var(--accent); color: var(--accent-deep); }

/* The month shown: filled. */
.month[aria-pressed='true'] { border-color: var(--accent); background: var(--accent); color: var(--on-accent); font-weight: var(--fw-semi); }
</style>
