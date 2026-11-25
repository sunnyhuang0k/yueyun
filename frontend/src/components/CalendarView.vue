<script setup lang="ts">
// Calendar: the past (the records) and the future (the forecast) on one
// screen, either as a month of days — tap a day to see what it is and
// record a period's start or end on it — or as the list of the records
// (what a doctor wants to see).  Editing and deleting records, from the
// month or from the list, go through here.
import { computed, ref } from 'vue';
import { addMonths, inMonth, monthOf, type CalendarData, type Month } from '../calendar';
import { errorText, t, type MessageKey } from '../i18n';
import { calendarMode, type CalendarMode } from '../prefs';
import { useStore } from '../state';
import type { Cycle, NewCycle } from '../types';
import ConfirmDialog from './ConfirmDialog.vue';
import CycleSheet from './CycleSheet.vue';
import DayPanel from './DayPanel.vue';
import LoadState from './LoadState.vue';
import MonthCalendar from './MonthCalendar.vue';
import MonthPicker from './MonthPicker.vue';
import RecordList from './RecordList.vue';

const store = useStore();
const data = store.data;

const MODES: readonly { id: CalendarMode; label: MessageKey }[] = [
  { id: 'month', label: 'viewMonth' },
  { id: 'list', label: 'viewList' },
];

const cycles = computed<Cycle[]>(() => data.records.value?.cycles ?? []);

/** What the month is drawn from: the records, api/forecast's predictions, today. */
const calendar = computed<CalendarData>(() => ({
  cycles: cycles.value,
  predictions: data.forecast.value?.predictions ?? [],
  today: data.today,
}));
const hasPredictions = computed(() => (data.forecast.value?.predictions?.length ?? 0) > 0);

// --- The month shown and the chosen day ----------------------------------

const shown = ref<Month>(monthOf(data.today));
const selected = ref(data.today);
const slide = ref<'next' | 'prev' | null>(null);
const picking = ref(false);

function show(month: Month): void {
  const from = shown.value.year * 12 + shown.value.month;
  const to = month.year * 12 + month.month;
  if (from === to) return;
  slide.value = to > from ? 'next' : 'prev';
  shown.value = month;
}

const move = (months: number): void => show(addMonths(shown.value, months));

/** A day of the month around: chosen, and its month shown. */
function select(day: string): void {
  selected.value = day;
  if (!inMonth(day, shown.value)) show(monthOf(day));
}

/** 「今天」 is offered only away from today: another month shown, or another day chosen. */
const awayFromToday = computed(() => selected.value !== data.today || !inMonth(data.today, shown.value));

function goToday(): void {
  selected.value = data.today;
  show(monthOf(data.today));
}

function pick(month: Month): void {
  picking.value = false;
  show(month);
}

// --- Edit form ---------------------------------------------------------------

/** The record whose dates are being edited. */
const editing = ref<Cycle | null>(null);

const openEdit = (cycle: Cycle): void => {
  editing.value = cycle;
};

function save(value: NewCycle): Promise<unknown> {
  const cycle = editing.value;
  return cycle ? store.update(cycle.id, value) : Promise.resolve();
}

// --- Delete -----------------------------------------------------------------

const deleting = ref<Cycle | null>(null);
const deleteBusy = ref(false);
const deleteError = ref<unknown>(null);

function askDelete(cycle: Cycle): void {
  deleting.value = cycle;
  deleteError.value = null;
}

async function confirmDelete(): Promise<void> {
  if (!deleting.value) return;
  deleteBusy.value = true;
  try {
    await store.remove(deleting.value.id);
    deleting.value = null;
  } catch (e) {
    deleteError.value = e;
  } finally {
    deleteBusy.value = false;
  }
}

const monthReady = computed(() => data.records.value !== null && data.forecast.value !== null);
const monthLoading = computed(() => data.records.loading || data.forecast.loading);
const monthError = computed(() => data.records.error ?? data.forecast.error);
const retry = () => void store.load();
</script>

<template>
  <section class="calendar" :aria-label="t('tabCalendar')">
    <!-- The title is the view switch: two words, the one shown in ink -->
    <header class="screen-head">
      <div class="title-row">
        <h2 class="screen-title views">
          <span class="views-group" role="group" :aria-label="t('viewSwitch')" data-test="view-switch">
            <template v-for="(m, k) in MODES" :key="m.id">
              <span v-if="k > 0" class="views-sep" aria-hidden="true" />
              <button
                type="button"
                class="view"
                :aria-pressed="calendarMode === m.id"
                :data-view="m.id"
                @click="calendarMode = m.id"
              >
                {{ t(m.label) }}
              </button>
            </template>
          </span>
        </h2>
        <button
          v-if="calendarMode === 'month' && awayFromToday"
          type="button"
          class="go-today"
          data-test="go-today"
          @click="goToday"
        >
          {{ t('goToday') }}
        </button>
      </div>
    </header>

    <LoadState v-if="calendarMode === 'month'" :loading="monthLoading" :error="monthError" :ready="monthReady" @retry="retry">
      <div class="stack">
        <MonthCalendar
          :month="shown"
          :selected="selected"
          :data="calendar"
          :slide="slide"
          class="rise"
          @select="select"
          @move="move"
          @pick="picking = true"
        />
        <DayPanel :day="selected" :data="calendar" class="rise" style="--i: 1" @edit="openEdit" @delete="askDelete" />
      </div>
      <p v-if="hasPredictions" class="note" data-test="calendar-note">{{ t('forecastNote') }}</p>
    </LoadState>

    <RecordList v-else @edit="openEdit" @delete="askDelete" />

    <MonthPicker v-if="picking" :month="shown" :today="data.today" @pick="pick" @close="picking = false" />

    <CycleSheet v-if="editing" :cycle="editing" :cycles="cycles" :save="save" @close="editing = null" />

    <ConfirmDialog
      v-if="deleting"
      :message="t('deleteConfirm')"
      :confirm-label="t('delete')"
      :busy="deleteBusy"
      :error="deleteError ? errorText(deleteError) : null"
      @confirm="confirmDelete"
      @cancel="deleting = null"
    />
  </section>
</template>

<style scoped>
/* On the line of the menu button: the view switch as the title, 「今天」
   at its right, a quiet link. */
.title-row { display: flex; align-items: center; justify-content: space-between; gap: var(--s-3); }

/* The two words keep the title's font and size; the one not shown is
   faint, the one shown in ink with a short rose line under it.  No
   capsule, no border: a title that answers a tap. */
.views-group { display: inline-flex; align-items: center; gap: var(--s-1); margin-left: calc(-1 * var(--s-2)); }

.view {
  position: relative;
  min-height: var(--tap);
  padding: 0 var(--s-2);
  border: 0;
  background: transparent;
  color: var(--faint);
  font: inherit;
  letter-spacing: inherit;
  transition: color var(--fast) var(--ease);
}

.view::after {
  content: '';
  position: absolute;
  bottom: var(--s-1);
  left: var(--s-2);
  width: var(--s-4);
  height: var(--stroke);
  border-radius: var(--r-full);
  background: var(--accent);
  opacity: 0;
  transform: scaleX(0.4);
  transform-origin: left;
  transition: opacity var(--fast) var(--ease), transform var(--fast) var(--ease);
}

.view[aria-pressed='true'] { color: var(--ink-strong); }

.view[aria-pressed='true']::after { opacity: 1; transform: none; }

.view:active { color: var(--muted); }

/* A thin slanted hairline between the two words. */
.views-sep { width: var(--hairline); height: 0.9em; background: var(--faint); opacity: 0.6; transform: rotate(18deg); }

.go-today {
  min-height: var(--tap);
  padding: 0 var(--s-2);
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--fs-s);
  font-weight: var(--fw-medium);
  white-space: nowrap;
  transition: color var(--fast) var(--ease);
}

.go-today:active { color: var(--accent-deep); }

.note { margin: var(--s-4) var(--s-2) 0; color: var(--muted); font-size: var(--fs-xs); text-align: center; }
</style>
