<script setup lang="ts">
// Network: the n0 public relays, or the user's own relay servers.
import { computed, ref, useId, watch } from 'vue';
import * as api from '../api';
import { t } from '../i18n';
import type { Settings } from '../types';
import AppIcon from './AppIcon.vue';
import OutcomeNote, { type Note } from './OutcomeNote.vue';

const props = defineProps<{ settings: Settings }>();
const emit = defineEmits<{ saved: [settings: Settings] }>();

type Choice = 'default' | 'custom';

const listId = useId();
const choice = ref<Choice>('default');
const text = ref('');

function reset(relays: string[]): void {
  choice.value = relays.length > 0 ? 'custom' : 'default';
  text.value = relays.join('\n');
}
reset(props.settings.relays);
// Only a real change resets the form (saving the name answers the same relays).
watch(
  () => props.settings.relays.join('\n'),
  () => reset(props.settings.relays),
);

const relays = computed<string[]>(() =>
  choice.value === 'default'
    ? []
    : text.value
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== ''),
);

const busy = ref(false);
const note = ref<Note | null>(null);

/** Changing the choice or the list: the last outcome no longer applies. */
function edited(): void {
  note.value = null;
}

async function save(): Promise<void> {
  if (busy.value) return;
  if (choice.value === 'custom' && relays.value.length === 0) {
    note.value = { tone: 'warn', key: 'relaysRequired' };
    return;
  }
  busy.value = true;
  note.value = null;
  try {
    emit('saved', await api.saveSettings({ name: props.settings.device.name, relays: relays.value }));
    note.value = { tone: 'ok', key: 'saved' };
  } catch (error) {
    note.value = { tone: 'error', error };
  } finally {
    busy.value = false;
  }
}

const OPTIONS: readonly { id: Choice; label: 'relaysDefault' | 'relaysCustom'; test: string }[] = [
  { id: 'default', label: 'relaysDefault', test: 'relays-default' },
  { id: 'custom', label: 'relaysCustom', test: 'relays-custom' },
];
</script>

<template>
  <section class="card rise" style="--i: 3" data-test="relays">
    <div class="card-head">
      <span class="chip-icon tint-amber"><AppIcon name="globe" /></span>
      <div>
        <h3>{{ t('relaysTitle') }}</h3>
        <p class="muted tiny">{{ t('relaysHint') }}</p>
      </div>
    </div>

    <div class="choices" role="radiogroup" :aria-label="t('relaysTitle')">
      <label v-for="option in OPTIONS" :key="option.id" class="choice" :class="{ chosen: choice === option.id }">
        <input v-model="choice" type="radio" name="relays" :value="option.id" :disabled="busy" :data-test="option.test" @change="edited" />
        <span class="mark" aria-hidden="true" />
        <span>{{ t(option.label) }}</span>
      </label>
    </div>

    <div v-if="choice === 'custom'" class="field custom">
      <label class="label" :for="listId">{{ t('relaysList') }}</label>
      <textarea
        :id="listId"
        v-model="text"
        class="input input-mono"
        rows="3"
        inputmode="url"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        :disabled="busy"
        data-test="relays-list"
        @input="edited"
      />
    </div>

    <button type="button" class="btn btn-block" :disabled="busy" data-test="save-relays" @click="save">
      {{ busy ? t('saving') : t('save') }}
    </button>
    <OutcomeNote v-if="note" :note="note" class="note" data-test="relays-note" />
  </section>
</template>

<style scoped>
.choices { display: flex; flex-direction: column; gap: var(--s-2); margin-bottom: var(--s-4); }

.choice {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--s-3);
  min-height: var(--tap);
  padding: var(--s-2) var(--s-4);
  border: 1px solid var(--line-soft);
  border-radius: var(--r-m);
  background: var(--card-solid);
  cursor: pointer;
  transition: border-color var(--fast) var(--ease), background var(--fast) var(--ease);
}

.choice.chosen { border-color: var(--accent); background: var(--accent-wash); color: var(--ink-strong); }

.choice input { position: absolute; opacity: 0; pointer-events: none; }

.choice:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }

/* A drawn radio mark, filled with the accent when chosen. */
.mark {
  flex: none;
  width: 1.125rem;
  height: 1.125rem;
  border: 2px solid var(--faint);
  border-radius: var(--r-full);
  transition: border-color var(--fast) var(--ease), box-shadow var(--fast) var(--ease);
}

.chosen .mark { border-color: var(--accent); box-shadow: inset 0 0 0 0.2rem var(--card-solid), inset 0 0 0 1rem var(--accent); }

.custom { animation: rise var(--slow) var(--ease) both; }

.note { margin-top: var(--s-3); }
</style>
