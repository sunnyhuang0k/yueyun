<script setup lang="ts">
// In-app confirmation (window.confirm does not work in the Android webview
// nor inside vigil-ui's iframe).
import { computed, onMounted, ref } from 'vue';
import { t } from '../i18n';

const props = withDefaults(defineProps<{ message: string | string[]; confirmLabel: string; danger?: boolean; busy?: boolean; error?: string | null }>(), {
  danger: true,
  busy: false,
  error: null,
});
defineEmits<{ confirm: []; cancel: [] }>();

const cancelButton = ref<HTMLButtonElement | null>(null);
onMounted(() => cancelButton.value?.focus());

/** One paragraph each. */
const lines = computed(() => (typeof props.message === 'string' ? [props.message] : props.message));
</script>

<template>
  <div class="confirm-scrim" @click.self="busy || $emit('cancel')">
    <div class="confirm" role="alertdialog" aria-modal="true" :aria-label="lines.join(' ')">
      <div class="confirm-message" :class="{ several: lines.length > 1 }">
        <p v-for="(line, index) in lines" :key="index">{{ line }}</p>
      </div>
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
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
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

/* Several facts to read before deciding: smaller. */
.confirm-message.several { font-size: var(--fs-m); }

.confirm-message p + p { margin-top: var(--s-3); }

.confirm-error { margin-bottom: var(--s-4); }

.confirm-actions { display: flex; }

.confirm-actions > * + * { margin-left: var(--s-2); }

.grow { flex: 1; }

@media (min-width: 48rem) {
  .confirm-scrim { place-items: center; }
}
</style>
