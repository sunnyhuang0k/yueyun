<script setup lang="ts">
// Records: every period, newest first; add, edit, delete.  Import and
// export of the desktop app's data.json live in Settings (SettingsData).
import { computed, ref, watch } from 'vue';
import { addDays } from '../dates';
import { daysText, errorText, rangeText, t, type MessageKey } from '../i18n';
import { useStore } from '../state';
import type { Cycle, NewCycle } from '../types';
import AppIcon from './AppIcon.vue';
import ConfirmDialog from './ConfirmDialog.vue';
import CycleSheet from './CycleSheet.vue';
import LoadState from './LoadState.vue';
import RecordDecisions from './RecordDecisions.vue';

/** Incremented by the parent to open the "new record" form. */
const props = defineProps<{ addRequest: number }>();

const store = useStore();
const data = store.data;

const cycles = computed<Cycle[]>(() => data.records.value?.cycles ?? []);

/** The list shows the latest periods, about a year; more on demand.  The
 *  statistics always use them all. */
const PAGE = 12;
const shown = ref(PAGE);
const visible = computed(() => cycles.value.slice(0, shown.value));
const hidden = computed(() => Math.max(0, cycles.value.length - shown.value));
const stats = computed(() => data.todayInfo.value?.stats ?? null);

const isOngoing = (c: Cycle): boolean => !c.end || !c.length;

const cycleRange = (c: Cycle): string => rangeText(c.start, isOngoing(c) ? null : c.end);

/** Days between this start and the previous one (desktop: stats.cycleLengths[i]). */
const cycleLength = (i: number): number | undefined =>
  i < cycles.value.length - 1 ? stats.value?.['cycle-lengths'][i] : undefined;

/** ["经期 6 天", "周期 31 天"], or the ongoing reminder alone. */
function recordMeta(c: Cycle, i: number): string[] {
  if (isOngoing(c) || c.length === null) return [t('recordOngoingMeta')];
  const period = t('periodDays', { days: daysText(c.length) });
  const between = cycleLength(i);
  return between === undefined ? [period] : [period, t('cycleDays', { days: daysText(between) })];
}

type LengthClass = { key: MessageKey; tone: string };
const lengthClass = (length: number): LengthClass =>
  length <= 4
    ? { key: 'lengthShort', tone: 'pill-teal' }
    : length <= 6
      ? { key: 'lengthNormal', tone: 'pill-amber' }
      : { key: 'lengthLong', tone: 'pill-rose' };

// --- Add / edit form ---------------------------------------------------

interface FormState {
  cycle: Cycle | null;
  start: string;
  end: string;
}
const form = ref<FormState | null>(null);

function openAdd(): void {
  const avg = stats.value?.['avg-period-length'];
  form.value = {
    cycle: null,
    start: data.today,
    end: avg ? addDays(data.today, Math.round(avg) - 1) : '',
  };
}

const openEdit = (cycle: Cycle): void => {
  form.value = { cycle, start: cycle.start, end: cycle.end ?? '' };
};

watch(
  () => props.addRequest,
  (n) => {
    if (n > 0) openAdd();
  },
  { immediate: true },
);

function save(value: NewCycle): Promise<unknown> {
  const editing = form.value?.cycle;
  return editing ? store.update(editing.id, value) : store.add(value);
}

// --- Delete --------------------------------------------------------------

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

const retry = () => void store.load();
</script>

<template>
  <section class="records" :aria-label="t('tabRecords')">
    <header class="screen-head records-head">
      <h2 class="screen-title">{{ t('recordsTitle') }}</h2>
      <button type="button" class="btn btn-primary btn-small" data-test="add" @click="openAdd">
        <AppIcon name="plus" />{{ t('addRecord') }}
      </button>
    </header>

    <LoadState :loading="data.records.loading" :error="data.records.error" :ready="data.records.value !== null" @retry="retry">
      <RecordDecisions />
      <div v-if="cycles.length === 0" class="card empty rise" data-test="records-empty">
        <div class="orb"><AppIcon name="calendar" /></div>
        <p>{{ t('noRecords') }}</p>
      </div>
      <ul v-else class="list" data-test="records">
        <li
          v-for="(cycle, i) in visible"
          :key="cycle.id"
          class="card record rise"
          :class="{ ongoing: isOngoing(cycle) }"
          :style="{ '--i': Math.min(i, 8) }"
          :data-id="cycle.id"
          data-test="record"
        >
          <p class="record-range" data-test="record-range">
            {{ cycleRange(cycle) }}
          </p>
          <div class="record-foot">
            <p class="record-meta" data-test="record-meta">
              <template v-for="(part, k) in recordMeta(cycle, i)" :key="k"><template v-if="k > 0"> · </template><span class="meta-part">{{ part }}</span></template>
            </p>
            <div class="record-actions">
              <button
                v-if="isOngoing(cycle) || cycle.length === null"
                type="button"
                class="btn btn-primary btn-small btn-pulse"
                data-test="add-end"
                @click="openEdit(cycle)"
              >
                {{ t('addEndDate') }}
              </button>
              <template v-else>
                <span class="pill" :class="lengthClass(cycle.length).tone" data-test="length-class">
                  {{ t(lengthClass(cycle.length).key) }}
                </span>
                <button
                  type="button"
                  class="btn btn-quiet btn-icon"
                  :aria-label="t('editRecord', { range: cycleRange(cycle) })"
                  :title="t('edit')"
                  data-test="edit"
                  @click="openEdit(cycle)"
                >
                  <AppIcon name="edit" />
                </button>
              </template>
              <button
                type="button"
                class="btn btn-quiet btn-icon"
                :aria-label="t('deleteRecord', { range: cycleRange(cycle) })"
                :title="t('delete')"
                data-test="delete"
                @click="askDelete(cycle)"
              >
                <AppIcon name="trash" />
              </button>
            </div>
          </div>
        </li>
      </ul>
      <button v-if="hidden > 0" type="button" class="btn btn-block more" data-test="show-earlier" @click="shown += PAGE">
        {{ t('showEarlier', { n: hidden }) }}
      </button>
    </LoadState>

    <CycleSheet
      v-if="form"
      :cycle="form.cycle"
      :start="form.start"
      :end="form.end"
      :cycles="cycles"
      :save="save"
      @close="form = null"
    />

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
.records-head { margin-bottom: var(--s-4); display: flex; align-items: center; justify-content: space-between; gap: var(--s-3); }

.list { margin: 0; padding: 0; list-style: none; }

.more { margin-top: var(--s-3); }

.record { padding: var(--s-3) var(--s-3) var(--s-1) var(--s-4); }

.list > .record + .record { margin-top: var(--s-3); }

.record.ongoing { border-color: var(--line); background: var(--accent-wash); }

.record-range { color: var(--ink-strong); font-size: var(--fs-s); font-weight: 600; }

.record-foot { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }

.record-meta { flex: 1; min-width: 0; color: var(--muted); font-size: var(--fs-xs-plus); }

.record:not(.ongoing) .meta-part { white-space: nowrap; }

.record.ongoing .record-meta { padding-bottom: var(--s-2); }

.record-actions { display: flex; align-items: center; flex: none; gap: var(--s-1); }

.record-actions .btn-icon { color: var(--faint); }
</style>
