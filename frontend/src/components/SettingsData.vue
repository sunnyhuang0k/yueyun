<script setup lang="ts">
// Import and export of the desktop app's data.json: export downloads the
// records; import replaces them all, after confirmation.
import { computed, ref } from 'vue';
import { saveFile } from '../download';
import { errorText, t, type MessageKey } from '../i18n';
import { useStore } from '../state';
import AppIcon from './AppIcon.vue';
import ConfirmDialog from './ConfirmDialog.vue';

const store = useStore();

/** How many records an import would replace. */
const recordCount = computed(() => store.data.records.value?.cycles.length ?? 0);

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
    if (await saveFile(file.bytes, file.filename)) {
      note.value = { key: 'exportOk', params: { name: file.filename } };
    }
  } catch (e) {
    // The app shell's plugins reject with `{ message }` objects.
    dataError.value = typeof e === 'object' && e !== null && !(e instanceof Error) && 'message' in e ? new Error(String(e.message)) : e;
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
</script>

<template>
  <section class="card rise" style="--i: 4" data-test="data">
    <div class="card-head">
      <span class="chip-icon tint-teal"><AppIcon name="calendar" /></span>
      <div>
        <h3>{{ t('dataTitle') }}</h3>
        <p class="muted tiny">{{ t('dataText') }}</p>
      </div>
    </div>
    <div class="actions">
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
    <p v-if="note" class="notice notice-ok note" role="status" data-test="data-note">
      <AppIcon name="check" class="icon-s" />{{ t(note.key, note.params) }}
    </p>
    <p v-if="dataError" class="alert note" role="alert" data-test="data-error">{{ errorText(dataError) }}</p>

    <!-- Out of the card: its backdrop-filter would hold the fixed scrim inside it. -->
    <Teleport to="body">
      <ConfirmDialog
        v-if="pendingImport"
        :message="t('importConfirm', { name: pendingImport.name, n: recordCount })"
        :confirm-label="t('importReplace')"
        :busy="importBusy"
        :error="importError ? t('importFailed', { message: errorText(importError) }) : null"
        @confirm="confirmImport"
        @cancel="pendingImport = null"
      />
    </Teleport>
  </section>
</template>

<style scoped>
.actions { display: flex; gap: var(--s-2); }

.actions .btn { flex: 1; }

.note { margin-top: var(--s-3); }
</style>
