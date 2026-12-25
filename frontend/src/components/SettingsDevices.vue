<script setup lang="ts">
// The paired devices: when each last synced, why the last attempt
// failed; sync now, unpair (after an in-app confirmation).
import { onBeforeUnmount, reactive, ref } from 'vue';
import * as api from '../api';
import { errorText, t, timeAgo } from '../i18n';
import type { PairedDevice } from '../types';
import AppIcon from './AppIcon.vue';
import ConfirmDialog from './ConfirmDialog.vue';
import OutcomeNote, { type Note } from './OutcomeNote.vue';

defineProps<{ devices: PairedDevice[] }>();
const emit = defineEmits<{
  /** The devices left after an unpairing. */
  update: [devices: PairedDevice[]];
  /** A sync ran: `synced` when it reached the device. */
  synced: [reached: boolean];
}>();

// "3 minutes ago" moves on while the screen stays open.
const now = ref(Date.now());
const clock = setInterval(() => (now.value = Date.now()), 30_000);
onBeforeUnmount(() => clearInterval(clock));

const seenText = (device: PairedDevice): string =>
  device['last-seen'] === null ? t('neverSynced') : t('lastSynced', { when: timeAgo(device['last-seen'], now.value) });

/** The first letter of the name, as the device's badge. */
const initial = (name: string): string => Array.from(name.trim())[0]?.toUpperCase() ?? '·';

const syncing = reactive<Record<string, boolean>>({});
const notes = reactive<Record<string, Note>>({});

async function syncNow(device: PairedDevice): Promise<void> {
  syncing[device.id] = true;
  delete notes[device.id];
  try {
    const result = await api.syncDevice(device.id);
    now.value = Date.now();
    if (result.outcome === 'synced') {
      notes[device.id] = { tone: 'ok', key: result.changed ? 'syncDone' : 'syncNothingNew', params: { name: device.name } };
      emit('synced', true);
    } else {
      notes[device.id] = { tone: 'warn', key: 'syncUnreachable', params: { name: device.name }, detail: result.detail };
      emit('synced', false);
    }
  } catch (error) {
    notes[device.id] = { tone: 'error', error };
  } finally {
    syncing[device.id] = false;
  }
}

const unpairing = ref<PairedDevice | null>(null);
const unpairBusy = ref(false);
const unpairError = ref<unknown>(null);

function askUnpair(device: PairedDevice): void {
  unpairing.value = device;
  unpairError.value = null;
}

async function confirmUnpair(): Promise<void> {
  const device = unpairing.value;
  if (!device) return;
  unpairBusy.value = true;
  try {
    emit('update', await api.unpairDevice(device.id));
    delete notes[device.id];
    unpairing.value = null;
  } catch (error) {
    unpairError.value = error;
  } finally {
    unpairBusy.value = false;
  }
}
</script>

<template>
  <section class="card rise" style="--i: 4" data-test="devices">
    <div class="card-head">
      <span class="chip-icon tint-teal"><AppIcon name="devices" /></span>
      <div>
        <h3>{{ t('devicesTitle') }}</h3>
        <p class="muted tiny">{{ t('devicesText') }}</p>
      </div>
    </div>

    <p v-if="devices.length === 0" class="empty-line muted small" data-test="devices-empty">
      <AppIcon name="link" class="icon-s" />{{ t('noDevices') }}
    </p>
    <ul v-else class="list">
      <li v-for="device in devices" :key="device.id" class="device" :data-id="device.id" data-test="device">
        <div class="device-main">
          <span class="badge" :class="{ fresh: device['last-seen'] !== null && !device.error }" aria-hidden="true">
            {{ initial(device.name) }}
          </span>
          <div class="device-text">
            <p class="device-label" data-test="device-label">{{ device.name }}</p>
            <p class="muted tiny" data-test="device-seen">{{ seenText(device) }}</p>
            <p v-if="device.error" class="device-error tiny" data-test="device-error">{{ device.error }}</p>
          </div>
        </div>
        <div class="device-actions">
          <button
            type="button"
            class="btn btn-small"
            :disabled="syncing[device.id]"
            :aria-label="t('syncWith', { name: device.name })"
            data-test="device-sync"
            @click="syncNow(device)"
          >
            <AppIcon name="refresh" class="icon-s" :class="{ spinning: syncing[device.id] }" />
            {{ syncing[device.id] ? t('syncing') : t('syncNow') }}
          </button>
          <button
            type="button"
            class="btn btn-quiet btn-small"
            :aria-label="t('unpairDevice', { name: device.name })"
            data-test="device-unpair"
            @click="askUnpair(device)"
          >
            {{ t('unpair') }}
          </button>
        </div>
        <OutcomeNote v-if="notes[device.id]" :note="notes[device.id]" class="device-note" data-test="device-note" />
      </li>
    </ul>

    <!-- At the page level: this card's backdrop blur would hold a fixed dialog inside it. -->
    <Teleport to="body">
      <ConfirmDialog
        v-if="unpairing"
        :message="t('unpairConfirm', { name: unpairing.name })"
        :confirm-label="t('unpair')"
        :busy="unpairBusy"
        :error="unpairError ? errorText(unpairError) : null"
        @confirm="confirmUnpair"
        @cancel="unpairing = null"
      />
    </Teleport>
  </section>
</template>

<style scoped>
.empty-line {
  display: flex;
  align-items: center;
  padding: var(--s-4);
  border: 1px dashed var(--line);
  border-radius: var(--r-m);
}

.empty-line > .icon { margin-right: var(--s-2); }

.list { margin: 0; padding: 0; list-style: none; }

.device { padding: var(--s-3) 0; }

.device + .device { border-top: 1px solid var(--line-soft); }

.device:first-child { padding-top: 0; }

.device:last-child { padding-bottom: 0; }

.device-main { display: flex; align-items: flex-start; }

.device-main > * + * { margin-left: var(--s-3); }

/* A round monogram; teal ring once the device synced without error. */
.badge {
  display: grid;
  place-items: center;
  flex: none;
  width: 2rem;
  height: 2rem;
  border-radius: var(--r-full);
  background: var(--accent-wash);
  color: var(--accent-deep);
  font-family: var(--font-display);
  font-size: var(--fs-m);
  font-weight: 600;
  box-shadow: 0 0 0 2px var(--card-edge);
}

.badge.fresh { background: var(--teal-wash); color: var(--teal-ink); box-shadow: 0 0 0 2px var(--teal-soft); }

.device-text { flex: 1; min-width: 0; }

.device-label { overflow: hidden; color: var(--ink-strong); font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }

.device-error { margin-top: var(--s-1); color: var(--amber-ink); overflow-wrap: anywhere; }

.device-actions { display: flex; margin-top: var(--s-2); padding-left: calc(2.5rem + var(--s-3)); }

.device-actions > * + * { margin-left: var(--s-2); }

.device-actions .btn-quiet { color: var(--muted); }

.device-note { margin-top: var(--s-2); }

.spinning { animation: spin 0.9s linear infinite; }
</style>
