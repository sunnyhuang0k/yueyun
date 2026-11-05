<script setup lang="ts">
// Add or edit one period: start date, optional end date (empty while it
// lasts).  The common mistakes are caught here, in the reader's language,
// before anything is sent; the server stays the judge of everything else
// and its refusal is shown after a translated "could not save".
import { computed, ref, watch } from 'vue';
import { formatDay, isValidDay } from '../dates';
import { errorText, lang, t, type MessageKey } from '../i18n';
import type { Cycle, NewCycle } from '../types';
import BottomSheet from './BottomSheet.vue';

const props = defineProps<{
  /** The record being edited, or null for a new one. */
  cycle: Cycle | null;
  /** Prefilled dates of a new record. */
  start: string;
  end: string;
  /** Every current record, to catch a start date already taken. */
  cycles: readonly Cycle[];
  save: (value: NewCycle) => Promise<unknown>;
}>();
const emit = defineEmits<{ close: [] }>();

const start = ref(props.cycle ? props.cycle.start : props.start);
const end = ref(props.cycle ? (props.cycle.end ?? '') : props.end);
const saving = ref(false);

type Problem =
  | { kind: 'invalid'; key: MessageKey; params?: Record<string, string> }
  | { kind: 'server'; error: unknown };
const problem = ref<Problem | null>(null);

const editing = computed(() => props.cycle !== null);

/** What is wrong with the dates before asking the server, or null. */
function check(): Problem | null {
  if (!start.value || !isValidDay(start.value)) return { kind: 'invalid', key: 'startRequired' };
  // `YYYY-MM-DD` texts sort like the days they name.
  if (end.value && end.value < start.value) return { kind: 'invalid', key: 'endBeforeStart' };
  const editedId = props.cycle?.id;
  if (props.cycles.some((c) => c.id !== editedId && c.start === start.value)) {
    return { kind: 'invalid', key: 'duplicateStart', params: { date: start.value } };
  }
  return null;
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
  <BottomSheet :title="editing ? t('formEditTitle') : t('formNewTitle')" @close="emit('close')">
    <form class="cycle-form" data-test="cycle-form" novalidate @submit.prevent="submit">
      <label class="field">
        <span class="label">{{ t('startDate') }}</span>
        <input v-model="start" class="input" type="date" required name="start" data-test="start" />
      </label>
      <div class="field">
        <label class="label" for="cycle-end">{{ t('endDate') }}<span class="optional">{{ t('optional') }}</span></label>
        <div class="input-row">
          <input id="cycle-end" v-model="end" class="input" type="date" name="end" data-test="end" />
          <button v-if="end" type="button" class="btn btn-quiet" data-test="clear-end" @click="end = ''">
            {{ t('clearEnd') }}
          </button>
        </div>
        <p class="hint" data-test="end-hint">{{ end ? t('endFilledHint') : t('endEmptyHint') }}</p>
      </div>
      <p v-if="message" class="alert" role="alert" data-test="form-error">{{ message }}</p>
      <button type="submit" class="btn btn-primary btn-block submit" :disabled="saving" data-test="save">
        {{ saving ? t('saving') : editing ? t('saveEdit') : t('saveNew') }}
      </button>
    </form>
  </BottomSheet>
</template>

<style scoped>
.cycle-form .alert { margin-bottom: var(--s-4); }

.submit { margin-top: var(--s-2); }
</style>
