<script setup lang="ts">
// What a screen shows while its data is missing: a spinner while loading,
// the server's message (and a retry) when the request failed.
import { computed } from 'vue';
import { errorText, t } from '../i18n';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ loading: boolean; error: unknown; ready: boolean }>();
defineEmits<{ retry: [] }>();

const failed = computed(() => props.error !== null && props.error !== undefined);
</script>

<template>
  <div v-if="failed" class="card load-error" role="alert">
    <div class="card-head">
      <span class="chip-icon tint-rose"><AppIcon name="alert" /></span>
      <h3>{{ t('errorTitle') }}</h3>
    </div>
    <p class="message">{{ errorText(error) }}</p>
    <button type="button" class="btn btn-block" :disabled="loading" @click="$emit('retry')">
      {{ loading ? t('loading') : t('retry') }}
    </button>
  </div>
  <div v-else-if="!ready" class="loading" role="status">
    <div class="spinner" />
    <p class="muted small">{{ t('loading') }}</p>
  </div>
  <slot v-else />
</template>

<style scoped>
.loading { padding: var(--s-8) 0; text-align: center; }

.message { margin-bottom: var(--s-4); color: var(--danger); overflow-wrap: anywhere; }
</style>
