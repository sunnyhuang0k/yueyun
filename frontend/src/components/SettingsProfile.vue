<script setup lang="ts">
// About the user: her date of birth, and the age it gives.  Part of the
// records (synced to every paired device), unlike the rest of Settings.
import { computed, ref, useId, watch } from 'vue';
import { yearsBetween } from '../dates';
import { t } from '../i18n';
import { useStore } from '../state';
import AppIcon from './AppIcon.vue';
import OutcomeNote, { type Note } from './OutcomeNote.vue';

const store = useStore();
const data = store.data;

const inputId = useId();
const saved = computed(() => data.records.value?.birth ?? null);
const birth = ref(saved.value ?? '');
watch(saved, (value) => (birth.value = value ?? ''));

const age = computed(() => (saved.value ? yearsBetween(saved.value, data.today) : null));

const busy = ref(false);
const note = ref<Note | null>(null);
const changed = computed(() => (birth.value || null) !== saved.value);

async function save(): Promise<void> {
  if (!changed.value || busy.value) return;
  busy.value = true;
  note.value = null;
  try {
    await store.setBirth(birth.value || null);
    note.value = { tone: 'ok', key: 'saved' };
  } catch (error) {
    note.value = { tone: 'error', error };
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="card rise" style="--i: 0" data-test="profile">
    <div class="card-head">
      <span class="chip-icon tint-rose"><AppIcon name="person" /></span>
      <div>
        <h3>{{ t('profileTitle') }}</h3>
        <p class="muted tiny">{{ t('profileText') }}</p>
      </div>
    </div>
    <div class="field">
      <label class="label" :for="inputId">{{ t('birthLabel') }}</label>
      <div class="row">
        <input
          :id="inputId"
          v-model="birth"
          class="input"
          type="date"
          min="1900-01-01"
          :max="data.today"
          data-test="birth"
          @input="note = null"
        />
        <button type="button" class="btn btn-primary" :disabled="!changed || busy" data-test="save-birth" @click="save">
          {{ t('save') }}
        </button>
      </div>
      <p class="hint" data-test="age">{{ age === null ? t('noBirth') : t('ageYears', { n: age }) }}</p>
    </div>
    <OutcomeNote v-if="note" :note="note" class="note" />
  </section>
</template>

<style scoped>
.row { display: flex; gap: var(--s-2); }

.row .input { flex: 1; min-width: 0; }

.note { margin-top: var(--s-3); }
</style>
