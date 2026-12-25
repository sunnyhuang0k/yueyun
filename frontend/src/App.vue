<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { t, type MessageKey } from './i18n';
import { calendarMode } from './prefs';
import { createStore, STORE } from './state';
import AppIcon, { type IconName } from './components/AppIcon.vue';
import CalendarView from './components/CalendarView.vue';
import SettingsView from './components/SettingsView.vue';
import TodayView from './components/TodayView.vue';

type Tab = 'today' | 'calendar';

const TABS: readonly { id: Tab; label: MessageKey; icon: IconName }[] = [
  { id: 'today', label: 'tabToday', icon: 'sun' },
  { id: 'calendar', label: 'tabCalendar', icon: 'calendar' },
];

const TAB_KEY = 'yueyun.tab';

/** The screens of before the calendar, now in it. */
const FORMER_TABS: Record<string, Tab> = { records: 'calendar', forecast: 'calendar' };

function initialTab(): Tab {
  const saved = localStorage.getItem(TAB_KEY);
  if (saved !== null && saved in FORMER_TABS) return FORMER_TABS[saved];
  return TABS.find((tab) => tab.id === saved)?.id ?? 'today';
}

const store = createStore();
provide(STORE, store);

const tab = ref<Tab>(initialTab());
// A former screen's name becomes the name of the one it moved to.
if (localStorage.getItem(TAB_KEY) !== null && localStorage.getItem(TAB_KEY) !== tab.value) localStorage.setItem(TAB_KEY, tab.value);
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

/** From Today's empty state: the month of today, where a period is recorded (经期开始). */
function recordFromToday(): void {
  calendarMode.value = 'month';
  openTab('calendar');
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
      <TodayView v-else-if="tab === 'today'" @add="recordFromToday" />
      <CalendarView v-else />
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
.app { position: relative; min-height: 100vh; min-height: 100dvh; }

/* Only the menu button, floating at the top right over the first line of
   the screen's header (.screen-head keeps that corner free): no bar, no
   title, the room goes to the content. */
.top {
  position: absolute;
  top: 0;
  right: 0;
  bottom: auto;
  left: 0;
  z-index: 10;
  padding: calc(var(--s-2) + env(safe-area-inset-top)) var(--s-4) 0;
  pointer-events: none;
}

.top-inner { display: flex; justify-content: flex-end; }

.menu {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--tap);
  height: var(--tap);
  border: var(--hairline) solid transparent;
  border-radius: var(--r-full);
  background: transparent;
  color: var(--ink);
  pointer-events: auto;
  transition: background var(--fast) var(--ease), color var(--fast) var(--ease), transform var(--fast) var(--ease);
}

.menu:active { transform: scale(0.94); }

.menu[aria-pressed='true'] { border-color: var(--accent-soft); background: var(--accent-wash); color: var(--accent-deep); }

.main {
  padding: calc(var(--s-2) + env(safe-area-inset-top)) var(--s-4) calc(var(--tabbar) + env(safe-area-inset-bottom) + var(--s-6));
}

.tabs {
  position: fixed;
  top: auto;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 20;
  display: flex;
  padding: 0 var(--s-2) env(safe-area-inset-bottom);
  border-top: var(--hairline) solid var(--line-soft);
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
  min-height: var(--tabbar);
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--fs-xs);
}

.tab > * + * { margin-top: 0.125rem; }

.tab-icon {
  display: grid;
  place-items: center;
  width: 3.5rem;
  height: 1.875rem;
  border-radius: var(--r-full);
  transition: background var(--fast) var(--ease), color var(--fast) var(--ease);
}

.tab[aria-current='page'] { color: var(--accent-deep); font-weight: var(--fw-semi); }

.tab[aria-current='page'] .tab-icon { background: var(--accent-soft); }

@media (min-width: 48rem) {
  .top-inner, .main { max-width: var(--content-max); margin: 0 auto; }

  .top { padding-top: calc(var(--s-7) + env(safe-area-inset-top)); }

  .main { padding-top: calc(var(--s-7) + env(safe-area-inset-top)); }

  .tabs { justify-content: center; }

  .tab { flex: 0 1 10rem; }
}
</style>
