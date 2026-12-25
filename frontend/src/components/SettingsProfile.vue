<script setup lang="ts">
// About the user: her date of birth, and the age it gives.  Part of the
// records (synced to every paired device), unlike the rest of Settings.
// Like this device's name: shown, and only "Edit" opens the field.
import { computed, nextTick, ref, useId, watch } from 'vue';
import { formatDay, yearsBetween } from '../dates';
import { lang, t } from '../i18n';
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

const editing = ref(false);
const input = ref<HTMLInputElement | null>(null);
const busy = ref(false);
const note = ref<Note | null>(null);

async function startEditing(): Promise<void> {
  birth.value = saved.value ?? '';
  note.value = null;
  editing.value = true;
  await nextTick();
  input.value?.focus();
}

function cancel(): void {
  birth.value = saved.value ?? '';
  note.value = null;
  editing.value = false;
}

/**
 * Save closes the field; an unchanged date is not sent, and says nothing.
 * The date is optional: saved empty, it is removed.
 */
async function save(): Promise<void> {
  if (busy.value) return;
  if ((birth.value || null) === saved.value) {
    cancel();
    return;
  }
  busy.value = true;
  note.value = null;
  try {
    await store.setBirth(birth.value || null);
    editing.value = false;
    note.value = { tone: 'ok', key: 'saved' };
  } catch (error) {
    note.value = { tone: 'error', error };
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="card rise" style="--i: 2" data-test="profile">
    <div class="card-head">
      <span class="chip-icon tint-rose"><AppIcon name="person" /></span>
      <div>
        <h3>{{ t('profileTitle') }}</h3>
        <p class="muted tiny">{{ t('profileText') }}</p>
      </div>
    </div>
    <div v-if="!editing" class="shown-row">
      <div class="shown-text">
        <span class="label">{{ t('birthLabel') }}</span>
        <span v-if="saved" class="shown-value" data-test="birth-shown">
          {{ formatDay(saved, lang) }} · <span data-test="age">{{ t('ageYears', { n: age ?? 0 }) }}</span>
        </span>
        <span v-else class="shown-value unset" data-test="birth-shown">{{ t('noBirth') }}</span>
      </div>
      <button type="button" class="btn btn-small" data-test="edit-birth" @click="startEditing">{{ t('edit') }}</button>
    </div>
    <form v-else class="field" @submit.prevent="save">
      <label class="label" :for="inputId">{{ t('birthLabel') }}</label>
      <input
        :id="inputId"
        ref="input"
        v-model="birth"
        class="input"
        type="date"
        min="1900-01-01"
        :max="data.today"
        :disabled="busy"
        data-test="birth"
        @input="note = null"
      />
      <!-- Side by side and alike, as in the confirm dialog: Cancel, then Save. -->
      <div class="field-actions">
        <button type="button" class="btn" :disabled="busy" data-test="cancel-birth" @click="cancel">{{ t('cancel') }}</button>
        <button type="submit" class="btn btn-primary" :disabled="busy" data-test="save-birth">
          {{ busy ? t('saving') : t('save') }}
        </button>
      </div>
    </form>
    <OutcomeNote v-if="note" :note="note" class="note" data-test="birth-note" />
  </section>
</template>

<style scoped>
.field { margin-bottom: 0; }

.note { margin-top: var(--s-3); }
</style>
