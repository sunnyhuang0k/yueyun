<script setup lang="ts">
// Two days as a span, "15 déc. – 19 déc.": a line may break between the
// two dates, never inside one ("19 / déc.", "1月 / 17日").
import { computed } from 'vue';
import { textBetween } from '../i18n';

defineProps<{ from: string; to: string }>();

const parts = computed(() => textBetween('dayRange', 'from', 'to'));
</script>

<template>
  <span>{{ parts[0] }}<span class="whole">{{ from }}</span>{{ parts[1] }}<span class="whole">{{ to }}</span>{{ parts[2] }}</span>
</template>

<style scoped>
.whole { white-space: nowrap; }
</style>
