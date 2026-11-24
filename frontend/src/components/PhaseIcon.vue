<script setup lang="ts">
// The phase's own filled picture, in the colour of its part of the phase
// bar: a drop (menstruation), a sprout (the follicle growing), the egg
// (ovulation), the round "yellow body" (corpus luteum).  Gradients use
// the phase colours of style.css.
import { useId } from 'vue';
import type { PhaseId } from '../types';

defineProps<{ phase: PhaseId }>();

const id = useId();
</script>

<template>
  <svg class="phase-icon" viewBox="0 0 48 48" aria-hidden="true">
    <defs>
      <linearGradient :id="`${id}-m`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="var(--menstruation-light)" />
        <stop offset="1" stop-color="var(--menstruation)" />
      </linearGradient>
      <linearGradient :id="`${id}-f`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="var(--follicular-light)" />
        <stop offset="1" stop-color="var(--follicular)" />
      </linearGradient>
      <linearGradient :id="`${id}-o`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="var(--ovulation-light)" />
        <stop offset="1" stop-color="var(--ovulation)" />
      </linearGradient>
      <radialGradient :id="`${id}-l`" cx="0.38" cy="0.35" r="0.7">
        <stop offset="0" stop-color="var(--luteal-light)" />
        <stop offset="0.55" stop-color="var(--luteal)" />
        <stop offset="1" stop-color="var(--luteal-deep)" />
      </radialGradient>
    </defs>
    <g v-if="phase === 'menstruation'">
      <path d="M24 5C24 5 37 20 37 30A13 13 0 0 1 11 30C11 20 24 5 24 5Z" :fill="`url(#${id}-m)`" />
      <ellipse cx="18.5" cy="30" rx="2.6" ry="5" fill="var(--on-phase)" opacity="0.55" transform="rotate(20 18.5 30)" />
    </g>
    <g v-else-if="phase === 'follicular'">
      <path d="M24 42V24" stroke="var(--follicular-stem)" stroke-width="3.2" stroke-linecap="round" />
      <path d="M24 26C24 16 16 10 7 11C7 20 13 27 24 26Z" :fill="`url(#${id}-f)`" />
      <path d="M24 22C24 13 31 7 41 8C41 17 35 23 24 22Z" :fill="`url(#${id}-f)`" />
    </g>
    <g v-else-if="phase === 'ovulation'">
      <path d="M24 5C33 5 38 19 38 28A14 14 0 0 1 10 28C10 19 15 5 24 5Z" :fill="`url(#${id}-o)`" />
      <ellipse cx="18.5" cy="22" rx="2.6" ry="5" fill="var(--on-phase)" opacity="0.55" transform="rotate(20 18.5 22)" />
    </g>
    <g v-else>
      <circle cx="24" cy="25" r="15" :fill="`url(#${id}-l)`" />
      <ellipse cx="19" cy="20" rx="3" ry="4.5" fill="var(--on-phase)" opacity="0.5" transform="rotate(35 19 20)" />
    </g>
  </svg>
</template>

<style scoped>
.phase-icon { display: block; }
</style>
