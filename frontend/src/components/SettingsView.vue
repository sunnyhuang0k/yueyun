<script setup lang="ts">
// Settings, opened by the header's menu button: this device, the paired
// devices, pairing a new one, import and export of the desktop app's
// data.json, the language, what Today shows, the relay servers (folded),
// about the app.
import { onBeforeUnmount, onMounted, reactive } from 'vue';
import * as api from '../api';
import { LANG_NAMES, LANGS, lang, setLang, t } from '../i18n';
import { showKnowledge } from '../prefs';
import { fill, loaded, useStore, type Loaded } from '../state';
import type { PairedDevice, Settings } from '../types';
import AppIcon from './AppIcon.vue';
import LoadState from './LoadState.vue';
import SettingsAbout from './SettingsAbout.vue';
import SettingsData from './SettingsData.vue';
import SettingsDevices from './SettingsDevices.vue';
import SettingsPairing from './SettingsPairing.vue';
import SettingsProfile from './SettingsProfile.vue';
import SettingsRelays from './SettingsRelays.vue';
import SettingsThisDevice from './SettingsThisDevice.vue';

const store = useStore();

const settings = reactive<Loaded<Settings>>(loaded());
const devices = reactive<Loaded<PairedDevice[]>>(loaded());

const loadSettings = () => fill(settings, api.fetchSettings);
const loadDevices = () => fill(devices, api.fetchDevices);
const loadAll = () => Promise.all([loadSettings(), loadDevices()]);

function saved(value: Settings): void {
  settings.value = value;
}

function devicesLeft(list: PairedDevice[]): void {
  devices.value = list;
}

/** After a sync attempt: new "last synced", and records if it reached the device. */
function synced(reached: boolean): void {
  void loadDevices();
  if (reached) void store.load();
}

/** A new device: in the list, and its records may come in by sync. */
function paired(): void {
  void loadDevices();
  void store.load();
}

/**
 * While Settings is open, follow what sync does in the background (a
 * device just paired syncs, a relay connects): fetch the lists again
 * every few seconds.  A failed refresh keeps what is shown; the next one
 * tries again (the first load reports its errors).
 */
const REFRESH_MS = 3000;

async function refresh(): Promise<void> {
  if (document.visibilityState !== 'visible') return;
  try {
    const [nextSettings, nextDevices] = await Promise.all([api.fetchSettings(), api.fetchDevices()]);
    settings.value = nextSettings;
    devices.value = nextDevices;
  } catch {
    // Shown data stays; see above.
  }
}

let refreshTimer: ReturnType<typeof setInterval> | undefined;

onMounted(() => {
  void loadAll();
  refreshTimer = setInterval(() => void refresh(), REFRESH_MS);
});
onBeforeUnmount(() => clearInterval(refreshTimer));
</script>

<template>
  <section class="settings compact" :aria-label="t('settings')" data-test="settings">
    <header class="screen-head">
      <h2 class="screen-title">{{ t('settings') }}</h2>
      <p class="screen-sub">{{ t('settingsSubtitle') }}</p>
    </header>

    <!-- What is looked for first at the top; what is set once below. -->
    <section class="card lang-card rise" style="--i: 0" data-test="language">
      <div class="card-head">
        <span class="chip-icon tint-emerald"><AppIcon name="language" /></span>
        <h3>{{ t('language') }}</h3>
        <div class="langs" role="group" :aria-label="t('language')">
          <button
            v-for="l in LANGS"
            :key="l"
            type="button"
            :aria-pressed="lang === l"
            :data-lang="l"
            @click="setLang(l)"
          >
            {{ LANG_NAMES[l] }}
          </button>
        </div>
      </div>
    </section>

    <section class="card switch-card after-stack rise" style="--i: 1" data-test="knowledge-setting">
      <label class="card-head switch-row">
        <span class="chip-icon tint-purple"><AppIcon name="activity" /></span>
        <span class="switch-text">
          <span class="switch-title">{{ t('knowledgeTitle') }}</span>
          <span class="muted tiny">{{ t('knowledgeText') }}</span>
        </span>
        <input v-model="showKnowledge" class="switch" type="checkbox" role="switch" data-test="knowledge-switch" />
      </label>
    </section>

    <SettingsProfile class="after-stack" />

    <SettingsData
      class="after-stack"
      :last-backup="settings.value?.['last-backup']"
      @settings="saved"
    />

    <LoadState
      class="after-stack"
      :loading="settings.loading || devices.loading"
      :error="settings.error ?? devices.error"
      :ready="settings.value !== null && devices.value !== null"
      @retry="loadAll"
    >
      <div v-if="settings.value && devices.value" class="stack">
        <SettingsDevices :devices="devices.value" @update="devicesLeft" @synced="synced" />
        <SettingsPairing @paired="paired" />
        <SettingsThisDevice :settings="settings.value" @saved="saved" />
      </div>
    </LoadState>

    <!-- Folded, near the end: hardly anyone needs other relay servers. -->
    <SettingsRelays v-if="settings.value" class="after-stack" style="--i: 7" :settings="settings.value" @saved="saved" />

    <SettingsAbout class="after-stack" style="--i: 8" :version="settings.value?.version ?? null" />
  </section>
</template>

<style scoped>
.after-stack { margin-top: var(--s-4); }

.lang-card .card-head { margin-bottom: 0; }

.lang-card h3 { margin-right: var(--s-3); }

.switch-card .card-head { margin-bottom: 0; }

.switch-row { cursor: pointer; }

.switch-text { display: flex; flex: 1; flex-direction: column; min-width: 0; }

.switch-text > * + * { margin-top: 0.125rem; }

.switch-title { color: var(--ink-strong); font-family: var(--font-display); font-size: var(--fs-m); font-weight: var(--fw-display); }

/* A switch drawn on the checkbox; the whole row is the finger target. */
.switch {
  flex: none;
  position: relative;
  width: 2.75rem;
  height: 1.625rem;
  margin: 0 0 0 var(--s-3);
  border-radius: var(--r-full);
  background: var(--faint);
  appearance: none;
  cursor: pointer;
  transition: background var(--fast) var(--ease);
}

.switch::before {
  content: '';
  position: absolute;
  top: 0.1875rem;
  left: 0.1875rem;
  width: 1.25rem;
  height: 1.25rem;
  border-radius: var(--r-full);
  background: var(--card-solid);
  box-shadow: var(--shadow-1);
  transition: transform var(--fast) var(--ease);
}

.switch:checked { background: var(--accent); }

.switch:checked::before { transform: translateX(1.125rem); }

.switch:focus-visible { outline: 2px solid var(--accent-deep); outline-offset: 2px; }

.langs { display: flex; flex: none; margin-left: auto; padding: 0.1875rem; border-radius: var(--r-full); background: var(--accent-soft); }

/* Looks --tap-compact high (see .compact); the finger target stays --tap. */
.langs button {
  position: relative;
  min-width: var(--tap-compact);
  min-height: calc(var(--tap-compact) - 0.375rem);
  padding: 0 var(--s-3);
  border: 0;
  border-radius: var(--r-full);
  background: transparent;
  color: var(--accent-deep);
  font-size: var(--fs-s);
  font-weight: 600;
  transition: background var(--fast) var(--ease), color var(--fast) var(--ease);
}

.langs button::after {
  content: '';
  position: absolute;
  top: calc((var(--tap-compact) - 0.375rem - var(--tap)) / 2);
  right: 0;
  bottom: calc((var(--tap-compact) - 0.375rem - var(--tap)) / 2);
  left: 0;
}

.langs button[aria-pressed='true'] { background: var(--card-solid); color: var(--ink-strong); box-shadow: var(--shadow-1); }
</style>
