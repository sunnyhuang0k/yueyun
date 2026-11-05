<script setup lang="ts">
// In-app confirmation (window.confirm does not work in the Android webview
// nor inside vigil-ui's iframe).
import { onMounted, ref } from 'vue';
import { t } from '../i18n';

withDefaults(defineProps<{ message: string; confirmLabel: string; danger?: boolean; busy?: boolean; error?: string | null }>(), {
  danger: true,
  busy: false,
  error: null,
});
defineEmits<{ confirm: []; cancel: [] }>();

const cancelButton = ref<HTMLButtonElement | null>(null);
onMounted(() => cancelButton.value?.focus());
</script>

<template>
  <div class="confirm-scrim" @click.self="busy || $emit('cancel')">
    <div class="confirm" role="alertdialog" aria-modal="true" :aria-label="message">
      <p class="confirm-message">{{ message }}</p>
      <p v-if="error" class="alert confirm-error" role="alert">{{ error }}</p>
      <div class="confirm-actions">
        <button ref="cancelButton" type="button" class="btn grow" :disabled="busy" @click="$emit('cancel')">
          {{ t('cancel') }}
        </button>
        <button
          type="button"
          class="btn grow confirm-ok"
          :class="danger ? 'btn-danger' : 'btn-primary'"
          :disabled="busy"
          @click="$emit('confirm')"
        >
          {{ busy ? t('working') : confirmLabel }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.confirm-scrim {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: grid;
  place-items: end center;
  padding: var(--s-4) var(--s-4) calc(var(--s-4) + env(safe-area-inset-bottom));
  background: var(--scrim);
  animation: fade-in var(--fast) var(--ease);
}

.confirm {
  width: 100%;
  max-width: 26rem;
  padding: var(--s-6) var(--s-5) var(--s-5);
  border-radius: var(--r-l);
  background: var(--card-solid);
  box-shadow: var(--shadow-2);
  animation: sheet-in var(--slow) var(--ease);
}

.confirm-message { margin-bottom: var(--s-5); color: var(--ink-strong); font-size: var(--fs-l); }

.confirm-error { margin-bottom: var(--s-4); }

.confirm-actions { display: flex; gap: var(--s-2); }

.grow { flex: 1; }

@media (min-width: 48rem) {
  .confirm-scrim { place-items: center; }
}
</style>
