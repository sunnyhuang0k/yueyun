<script setup lang="ts">
// The dates of one period.  Editing a recorded one: start date, optional
// end date (empty while it lasts).  Adding an older one (补记经期): both
// dates, saved at once.  A period going on is recorded on the calendar
// (经期开始 / 经期结束).  The common mistakes are caught here, in the reader's language,
// before anything is sent; the server stays the judge of everything else
// and its refusal is shown after a translated "could not save".
import { computed, ref, watch } from 'vue';
import { formatDay, isValidDay, todayLocal } from '../dates';
import { errorText, lang, t, type MessageKey } from '../i18n';
import type { Cycle, NewCycle } from '../types';
import BottomSheet from './BottomSheet.vue';

const props = defineProps<{
  /** The record being edited; null: an older period is added. */
  cycle: Cycle | null;
  /** The day chosen on the calendar, when adding. */
  day?: string;
  /** Every current record, to catch a start date already taken. */
  cycles: readonly Cycle[];
  save: (value: NewCycle) => Promise<unknown>;
}>();
const emit = defineEmits<{ close: [] }>();

const adding = props.cycle === null;
const start = ref(props.cycle?.start ?? props.day ?? '');
const end = ref(props.cycle?.end ?? '');
const saving = ref(false);

type Problem =
  | { kind: 'invalid'; key: MessageKey; params?: Record<string, string> }
  | { kind: 'server'; error: unknown };
const problem = ref<Problem | null>(null);

/** What is wrong with the dates before asking the server, or null. */
function check(): Problem | null {
  if (!start.value || !isValidDay(start.value)) return { kind: 'invalid', key: 'startRequired' };
  // `YYYY-MM-DD` texts sort like the days they name.
  if (end.value && end.value < start.value) return { kind: 'invalid', key: 'endBeforeStart' };
  if (props.cycles.some((c) => c.id !== props.cycle?.id && c.start === start.value)) {
    return { kind: 'invalid', key: 'duplicateStart', params: { date: start.value } };
  }
  return adding ? checkAdded() : null;
}

/** An added period is complete, past, and on days no other one covers. */
function checkAdded(): Problem | null {
  const today = todayLocal();
  if (!end.value || !isValidDay(end.value)) return { kind: 'invalid', key: 'endRequired' };
  if (end.value > today) return { kind: 'invalid', key: 'endInFuture' };
  // A record without an end: the latest runs up to today, an older one is its first day.
  const last = (c: Cycle, i: number): string => c.end ?? (i === 0 ? today : c.start);
  const taken = props.cycles.some((c, i) => start.value <= last(c, i) && end.value >= c.start);
  return taken ? { kind: 'invalid', key: 'overlaps' } : null;
}

// A changed date makes the previous message stale.
watch([start, end], () => {
  problem.value = null;
});

const message = computed<string | null>(() => {
  const p = problem.value;
  if (!p) return null;
  if (p.kind === 'server') return t('saveFailed', { message: errorText(p.error) });
  const date = p.params?.date;
  return t(p.key, date ? { date: formatDay(date, lang.value) } : {});
});

async function submit(): Promise<void> {
  if (saving.value) return;
  problem.value = check();
  if (problem.value) return;
  saving.value = true;
  try {
    await props.save({ start: start.value, end: end.value || null });
    emit('close');
  } catch (e) {
    problem.value = { kind: 'server', error: e };
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <BottomSheet :title="t(adding ? 'formAddTitle' : 'formEditTitle')" @close="emit('close')">
    <form class="cycle-form" data-test="cycle-form" novalidate @submit.prevent="submit">
      <label class="field">
        <span class="label">{{ t('startDate') }}</span>
        <input v-model="start" class="input" type="date" required name="start" data-test="start" />
      </label>
      <div class="field">
        <label class="label" for="cycle-end">{{ t('endDate') }}</label>
        <input id="cycle-end" v-model="end" class="input" type="date" name="end" data-test="end" />
        <p v-if="!end && !adding" class="hint" data-test="end-hint">{{ t('endEmptyHint') }}</p>
      </div>
      <p v-if="adding" class="hint gap-hint" data-test="gap-hint">{{ t('backfillHint') }}</p>
      <p v-if="message" class="alert" role="alert" data-test="form-error">{{ message }}</p>
      <button type="submit" class="btn btn-primary btn-block submit" :disabled="saving" data-test="save">
        {{ saving ? t('saving') : t(adding ? 'saveAdd' : 'saveEdit') }}
      </button>
    </form>
  </BottomSheet>
</template>

<style scoped>
.cycle-form .alert { margin-bottom: var(--s-4); }

.gap-hint { margin-bottom: var(--s-4); }

.submit { margin-top: var(--s-2); }
</style>
