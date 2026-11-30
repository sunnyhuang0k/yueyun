<script setup lang="ts">
// This device: the name the paired devices show, and whether sync runs.
// The name has a default (the phone's model): it is shown, and only
// "Edit" opens the field to change it.
import { computed, nextTick, ref, useId, watch } from 'vue';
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

const editing = ref(false);
const input = ref<HTMLInputElement | null>(null);
const busy = ref(false);
const note = ref<Note | null>(null);
/** A device always has a name: Save waits for one. */
const named = computed(() => name.value.trim() !== '');

/** Typing again: the last outcome no longer applies. */
function edited(): void {
  note.value = null;
}

async function startEditing(): Promise<void> {
  name.value = props.settings.device.name;
  note.value = null;
  editing.value = true;
  await nextTick();
  input.value?.focus();
}

function cancel(): void {
  name.value = props.settings.device.name;
  note.value = null;
  editing.value = false;
}

/** Save closes the field; an unchanged name is not sent, and says nothing. */
async function save(): Promise<void> {
  if (!named.value || busy.value) return;
  if (name.value.trim() === props.settings.device.name) {
    cancel();
    return;
  }
  busy.value = true;
  note.value = null;
  try {
    emit('saved', await api.saveSettings({ name: name.value.trim(), relays: props.settings.relays }));
    editing.value = false;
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
    <div v-if="!editing" class="name-row">
      <div class="name-text">
        <span class="label">{{ t('deviceName') }}</span>
        <span class="name" data-test="device-name-shown">{{ settings.device.name }}</span>
      </div>
      <button type="button" class="btn btn-small" data-test="edit-name" @click="startEditing">{{ t('edit') }}</button>
    </div>
    <form v-else class="field" @submit.prevent="save">
      <label class="label" :for="inputId">{{ t('deviceName') }}</label>
      <input
        :id="inputId"
        ref="input"
        v-model="name"
        class="input"
        type="text"
        autocomplete="off"
        :disabled="busy"
        data-test="device-name"
        @input="edited"
      />
      <p class="hint">{{ t('deviceNameHint') }}</p>
      <!-- Side by side and alike, as in the confirm dialog: Cancel, then Save. -->
      <div class="actions">
        <button type="button" class="btn" :disabled="busy" data-test="cancel-name" @click="cancel">{{ t('cancel') }}</button>
        <button type="submit" class="btn btn-primary" :disabled="!named || busy" data-test="save-name">
          {{ busy ? t('saving') : t('save') }}
        </button>
      </div>
    </form>
    <OutcomeNote v-if="note" :note="note" data-test="name-note" />
  </section>
</template>

<style scoped>
.field { margin-bottom: 0; }

.field + *, .name-row + * { margin-top: var(--s-3); }

.name-row { display: flex; align-items: center; gap: var(--s-3); }

.name-text { display: flex; flex: 1; flex-direction: column; gap: 0.125rem; min-width: 0; }

/* Like the field's label when editing (.compact .field > .label). */
.name-text .label { margin: 0; color: var(--muted); font-size: var(--fs-xs-plus); font-weight: var(--fw-semi); }

.name { overflow: hidden; color: var(--ink-strong); font-size: var(--fs-m); text-overflow: ellipsis; white-space: nowrap; }

.actions { display: flex; gap: var(--s-2); margin-top: var(--s-3); }

.actions .btn { flex: 1; }

.status { display: flex; align-items: center; gap: var(--s-2); color: var(--muted); }

.dot { flex: none; width: 0.5rem; height: 0.5rem; border-radius: var(--r-full); background: var(--faint); }

.status-on .dot { background: var(--teal); box-shadow: 0 0 0 0.2rem var(--teal-soft); }

.status-partial .dot { background: var(--amber); box-shadow: 0 0 0 0.2rem var(--amber-soft); }

.status-off { color: var(--danger); }

.status-off .dot { background: var(--danger); }
</style>
