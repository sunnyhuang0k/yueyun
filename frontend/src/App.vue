<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { t, type MessageKey } from './i18n';
import { createStore, STORE } from './state';
import AppIcon, { type IconName } from './components/AppIcon.vue';
import ForecastView from './components/ForecastView.vue';
import RecordsView from './components/RecordsView.vue';
import SettingsView from './components/SettingsView.vue';
import TodayView from './components/TodayView.vue';

type Tab = 'today' | 'records' | 'forecast';

const TABS: readonly { id: Tab; label: MessageKey; icon: IconName }[] = [
  { id: 'today', label: 'tabToday', icon: 'sun' },
  { id: 'records', label: 'tabRecords', icon: 'calendar' },
  { id: 'forecast', label: 'tabForecast', icon: 'trend' },
];

const TAB_KEY = 'yueyun.tab';

function initialTab(): Tab {
  const saved = localStorage.getItem(TAB_KEY);
  return TABS.some((tab) => tab.id === saved) ? (saved as Tab) : 'today';
}

const store = createStore();
provide(STORE, store);

const tab = ref<Tab>(initialTab());
watch(tab, (value) => {
  localStorage.setItem(TAB_KEY, value);
  document.documentElement.scrollTop = 0;
});

/** Settings show in place of the current tab, which comes back when they close. */
const settingsOpen = ref(false);

function toggleSettings(): void {
  settingsOpen.value = !settingsOpen.value;
  document.documentElement.scrollTop = 0;
}

function openTab(id: Tab): void {
  if (settingsOpen.value) document.documentElement.scrollTop = 0;
  settingsOpen.value = false;
  tab.value = id;
}

/** Bumped to open the "new record" form on the Records screen. */
const addRequest = ref(0);
function addFromToday(): void {
  openTab('records');
  addRequest.value += 1;
}

const onVisible = (): void => {
  if (document.visibilityState !== 'visible') return;
  void store.refreshDay();
  void store.checkRevision();
};

onMounted(() => {
  document.addEventListener('visibilitychange', onVisible);
  void store.start();
});
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisible);
  store.stopFollowing();
});
</script>

<template>
  <div class="app">
    <header class="top">
      <div class="top-inner">
        <div class="brand">
          <h1 class="title">{{ t('appName') }}</h1>
          <p class="tagline">{{ t('appTagline') }}</p>
        </div>
        <button
          type="button"
          class="menu"
          :aria-label="t('settings')"
          :aria-pressed="settingsOpen"
          :title="t('settings')"
          data-test="menu"
          @click="toggleSettings"
        >
          <AppIcon :name="settingsOpen ? 'close' : 'menu'" />
        </button>
      </div>
    </header>

    <main class="main">
      <SettingsView v-if="settingsOpen" />
      <TodayView v-else-if="tab === 'today'" @add="addFromToday" />
      <RecordsView v-else-if="tab === 'records'" :add-request="addRequest" />
      <ForecastView v-else />
    </main>

    <nav class="tabs" :aria-label="t('screens')">
      <button
        v-for="item in TABS"
        :key="item.id"
        type="button"
        class="tab"
        :aria-current="!settingsOpen && tab === item.id ? 'page' : undefined"
        :data-tab="item.id"
        @click="openTab(item.id)"
      >
        <span class="tab-icon"><AppIcon :name="item.icon" /></span>
        <span class="tab-label">{{ t(item.label) }}</span>
      </button>
    </nav>
  </div>
</template>

<style scoped>
.app { min-height: 100dvh; }

.top {
  position: sticky;
  top: 0;
  z-index: 10;
  padding: calc(var(--s-3) + env(safe-area-inset-top)) var(--s-5) var(--s-3);
  border-bottom: 1px solid var(--line-soft);
  background: var(--bar-glass);
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
}

.top-inner { display: flex; align-items: center; justify-content: space-between; gap: var(--s-3); }

.title {
  font-size: var(--fs-2xl);
  letter-spacing: 0.08em;
  background: linear-gradient(135deg, var(--title-from), var(--title-to));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.tagline { color: var(--muted); font-size: var(--fs-xs); letter-spacing: 0.04em; }

.menu {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--tap);
  height: var(--tap);
  border: 1px solid var(--line-soft);
  border-radius: var(--r-full);
  background: var(--card);
  color: var(--accent-deep);
  transition: background var(--fast) var(--ease), color var(--fast) var(--ease), transform var(--fast) var(--ease);
}

.menu:active { transform: scale(0.94); }

.menu[aria-pressed='true'] { border-color: var(--accent-soft); background: var(--accent-soft); color: var(--ink-strong); }

.main {
  padding: var(--s-5) var(--s-4) calc(var(--tabbar) + env(safe-area-inset-bottom) + var(--s-6));
}

.tabs {
  position: fixed;
  inset: auto 0 0 0;
  z-index: 20;
  display: flex;
  padding: 0 var(--s-2) env(safe-area-inset-bottom);
  border-top: 1px solid var(--line-soft);
  background: var(--bar-glass);
  backdrop-filter: var(--blur);
  -webkit-backdrop-filter: var(--blur);
}

.tab {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.125rem;
  min-height: var(--tabbar);
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--fs-xs);
}

.tab-icon {
  display: grid;
  place-items: center;
  width: 3.5rem;
  height: 1.875rem;
  border-radius: var(--r-full);
  transition: background var(--fast) var(--ease), color var(--fast) var(--ease);
}

.tab[aria-current='page'] { color: var(--accent-deep); font-weight: 600; }

.tab[aria-current='page'] .tab-icon { background: var(--accent-soft); }

@media (min-width: 48rem) {
  .top-inner, .main { max-width: var(--content-max); margin: 0 auto; }

  .main { padding-top: var(--s-7); }

  .tabs { justify-content: center; }

  .tab { flex: 0 1 10rem; }
}
</style>
