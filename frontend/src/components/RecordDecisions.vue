<script setup lang="ts">
// What sync left for the user to decide, above the records: a record
// changed differently on two devices (a conflict: keep the version in
// effect, or use the other), or one period recorded on two devices (a
// duplicate: keep one, the other is deleted).  One tap settles each; the
// card goes once nothing is left.
import { computed, reactive } from 'vue';
import { formatDay, todayLocal } from '../dates';
import { lang, RANGE_DASH, rangeEnds, t, timeAgo, type MessageKey } from '../i18n';
import { useStore } from '../state';
import type { RecordVersion } from '../types';
import AppIcon from './AppIcon.vue';
import OutcomeNote, { type Note } from './OutcomeNote.vue';

const store = useStore();

interface Version {
  label: MessageKey;
  tone: 'pill-rose' | 'pill-teal';
  version: RecordVersion;
}

interface Action {
  label: MessageKey;
  test: string;
  run: () => Promise<unknown>;
}

interface Decision {
  key: string;
  test: 'conflict' | 'duplicate';
  title: MessageKey;
  versions: [Version, Version];
  actions: [Action, Action];
}

const decisions = computed<Decision[]>(() => {
  const records = store.data.records.value;
  if (!records) return [];
  const conflicts = records.conflicts.map(
    (c): Decision => ({
      key: `conflict-${c.id}`,
      test: 'conflict',
      title: 'conflictTitle',
      versions: [
        { label: 'versionCurrent', tone: 'pill-rose', version: c.current },
        { label: 'versionOther', tone: 'pill-teal', version: c.other },
      ],
      actions: [
        { label: 'keepCurrent', test: 'keep-current', run: () => store.keepCurrent(c.id) },
        { label: 'takeOther', test: 'take-other', run: () => store.takeOther(c.id, c.other) },
      ],
    }),
  );
  const duplicates = records.duplicates.map(
    (d): Decision => ({
      key: `duplicate-${d.shown.id}-${d.hidden.id}`,
      test: 'duplicate',
      title: 'duplicateTitle',
      versions: [
        { label: 'versionShown', tone: 'pill-rose', version: d.shown },
        { label: 'versionHidden', tone: 'pill-teal', version: d.hidden },
      ],
      actions: [
        { label: 'keepShown', test: 'keep-shown', run: () => store.remove(d.hidden.id) },
        { label: 'keepHidden', test: 'keep-hidden', run: () => store.remove(d.shown.id) },
      ],
    }),
  );
  return [...conflicts, ...duplicates];
});

const WEEK_MS = 7 * 86_400_000;

/** "3 小时前" within a week, the day ("10月5日") before that. */
function whenText(at: number): string {
  const now = Date.now();
  if (now - at < WEEK_MS) return timeAgo(at, now);
  const day = todayLocal(new Date(at));
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return formatDay(day, lang.value, sameYear ? 'short' : 'full');
}

/** "Laptop，3 小时前": which device made the version, and when. */
function madeBy(version: RecordVersion): string {
  const device = version.by ?? t('anotherDevice');
  return version.at === null ? device : t('versionMadeBy', { device, when: whenText(version.at) });
}

const busy = reactive<Record<string, boolean>>({});
const notes = reactive<Record<string, Note>>({});

async function settle(decision: Decision, action: Action): Promise<void> {
  busy[decision.key] = true;
  delete notes[decision.key];
  try {
    await action.run();
  } catch (error) {
    notes[decision.key] = { tone: 'error', error };
  } finally {
    delete busy[decision.key];
  }
}
</script>

<template>
  <section v-if="decisions.length > 0" class="card decisions rise" aria-labelledby="decisions-title" data-test="decisions">
    <div class="card-head">
      <span class="chip-icon tint-amber"><AppIcon name="alert" /></span>
      <div>
        <h3 id="decisions-title">{{ t('decisionsTitle') }}</h3>
        <p class="muted tiny">{{ t('decisionsText') }}</p>
      </div>
    </div>

    <ul class="list">
      <li v-for="decision in decisions" :key="decision.key" class="decision" :data-test="decision.test">
        <p class="decision-title">{{ t(decision.title) }}</p>
        <ul class="versions">
          <li
            v-for="v in decision.versions"
            :key="v.label"
            class="version"
            :class="{ deleted: v.version.deleted }"
            data-test="version"
          >
            <span class="pill" :class="v.tone">{{ t(v.label) }}</span>
            <div class="version-text">
              <p class="version-range">
                <span class="range" data-test="version-range"><template v-for="(end, index) in rangeEnds(v.version.start, v.version.end)" :key="index">{{ index > 0 ? RANGE_DASH : '' }}<span class="range-end">{{ end }}</span></template></span>
                <span v-if="v.version.deleted" class="version-deleted" data-test="version-deleted">{{ t('versionDeleted') }}</span>
              </p>
              <p class="muted tiny" data-test="version-by">{{ madeBy(v.version) }}</p>
            </div>
          </li>
        </ul>
        <div class="decision-actions">
          <button
            v-for="action in decision.actions"
            :key="action.test"
            type="button"
            class="btn"
            :disabled="busy[decision.key]"
            :data-test="action.test"
            @click="settle(decision, action)"
          >
            {{ t(action.label) }}
          </button>
        </div>
        <OutcomeNote v-if="notes[decision.key]" :note="notes[decision.key]" class="decision-note" data-test="decision-error" />
      </li>
    </ul>
  </section>
</template>

<style scoped>
/* Amber: something waits for the user, nothing is wrong. */
.decisions {
  margin-bottom: var(--s-4);
  border-color: var(--amber-soft);
  background: var(--amber-wash);
}

.list, .versions { margin: 0; padding: 0; list-style: none; }

.decision { padding: var(--s-4) 0; border-top: 1px solid var(--amber-soft); }

.decision:last-child { padding-bottom: 0; }

.decision-title { margin-bottom: var(--s-3); color: var(--ink-strong); font-weight: 600; }

.versions { display: flex; flex-direction: column; }

.versions > * + * { margin-top: var(--s-2); }

.version {
  display: flex;
  align-items: flex-start;
  padding: var(--s-3) var(--s-4);
  border: 1px solid var(--line-soft);
  border-radius: var(--r-m);
  background: var(--card-solid);
}

.version > * + * { margin-left: var(--s-3); }

.version .pill { flex: none; }

.version-text { flex: 1; min-width: 0; }

.version-range { display: flex; flex-wrap: wrap; align-items: baseline; color: var(--ink-strong); font-weight: 600; }

.version-range > :not(:last-child) { margin-right: var(--s-2); }

/* A narrow line breaks between the two days, never inside one ("2026" / "年12月14日"). */
.range-end { white-space: nowrap; }

.version.deleted .range { color: var(--faint); font-weight: 400; text-decoration: line-through; }

.version-deleted { color: var(--muted); font-size: var(--fs-xs); font-weight: 600; }

/* Space right and below each button, taken back at the edges. */
.decision-actions { display: flex; flex-wrap: wrap; margin: var(--s-3) calc(-1 * var(--s-2)) calc(-1 * var(--s-2)) 0; }

.decision-actions .btn { flex: 1 1 auto; margin: 0 var(--s-2) var(--s-2) 0; }

.decision-note { margin-top: var(--s-3); }
</style>
