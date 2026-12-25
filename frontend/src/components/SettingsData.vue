<script setup lang="ts">
// The desktop-compatible data.json is presented as a backup: saving writes
// and verifies one file; restoring validates it first, says what it will
// replace, then uses the existing atomic import path.
import { computed, ref } from 'vue';
import * as api from '../api';
import { formatDay, todayLocal } from '../dates';
import { hasNativeFiles, openNativeFile, readFile, saveFile } from '../download';
import { errorText, lang, t, type MessageKey } from '../i18n';
import { useStore } from '../state';
import type { ImportPreview, Settings } from '../types';
import AppIcon from './AppIcon.vue';
import ConfirmDialog from './ConfirmDialog.vue';

defineProps<{ lastBackup: string | null | undefined }>();
const emit = defineEmits<{ settings: [value: Settings] }>();
const store = useStore();

interface Note {
  key: MessageKey;
  params: Record<string, string | number>;
}

const note = ref<Note | null>(null);
/** Why nothing was saved or restored, in the user's words. */
const problem = ref<(() => string) | null>(null);
const backingUp = ref(false);
/** The phone's file window is open, or the file is being read. */
const choosing = ref(false);

/** The app shell rejects with a text or a plain `{ message }` object. */
const detail = (e: unknown): string =>
  typeof e === 'object' && e !== null && !(e instanceof Error) && 'message' in e ? String(e.message) : errorText(e);

async function backUp(): Promise<void> {
  backingUp.value = true;
  note.value = null;
  problem.value = null;
  try {
    const file = await store.exportFile();
    if (!await saveFile(file.text, file.filename)) return;
    emit('settings', await api.recordBackup(store.data.today));
    note.value = { key: 'backupOk', params: { name: file.filename } };
  } catch (e) {
    problem.value = () => t('backupFailed', { message: detail(e) });
  } finally {
    backingUp.value = false;
  }
}

const fileInput = ref<HTMLInputElement | null>(null);
const pendingRestore = ref<{ text: string; preview: ImportPreview } | null>(null);
const restoring = ref(false);
const restoreError = ref<unknown>(null);

/** Read a file, then ask before restoring it; a file that is no backup changes nothing. */
async function choose(read: () => Promise<string | undefined>): Promise<void> {
  choosing.value = true;
  note.value = null;
  problem.value = null;
  restoreError.value = null;
  try {
    const text = await read();
    if (text !== undefined) pendingRestore.value = { text, preview: await api.previewDesktop(text) };
  } catch (e) {
    const refused = e instanceof api.ApiError && e.status < 500;
    problem.value = () => (refused ? t('restoreBadFile') : t('restoreFailed', { message: detail(e) }));
  } finally {
    choosing.value = false;
  }
}

function chooseRestore(): void {
  if (hasNativeFiles()) void choose(openNativeFile);
  else fileInput.value?.click();
}

function fileChosen(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) void choose(() => readFile(file));
  input.value = ''; // the same file can be chosen again
}

const restoreQuestion = computed(() => {
  const preview = pendingRestore.value?.preview;
  if (!preview) return [];
  const saved = preview['last-saved'];
  const date = saved === null ? t('backupDateUnknown') : formatDay(todayLocal(new Date(saved)), lang.value);
  const lines = [
    t('restoreDate', { date }),
    t('restoreCounts', { backup: preview.imported, current: preview.current }),
  ];
  if (preview.newer) lines.push(t('restoreNewer'));
  lines.push(t('restoreReplaces'));
  return lines;
});

async function confirmRestore(): Promise<void> {
  if (!pendingRestore.value) return;
  restoring.value = true;
  try {
    const n = await store.importFile(pendingRestore.value.text);
    pendingRestore.value = null;
    note.value = { key: 'restoreOk', params: { n } };
  } catch (e) {
    restoreError.value = e;
  } finally {
    restoring.value = false;
  }
}
</script>

<template>
  <section class="card rise" style="--i: 3" data-test="data">
    <div class="card-head">
      <span class="chip-icon tint-teal"><AppIcon name="calendar" /></span>
      <div>
        <h3>{{ t('dataTitle') }}</h3>
        <p class="muted tiny">{{ t('dataText') }}</p>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="btn" :disabled="backingUp" data-test="backup" @click="backUp">
        <AppIcon name="download" />{{ backingUp ? t('working') : t('backupData') }}
      </button>
      <button type="button" class="btn" :disabled="choosing" data-test="restore" @click="chooseRestore">
        <AppIcon name="upload" />{{ t('restoreData') }}
      </button>
      <input
        ref="fileInput"
        class="visually-hidden"
        type="file"
        accept=".json,application/json"
        tabindex="-1"
        aria-hidden="true"
        data-test="restore-file"
        @change="fileChosen"
      />
    </div>
    <p v-if="lastBackup !== undefined" class="muted tiny last-backup" data-test="last-backup">
      {{ lastBackup ? t('lastBackup', { date: formatDay(lastBackup, lang) }) : t('neverBackedUp') }}
    </p>
    <p v-if="note" class="notice notice-ok note" role="status" data-test="data-note">
      <AppIcon name="check" class="icon-s" />{{ t(note.key, note.params) }}
    </p>
    <p v-if="problem" class="alert note" role="alert" data-test="data-error">{{ problem() }}</p>

    <Teleport to="body">
      <ConfirmDialog
        v-if="pendingRestore"
        :message="restoreQuestion"
        :confirm-label="t('restoreConfirm')"
        :busy="restoring"
        :error="restoreError ? t('restoreFailed', { message: detail(restoreError) }) : null"
        @confirm="confirmRestore"
        @cancel="pendingRestore = null"
      />
    </Teleport>
  </section>
</template>

<style scoped>
/* Side by side when both labels fit, one under the other when not (fr and
   en on a 360px phone), as in About. */
.actions { display: flex; flex-wrap: wrap; margin: 0 calc(-1 * var(--s-2)) calc(-1 * var(--s-2)) 0; }

.actions .btn { flex: 1 1 auto; margin: 0 var(--s-2) var(--s-2) 0; }

.last-backup, .note { margin-top: var(--s-3); }
</style>
