<script setup lang="ts">
// Calendar: the past (the records) and the future (the forecast) on one
// screen, either as a month of days — tap a day to see what it is and
// record a period's start or end on it — or as the list of the records
// (what a doctor wants to see).  Editing records, from the month or the
// list, and deleting them, from the list only, go through here.
import { computed, ref } from 'vue';
import { addMonths, inMonth, monthOf, type CalendarData, type Month } from '../calendar';
import { errorText, rangeText, t, type MessageKey } from '../i18n';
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

/** The first day of an older period being added, or null. */
const backfilling = ref<string | null>(null);


function save(value: NewCycle): Promise<unknown> {
  const cycle = editing.value;
  return cycle ? store.update(cycle.id, value) : store.add(value);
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
    <!-- On the line of the menu button: the view switch in place of a
         title (the tab bar names the screen), 「今天」 next to the menu. -->
    <header class="screen-head">
      <div class="title-row">
        <h2 class="visually-hidden">{{ t('tabCalendar') }}</h2>
        <div class="segmented" role="group" :aria-label="t('viewSwitch')" data-test="view-switch">
          <button
            v-for="m in MODES"
            :key="m.id"
            type="button"
            class="seg-btn view"
            :aria-pressed="calendarMode === m.id"
            :data-view="m.id"
            @click="calendarMode = m.id"
          >
            {{ t(m.label) }}
          </button>
        </div>
        <button
          v-if="calendarMode === 'month' && awayFromToday"
          type="button"
          class="btn btn-soft btn-small go-today"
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
        <DayPanel :day="selected" :data="calendar" class="rise" style="--i: 1" @edit="openEdit" @backfill="backfilling = $event" />
      </div>
    </LoadState>

    <RecordList v-else @edit="openEdit" @delete="askDelete" />

    <MonthPicker v-if="picking" :month="shown" :today="data.today" @pick="pick" @close="picking = false" />

    <CycleSheet v-if="editing" :cycle="editing" :cycles="cycles" :save="save" @close="editing = null" />
    <CycleSheet
      v-if="backfilling"
      :cycle="null"
      :day="backfilling"
      :cycles="cycles"
      :save="save"
      @close="backfilling = null"
    />

    <ConfirmDialog
      v-if="deleting"
      :message="t('deleteConfirm', { range: rangeText(deleting.start, deleting.end) })"
      :confirm-label="t('delete')"
      :busy="deleteBusy"
      :error="deleteError ? errorText(deleteError) : null"
      @confirm="confirmDelete"
      @cancel="deleting = null"
    />
  </section>
</template>

<style scoped>
.title-row { display: flex; align-items: center; justify-content: space-between; min-height: var(--tap); }

.go-today { margin-left: var(--s-3); white-space: nowrap; }

/* Narrow phones: in French the switch and « Aujourd’hui » would run under
   the menu button. */
@media (max-width: 389px) {
  .title-row .seg-btn { min-width: 3.5rem; padding: 0 var(--s-2); }

  .title-row .go-today { margin-left: var(--s-1); padding: 0 var(--s-2); }
}

</style>
