<script setup lang="ts">
// About the app: what it is not for (a doctor, contraception), where the
// records go, its version, and the website's privacy policy and terms.
import { ref } from 'vue';
import { lang, t } from '../i18n';
import { openOutside, siteUrl, type SitePage } from '../opener';
import AppIcon from './AppIcon.vue';
import OutcomeNote, { type Note } from './OutcomeNote.vue';

/** Null while Settings are not loaded: the rest of the card does not need it. */
defineProps<{ version: string | null }>();

const PAGES: { page: SitePage; label: 'privacyPolicy' | 'termsOfUse' }[] = [
  { page: 'privacy', label: 'privacyPolicy' },
  { page: 'terms', label: 'termsOfUse' },
];

const note = ref<Note | null>(null);

function follow(event: MouseEvent, url: string): void {
  const opening = openOutside(url);
  if (!opening) return;
  event.preventDefault();
  note.value = null;
  opening.catch((error: unknown) => (note.value = { tone: 'error', error }));
}
</script>

<template>
  <section class="card rise" style="--i: 6" data-test="about">
    <div class="card-head">
      <span class="chip-icon tint-purple"><AppIcon name="info" /></span>
      <div>
        <h3>{{ t('aboutTitle') }}</h3>
        <p v-if="version" class="muted tiny" data-test="version">{{ t('aboutVersion', { version }) }}</p>
      </div>
    </div>
    <p class="text" data-test="about-purpose">{{ t('aboutPurpose') }}</p>
    <p class="text" data-test="about-privacy">{{ t('aboutPrivacy') }}</p>
    <div class="actions">
      <a
        v-for="{ page, label } in PAGES"
        :key="page"
        class="btn"
        :href="siteUrl(page, lang)"
        target="_blank"
        rel="noopener"
        :data-test="`link-${page}`"
        @click="follow($event, siteUrl(page, lang))"
      >
        <AppIcon name="link" />{{ t(label) }}
      </a>
    </div>
    <OutcomeNote v-if="note" :note="note" class="note" />
  </section>
</template>

<style scoped>
.text { margin-bottom: var(--s-3); color: var(--ink); font-size: var(--fs-s); line-height: 1.6; }

/* Side by side when both labels fit (zh, en), one under the other when not (fr). */
.actions { display: flex; flex-wrap: wrap; margin: 0 calc(-1 * var(--s-2)) calc(-1 * var(--s-2)) 0; }

.actions .btn { flex: 1 1 auto; margin: 0 var(--s-2) var(--s-2) 0; text-decoration: none; }

.note { margin-top: var(--s-3); }
</style>
