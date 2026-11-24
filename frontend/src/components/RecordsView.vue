<script setup lang="ts">
// Records: every period, newest first, grouped by the year it started;
// add, edit, delete.  Import and export of the desktop app's data.json
// live in Settings (SettingsData).
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { addDays, formatDay } from '../dates';
import { daysText, errorText, lang, rangeText, t } from '../i18n';
import { useStore } from '../state';
import type { Cycle, NewCycle } from '../types';
import AppIcon from './AppIcon.vue';
import ConfirmDialog from './ConfirmDialog.vue';
import CycleSheet from './CycleSheet.vue';
import LoadState from './LoadState.vue';
import RecordDecisions from './RecordDecisions.vue';

/** Incremented by the parent to open the "new record" form. */
const props = defineProps<{ addRequest: number }>();

const store = useStore();
const data = store.data;

const cycles = computed<Cycle[]>(() => data.records.value?.cycles ?? []);

/** The list shows the latest periods, about a year; more on demand.  The
 *  statistics always use them all. */
const PAGE = 12;
const shown = ref(PAGE);
const visible = computed(() => cycles.value.slice(0, shown.value));
const hidden = computed(() => Math.max(0, cycles.value.length - shown.value));
const stats = computed(() => data.todayInfo.value?.stats ?? null);

const isOngoing = (c: Cycle): boolean => !c.end || !c.length;

/** The whole period with its years, for screen readers: "2026年10月1日 - 2026年10月6日". */
const cycleRange = (c: Cycle): string => rangeText(c.start, isOngoing(c) ? null : c.end);

const yearOf = (day: string): string => day.slice(0, 4);

/** The period under its year's header: "11月15日 – 11月19日"; an end in
 *  another year (December to January) keeps its year. */
function rowRange(c: Cycle): string {
  const from = formatDay(c.start, lang.value, 'short');
  if (isOngoing(c) || !c.end) return t('dayRange', { from, to: t('ongoing') });
  const to = formatDay(c.end, lang.value, yearOf(c.end) === yearOf(c.start) ? 'short' : 'full');
  return t('dayRange', { from, to });
}

/** Days between this start and the previous one (desktop: stats.cycleLengths[i]). */
const cycleLength = (i: number): number | undefined =>
  i < cycles.value.length - 1 ? stats.value?.['cycle-lengths'][i] : undefined;

/** ["经期 6 天", "周期 31 天"], or the ongoing reminder alone. */
function recordMeta(c: Cycle, i: number): string[] {
  if (isOngoing(c) || c.length === null) return [t('recordOngoingMeta')];
  const period = t('periodDays', { days: daysText(c.length) });
  const between = cycleLength(i);
  return between === undefined ? [period] : [period, t('cycleDays', { days: daysText(between) })];
}

interface Row {
  cycle: Cycle;
  /** Position in the whole list, newest first: aligns with stats['cycle-lengths']. */
  index: number;
  ongoing: boolean;
}

interface YearGroup {
  year: string;
  rows: Row[];
}

/** The shown records by the year they started, newest year first. */
const groups = computed<YearGroup[]>(() => {
  const out: YearGroup[] = [];
  visible.value.forEach((cycle, index) => {
    const year = yearOf(cycle.start);
    let group = out[out.length - 1];
    if (!group || group.year !== year) {
      group = { year, rows: [] };
      out.push(group);
    }
    group.rows.push({ cycle, index, ongoing: isOngoing(cycle) });
  });
  return out;
});

// --- Add / edit form ---------------------------------------------------

interface FormState {
  cycle: Cycle | null;
  start: string;
  end: string;
}
const form = ref<FormState | null>(null);

function openAdd(): void {
  const avg = stats.value?.['avg-period-length'];
  form.value = {
    cycle: null,
    start: data.today,
    end: avg ? addDays(data.today, Math.round(avg) - 1) : '',
  };
}

const openEdit = (cycle: Cycle): void => {
  form.value = { cycle, start: cycle.start, end: cycle.end ?? '' };
};

watch(
  () => props.addRequest,
  (n) => {
    if (n > 0) openAdd();
  },
  { immediate: true },
);

function save(value: NewCycle): Promise<unknown> {
  const editing = form.value?.cycle;
  return editing ? store.update(editing.id, value) : store.add(value);
}

// --- The "more" menu of a row (edit, delete) ------------------------------

/** The record whose menu is open, if any: one at a time. */
const menuFor = ref<number | null>(null);

const menuRoot = (id: number): HTMLElement | null => document.querySelector(`[data-menu-root="${id}"]`);

function focusItem(id: number, which: 'first' | 'last' | 1 | -1): void {
  const items = [...(menuRoot(id)?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  if (items.length === 0) return;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next =
    which === 'first' ? 0 : which === 'last' ? items.length - 1 : (Math.max(at, 0) + which + items.length) % items.length;
  items[next].focus();
}

async function toggleMenu(id: number): Promise<void> {
  menuFor.value = menuFor.value === id ? null : id;
  if (menuFor.value === null) return;
  await nextTick();
  focusItem(id, 'first');
}

function closeMenu(returnFocus: boolean): void {
  const id = menuFor.value;
  if (id === null) return;
  menuFor.value = null;
  if (returnFocus) menuRoot(id)?.querySelector<HTMLElement>('[data-test="more"]')?.focus();
}

/** A choice closes the menu, then runs. */
function choose(action: () => void): void {
  closeMenu(false);
  action();
}

function onMenuKey(event: KeyboardEvent, id: number): void {
  const moves: Record<string, 'first' | 'last' | 1 | -1> = { ArrowDown: 1, ArrowUp: -1, Home: 'first', End: 'last' };
  const move = moves[event.key];
  if (move === undefined) return;
  event.preventDefault();
  focusItem(id, move);
}

/** A tap anywhere outside the open menu (and its button) closes it. */
function onPointerDown(event: Event): void {
  const id = menuFor.value;
  if (id === null) return;
  const target = event.target;
  if (target instanceof Node && menuRoot(id)?.contains(target)) return;
  closeMenu(false);
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && menuFor.value !== null) closeMenu(true);
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('keydown', onKeyDown);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown);
  document.removeEventListener('keydown', onKeyDown);
});

// --- Delete --------------------------------------------------------------

const deleting = ref<Cycle | null>(null);
const deleteBusy = ref(false);
const deleteError = ref<unknown>(null);

function askDelete(cycle: Cycle): void {
  deleting.value = cycle;
  deleteError.value = null;
}

async function confirmDelete(): Promise<void> {
  if (!deleting.value) return;
  deleteBusy.value = true;
  try {
    await store.remove(deleting.value.id);
    deleting.value = null;
  } catch (e) {
    deleteError.value = e;
  } finally {
    deleteBusy.value = false;
  }
}

const retry = () => void store.load();
</script>

<template>
  <section class="records" :aria-label="t('tabRecords')">
    <header class="screen-head">
      <h2 class="screen-title">{{ t('recordsTitle') }}</h2>
    </header>

    <LoadState :loading="data.records.loading" :error="data.records.error" :ready="data.records.value !== null" @retry="retry">
      <RecordDecisions />
      <div v-if="cycles.length === 0" class="card empty rise" data-test="records-empty">
        <div class="orb"><AppIcon name="calendar" /></div>
        <p>{{ t('noRecords') }}</p>
      </div>
      <div v-else class="years" data-test="records">
        <section
          v-for="(group, g) in groups"
          :key="group.year"
          class="year rise"
          :class="{ 'menu-open': group.rows.some((r) => r.cycle.id === menuFor) }"
          :style="{ '--i': Math.min(g, 4) }"
          :aria-labelledby="`year-${group.year}`"
          :data-year="group.year"
          data-test="year"
        >
          <h3 :id="`year-${group.year}`" class="year-head" data-test="year-head">{{ group.year }}</h3>
          <ul class="card card-flush hairlines list">
            <li
              v-for="row in group.rows"
              :key="row.cycle.id"
              class="record"
              :class="{ ongoing: row.ongoing }"
              :data-id="row.cycle.id"
              data-test="record"
            >
              <span class="record-dot" aria-hidden="true" />
              <div class="record-text">
                <p class="record-range" data-test="record-range">{{ rowRange(row.cycle) }}</p>
                <p class="record-meta" data-test="record-meta">
                  <template v-for="(part, k) in recordMeta(row.cycle, row.index)" :key="k"><template v-if="k > 0"> · </template><span class="meta-part">{{ part }}</span></template>
                </p>
                <!-- The ongoing period's main action, on its row -->
                <button
                  v-if="row.ongoing"
                  type="button"
                  class="btn btn-soft btn-small add-end"
                  data-test="add-end"
                  @click="openEdit(row.cycle)"
                >
                  <AppIcon name="check" />{{ t('addEndDate') }}
                </button>
              </div>
              <div class="more" :data-menu-root="row.cycle.id">
                <button
                  type="button"
                  class="btn btn-quiet btn-icon more-button"
                  :aria-label="t('moreActions', { range: cycleRange(row.cycle) })"
                  aria-haspopup="menu"
                  :aria-expanded="menuFor === row.cycle.id"
                  :aria-controls="menuFor === row.cycle.id ? `record-menu-${row.cycle.id}` : undefined"
                  data-test="more"
                  @click="toggleMenu(row.cycle.id)"
                >
                  <AppIcon name="more" />
                </button>
                <div
                  v-if="menuFor === row.cycle.id"
                  :id="`record-menu-${row.cycle.id}`"
                  class="menu"
                  role="menu"
                  :aria-label="cycleRange(row.cycle)"
                  data-test="record-menu"
                  @keydown="onMenuKey($event, row.cycle.id)"
                >
                  <button type="button" role="menuitem" class="menu-item" data-test="edit" @click="choose(() => openEdit(row.cycle))">
                    <AppIcon name="edit" />{{ t('edit') }}
                  </button>
                  <button type="button" role="menuitem" class="menu-item danger" data-test="delete" @click="choose(() => askDelete(row.cycle))">
                    <AppIcon name="trash" />{{ t('delete') }}
                  </button>
                </div>
              </div>
            </li>
          </ul>
        </section>
      </div>
      <button v-if="hidden > 0" type="button" class="btn btn-block show-earlier" data-test="show-earlier" @click="shown += PAGE">
        {{ t('showEarlier', { n: hidden }) }}
      </button>
    </LoadState>

    <!-- Always at hand, above the tab bar, under the thumb -->
    <button type="button" class="btn btn-primary fab" data-test="add" @click="openAdd">
      <AppIcon name="plus" />{{ t('addRecord') }}
    </button>

    <CycleSheet
      v-if="form"
      :cycle="form.cycle"
      :start="form.start"
      :end="form.end"
      :cycles="cycles"
      :save="save"
      @close="form = null"
    />

    <ConfirmDialog
      v-if="deleting"
      :message="t('deleteConfirm')"
      :confirm-label="t('delete')"
      :busy="deleteBusy"
      :error="deleteError ? errorText(deleteError) : null"
      @confirm="confirmDelete"
      @cancel="deleting = null"
    />
  </section>
</template>

<style scoped>
/* Room under the list for the floating add button. */
.records { padding-bottom: calc(var(--tap) + var(--s-4)); }

.year + .year { margin-top: var(--s-6); }

/* Over the next years' cards while its menu is open. */
.year.menu-open { position: relative; z-index: 2; }

/* The year: a small light serif header, in the brand's rose. */
.year-head {
  margin: 0 0 var(--s-2) var(--s-2);
  color: var(--accent-deep);
  font-size: var(--fs-m);
  font-weight: var(--fw-regular);
  font-variant-numeric: lining-nums;
  letter-spacing: var(--track-wide);
}

/* Faint lines between rows, from the dates on. */
.list { --rule-from: calc(var(--s-4) + var(--dot) + var(--s-3)); margin: 0; padding: var(--s-1) 0; list-style: none; }

.record {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  min-height: calc(var(--tap) + var(--s-5));
  padding: var(--s-3) var(--s-1) var(--s-3) var(--s-4);
}

.record-dot {
  flex: none;
  width: var(--dot);
  height: var(--dot);
  border-radius: var(--r-full);
  background: var(--menstruation);
  box-shadow: 0 0 0 0.1875rem var(--menstruation-soft);
}

.record.ongoing .record-dot { background: var(--accent); box-shadow: 0 0 0 0.25rem var(--accent-soft); }

.record-text { flex: 1; min-width: 0; }

.record-range { color: var(--ink-strong); font-size: var(--fs-m); font-weight: var(--fw-semi); font-variant-numeric: lining-nums; }

.record-meta { margin-top: var(--s-1); color: var(--muted); font-size: var(--fs-xs-plus); line-height: var(--lh-snug); }

.record:not(.ongoing) .meta-part { white-space: nowrap; }

.record.ongoing { align-items: flex-start; padding-top: var(--s-4); padding-bottom: var(--s-4); }

/* Dot and menu button level with the first line. */
.record.ongoing .record-dot { margin-top: var(--s-2); }

.record.ongoing .more { margin-top: calc(-1 * var(--s-2)); }

.add-end { margin-top: var(--s-2); }

.more { position: relative; flex: none; }

.more-button { color: var(--muted); }

.more-button[aria-expanded='true'] { background: var(--accent-wash); color: var(--accent-deep); }

.menu {
  position: absolute;
  top: calc(100% + var(--s-1));
  right: var(--s-1);
  z-index: 5;
  display: flex;
  flex-direction: column;
  min-width: 10rem;
  padding: var(--s-1);
  border: var(--hairline) solid var(--card-edge);
  border-radius: var(--r-m);
  background: var(--card-solid);
  box-shadow: var(--shadow-2);
  animation: menu-in var(--fast) var(--ease);
}

@keyframes menu-in {
  from { transform: translateY(-0.25rem); opacity: 0; }
}

.menu-item {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  min-height: var(--tap);
  padding: 0 var(--s-3);
  border: 0;
  border-radius: var(--r-s);
  background: transparent;
  color: var(--ink);
  font-size: var(--fs-m);
  text-align: left;
}

.menu-item .icon { color: var(--muted); }

.menu-item:active, .menu-item:focus-visible { background: var(--accent-wash); }

.menu-item.danger, .menu-item.danger .icon { color: var(--danger); }

.show-earlier { margin-top: var(--s-4); color: var(--muted); font-size: var(--fs-s); }

.fab {
  position: fixed;
  right: calc(var(--s-4) + env(safe-area-inset-right));
  bottom: calc(var(--tabbar) + env(safe-area-inset-bottom) + var(--s-4));
  z-index: 15;
  box-shadow: var(--shadow-2);
}

@media (min-width: 48rem) {
  .fab { right: calc((100vw - var(--content-max)) / 2 + var(--s-4)); }
}
</style>
