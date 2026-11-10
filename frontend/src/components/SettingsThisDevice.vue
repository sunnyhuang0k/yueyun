<script setup lang="ts">
// This device: the name the paired devices show, and whether sync runs.
import { computed, ref, useId, watch } from 'vue';
import * as api from '../api';
import { t } from '../i18n';
import type { Settings } from '../types';
import AppIcon from './AppIcon.vue';
import OutcomeNote, { type Note } from './OutcomeNote.vue';

const props = defineProps<{ settings: Settings }>();
const emit = defineEmits<{ saved: [settings: Settings] }>();

const inputId = useId();
const name = ref(props.settings.device.name);
watch(
  () => props.settings.device.name,
  (value) => (name.value = value),
);

const busy = ref(false);
const note = ref<Note | null>(null);
const changed = computed(() => name.value.trim() !== '' && name.value.trim() !== props.settings.device.name);

/** Typing again: the last outcome no longer applies. */
function edited(): void {
  note.value = null;
}

async function save(): Promise<void> {
  if (!changed.value || busy.value) return;
  busy.value = true;
  note.value = null;
  try {
    emit('saved', await api.saveSettings({ name: name.value.trim(), relays: props.settings.relays }));
    note.value = { tone: 'ok', key: 'saved' };
  } catch (error) {
    note.value = { tone: 'error', error };
  } finally {
    busy.value = false;
  }
}

/** Sync off, on without a relay, on with one. */
const status = computed(() =>
  !props.settings.sync
    ? { key: 'syncOff' as const, tone: 'off' }
    : props.settings['relay-connected']
      ? { key: 'syncRelayOn' as const, tone: 'on' }
      : { key: 'syncRelayOff' as const, tone: 'partial' },
);
</script>

<template>
  <section class="card rise" style="--i: 0" data-test="this-device">
    <div class="card-head">
      <span class="chip-icon tint-rose"><AppIcon name="phone" /></span>
      <div>
        <h3>{{ t('thisDeviceTitle') }}</h3>
        <p class="status tiny" :class="`status-${status.tone}`" data-test="sync-status">
          <span class="dot" aria-hidden="true" />{{ t(status.key) }}
        </p>
      </div>
    </div>
    <form class="field" @submit.prevent="save">
      <label class="label" :for="inputId">{{ t('deviceName') }}</label>
      <div class="input-row">
        <input
          :id="inputId"
          v-model="name"
          class="input"
          type="text"
          autocomplete="off"
          :disabled="busy"
          data-test="device-name"
          @input="edited"
        />
        <button type="button" class="btn btn-primary" :disabled="!changed || busy" data-test="save-name" @click="save">
          {{ busy ? t('saving') : t('save') }}
        </button>
      </div>
      <p class="hint">{{ t('deviceNameHint') }}</p>
    </form>
    <OutcomeNote v-if="note" :note="note" data-test="name-note" />
  </section>
</template>

<style scoped>
.field { margin-bottom: 0; }

.field + * { margin-top: var(--s-3); }

.status { display: flex; align-items: center; gap: var(--s-2); color: var(--muted); }

.dot { flex: none; width: 0.5rem; height: 0.5rem; border-radius: var(--r-full); background: var(--faint); }

.status-on .dot { background: var(--teal); box-shadow: 0 0 0 0.2rem var(--teal-soft); }

.status-partial .dot { background: var(--amber); box-shadow: 0 0 0 0.2rem var(--amber-soft); }

.status-off { color: var(--danger); }

.status-off .dot { background: var(--danger); }
</style>
