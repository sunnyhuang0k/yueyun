<script setup lang="ts">
// The outcome of an action, under the button that ran it: done, a
// neutral fact, a warning with the technical detail, or a failure in the
// server's own words.  Texts are kept as keys so they follow the language.
import { errorText, t, type MessageKey } from '../i18n';
import AppIcon from './AppIcon.vue';

export type Note =
  | { tone: 'ok' | 'neutral' | 'warn'; key: MessageKey; params?: Record<string, string | number>; detail?: string }
  | { tone: 'error'; error: unknown };

defineProps<{ note: Note }>();
</script>

<template>
  <p v-if="note.tone === 'error'" class="alert" role="alert">
    <AppIcon name="alert" class="icon-s" /><span>{{ errorText(note.error) }}</span>
  </p>
  <div
    v-else
    class="notice"
    :class="{ ok: 'notice-ok', neutral: 'notice-rose', warn: 'notice-amber' }[note.tone]"
    role="status"
  >
    <AppIcon :name="note.tone === 'ok' ? 'check' : note.tone === 'warn' ? 'alert' : 'info'" class="icon-s" />
    <p>
      <span>{{ t(note.key, note.params) }}</span>
      <span v-if="note.detail" class="detail">{{ note.detail }}</span>
    </p>
  </div>
</template>

<style scoped>
.notice p { flex: 1; min-width: 0; }

.detail { display: block; margin-top: var(--s-1); opacity: 0.8; font-size: var(--fs-xs); overflow-wrap: anywhere; }
</style>
