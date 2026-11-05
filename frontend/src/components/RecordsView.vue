<script setup lang="ts">
// Records: every period, newest first; add, edit, delete; import and
// export of the desktop app's data.json.
import { computed, ref, watch } from 'vue';
import { addDays, formatDay } from '../dates';
import { saveBlob } from '../download';
import { daysText, errorText, lang, t, type MessageKey } from '../i18n';
import { useStore } from '../state';
import type { Cycle, NewCycle } from '../types';
import AppIcon from './AppIcon.vue';
import ConfirmDialog from './ConfirmDialog.vue';
import CycleSheet from './CycleSheet.vue';
import LoadState from './LoadState.vue';

/** Incremented by the parent to open the "new record" form. */
const props = defineProps<{ addRequest: number }>();

const store = useStore();
const data = store.data;

const cycles = computed<Cycle[]>(() => data.records.value?.cycles ?? []);
const stats = computed(() => data.todayInfo.value?.stats ?? null);

const isOngoing = (c: Cycle): boolean => !c.end || !c.length;

const rangeText = (c: Cycle): string =>
  `${formatDay(c.start, lang.value)} - ${isOngoing(c) || !c.end ? t('ongoing') : formatDay(c.end, lang.value)}`;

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

// --- Import / export ----------------------------------------------------

interface Note {
  key: MessageKey;
  params: Record<string, string | number>;
}
const note = ref<Note | null>(null);
const dataError = ref<unknown>(null);
const exporting = ref(false);

async function exportRecords(): Promise<void> {
  exporting.value = true;
  note.value = null;
  dataError.value = null;
  try {
    const file = await store.exportFile();
    saveBlob(file.blob, file.filename);
    note.value = { key: 'exportOk', params: { name: file.filename } };
  } catch (e) {
    dataError.value = e;
  } finally {
    exporting.value = false;
  }
}

const fileInput = ref<HTMLInputElement | null>(null);
const pendingImport = ref<{ name: string; text: string } | null>(null);
const importBusy = ref(false);
const importError = ref<unknown>(null);

async function fileChosen(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = ''; // the same file can be chosen again
  if (!file) return;
  note.value = null;
  dataError.value = null;
  try {
    pendingImport.value = { name: file.name, text: await file.text() };
    importError.value = null;
  } catch (e) {
    dataError.value = e;
  }
}

async function confirmImport(): Promise<void> {
  if (!pendingImport.value) return;
  importBusy.value = true;
  try {
    const n = await store.importFile(pendingImport.value.text);
    pendingImport.value = null;
    note.value = { key: 'importOk', params: { n } };
  } catch (e) {
    importError.value = e;
  } finally {
    importBusy.value = false;
  }
}

const retry = () => void store.load();
</script>

<template>
  <section class="records" :aria-label="t('tabRecords')">
    <header class="screen-head records-head">
      <h2 class="screen-title">{{ t('recordsTitle') }}</h2>
      <button type="button" class="btn btn-primary" data-test="add" @click="openAdd">
        <AppIcon name="plus" />{{ t('addRecord') }}
      </button>
    </header>

    <LoadState :loading="data.records.loading" :error="data.records.error" :ready="data.records.value !== null" @retry="retry">
      <div v-if="cycles.length === 0" class="card empty rise" data-test="records-empty">
        <div class="orb"><AppIcon name="calendar" /></div>
        <p>{{ t('noRecords') }}</p>
      </div>
      <ul v-else class="list" data-test="records">
        <li
          v-for="(cycle, i) in cycles"
          :key="cycle.id"
          class="card record rise"
          :class="{ ongoing: isOngoing(cycle) }"
          :style="{ '--i': Math.min(i, 8) }"
          :data-id="cycle.id"
          data-test="record"
        >
          <p class="record-range" data-test="record-range">
            {{ formatDay(cycle.start, lang) }} - {{ isOngoing(cycle) || !cycle.end ? t('ongoing') : formatDay(cycle.end, lang) }}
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
                  :aria-label="t('editRecord', { range: rangeText(cycle) })"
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
                :aria-label="t('deleteRecord', { range: rangeText(cycle) })"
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
    </LoadState>

    <section class="card data rise" data-test="data">
      <div class="card-head">
        <span class="chip-icon tint-teal"><AppIcon name="calendar" /></span>
        <div>
          <h3>{{ t('dataTitle') }}</h3>
          <p class="muted tiny">{{ t('dataText') }}</p>
        </div>
      </div>
      <div class="data-actions">
        <button type="button" class="btn" :disabled="exporting" data-test="export" @click="exportRecords">
          <AppIcon name="download" />{{ exporting ? t('working') : t('export') }}
        </button>
        <button type="button" class="btn" data-test="import" @click="fileInput?.click()">
          <AppIcon name="upload" />{{ t('import') }}
        </button>
        <input
          ref="fileInput"
          class="visually-hidden"
          type="file"
          accept=".json,application/json"
          tabindex="-1"
          aria-hidden="true"
          data-test="import-file"
          @change="fileChosen"
        />
      </div>
      <p v-if="note" class="notice notice-ok data-note" role="status" data-test="data-note">
        <AppIcon name="check" class="icon-s" />{{ t(note.key, note.params) }}
      </p>
      <p v-if="dataError" class="alert data-note" role="alert" data-test="data-error">{{ errorText(dataError) }}</p>
    </section>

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

    <ConfirmDialog
      v-if="pendingImport"
      :message="t('importConfirm', { name: pendingImport.name, n: cycles.length })"
      :confirm-label="t('importReplace')"
      :busy="importBusy"
      :error="importError ? t('importFailed', { message: errorText(importError) }) : null"
      @confirm="confirmImport"
      @cancel="pendingImport = null"
    />
  </section>
</template>

<style scoped>
.records-head { display: flex; align-items: center; justify-content: space-between; gap: var(--s-3); }

.list { margin: 0; padding: 0; list-style: none; }

.record { padding: var(--s-4) var(--s-4) var(--s-2) var(--s-5); }

.record.ongoing { border-color: var(--line); background: var(--accent-wash); }

.record-range { color: var(--ink-strong); font-weight: 600; }

.record-foot { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }

.record-meta { flex: 1; min-width: 0; color: var(--muted); font-size: var(--fs-s); }

.record:not(.ongoing) .meta-part { white-space: nowrap; }

.record.ongoing .record-meta { padding-bottom: var(--s-2); }

.record-actions { display: flex; align-items: center; flex: none; gap: var(--s-1); }

.record-actions .btn-icon { color: var(--faint); }

.btn-small { padding: 0 var(--s-4); font-size: var(--fs-s); }

.data { margin-top: var(--s-7); }

.data-actions { display: flex; gap: var(--s-2); }

.data-actions .btn { flex: 1; }

.data-note { margin-top: var(--s-4); }
</style>
