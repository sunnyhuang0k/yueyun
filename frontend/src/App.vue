<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { t, type MessageKey } from './i18n';
import { useSwipe, type SwipeDirection } from './swipe';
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

/** Which way the screens slide when the tab changes: like the tab bar's order. */
const slide = ref<'slide-next' | 'slide-prev'>('slide-next');

function openTab(id: Tab): void {
  if (settingsOpen.value) document.documentElement.scrollTop = 0;
  const from = TABS.findIndex((item) => item.id === tab.value);
  const to = TABS.findIndex((item) => item.id === id);
  slide.value = to < from ? 'slide-prev' : 'slide-next';
  settingsOpen.value = false;
  tab.value = id;
}

/** A sideways swipe on a screen goes to the next (left) or previous (right)
 *  one, like the tab bar; nothing happens past the ends or in Settings. */
const mainEl = ref<HTMLElement | null>(null);
useSwipe(mainEl, (direction: SwipeDirection) => {
  if (settingsOpen.value) return;
  const at = TABS.findIndex((item) => item.id === tab.value);
  const next = TABS[at + (direction === 'left' ? 1 : -1)];
  if (next) openTab(next.id);
});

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

    <main ref="mainEl" class="main">
      <Transition :name="slide" mode="out-in">
        <SettingsView v-if="settingsOpen" />
        <TodayView v-else-if="tab === 'today'" @add="addFromToday" />
        <RecordsView v-else-if="tab === 'records'" :add-request="addRequest" />
        <ForecastView v-else />
      </Transition>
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
.app { position: relative; min-height: 100dvh; }

/* Only the menu button, floating at the top right over the first line of
   the screen's header (.screen-head keeps that corner free): no bar, no
   title, the room goes to the content. */
.top {
  position: absolute;
  inset: 0 0 auto 0;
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

/* Screens slide in the direction of the move, briefly. */
.slide-next-enter-active, .slide-prev-enter-active { transition: opacity var(--fast) var(--ease), transform var(--fast) var(--ease); }

.slide-next-leave-active, .slide-prev-leave-active { transition: opacity 90ms ease-in; }

.slide-next-enter-from { opacity: 0; transform: translateX(1.5rem); }

.slide-prev-enter-from { opacity: 0; transform: translateX(-1.5rem); }

.slide-next-leave-to, .slide-prev-leave-to { opacity: 0; }

@media (prefers-reduced-motion: reduce) {
  .slide-next-enter-active, .slide-prev-enter-active, .slide-next-leave-active, .slide-prev-leave-active { transition: none; }
}

.tabs {
  position: fixed;
  inset: auto 0 0 0;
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
