<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { LANG_NAMES, LANGS, lang, setLang, t, type MessageKey } from './i18n';
import { createStore, STORE } from './state';
import AppIcon, { type IconName } from './components/AppIcon.vue';
import ForecastView from './components/ForecastView.vue';
import RecordsView from './components/RecordsView.vue';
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

/** Bumped to open the "new record" form on the Records screen. */
const addRequest = ref(0);
function addFromToday(): void {
  tab.value = 'records';
  addRequest.value += 1;
}

const onVisible = (): void => {
  if (document.visibilityState === 'visible') void store.refreshDay();
};

onMounted(() => {
  document.addEventListener('visibilitychange', onVisible);
  void store.load();
});
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible));
</script>

<template>
  <div class="app">
    <header class="top">
      <div class="top-inner">
        <div class="brand">
          <h1 class="title">{{ t('appName') }}</h1>
          <p class="tagline">{{ t('appTagline') }}</p>
        </div>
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
    </header>

    <main class="main">
      <TodayView v-if="tab === 'today'" @add="addFromToday" />
      <RecordsView v-else-if="tab === 'records'" :add-request="addRequest" />
      <ForecastView v-else />
    </main>

    <nav class="tabs" :aria-label="t('screens')">
      <button
        v-for="item in TABS"
        :key="item.id"
        type="button"
        class="tab"
        :aria-current="tab === item.id ? 'page' : undefined"
        :data-tab="item.id"
        @click="tab = item.id"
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

.langs { display: flex; flex: none; padding: var(--s-1); border-radius: var(--r-full); background: var(--accent-soft); }

.langs button {
  min-width: var(--tap);
  min-height: var(--tap);
  padding: 0 var(--s-3);
  border: 0;
  border-radius: var(--r-full);
  background: transparent;
  color: var(--accent-deep);
  font-size: var(--fs-s);
  font-weight: 600;
  transition: background var(--fast) var(--ease), color var(--fast) var(--ease);
}

.langs button[aria-pressed='true'] { background: var(--card-solid); color: var(--ink-strong); box-shadow: var(--shadow-1); }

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
