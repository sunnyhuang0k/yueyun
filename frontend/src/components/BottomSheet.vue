<script setup lang="ts">
// Bottom sheet over a scrim (centred column on a wide screen, see style.css).
import { useId } from 'vue';
import { t } from '../i18n';
import AppIcon from './AppIcon.vue';

defineProps<{ title: string }>();
defineEmits<{ close: [] }>();

const titleId = useId();
</script>

<template>
  <div class="scrim" @click="$emit('close')" />
  <section class="sheet" role="dialog" aria-modal="true" :aria-labelledby="titleId">
    <header class="sheet-head">
      <h2 :id="titleId">{{ title }}</h2>
      <button type="button" class="btn btn-quiet btn-icon" :aria-label="t('close')" @click="$emit('close')">
        <AppIcon name="close" />
      </button>
    </header>
    <div class="sheet-body">
      <slot />
    </div>
  </section>
</template>
