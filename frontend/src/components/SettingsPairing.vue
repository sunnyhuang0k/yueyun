<script setup lang="ts">
// Pairing a new device.  This device shows a one-time code (QR + text)
// and its user accepts the device that asks with it; or the user enters
// the code another device shows and waits for that device's answer.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import * as api from '../api';
import { refusalKey, t } from '../i18n';
import { canScan, startScan, type Scan } from '../scanner';
import type { Invitation, JoinOutcome } from '../types';
import AppIcon from './AppIcon.vue';
import OutcomeNote, { type Note } from './OutcomeNote.vue';

const emit = defineEmits<{ paired: [] }>();

const POLL_MS = 1500;

// --- Showing a code ---------------------------------------------------------

const invitation = ref<Invitation | null>(null);
const expired = ref(false);
const starting = ref(false);
const answering = ref(false);
const showNote = ref<Note | null>(null);
const now = ref(Date.now());

let poll: ReturnType<typeof setTimeout> | undefined;
/** Bumped by every action of this screen: a poll answer from before it is stale. */
let generation = 0;
let mounted = true;

function stopPolling(): void {
  clearTimeout(poll);
  poll = undefined;
}

function schedule(): void {
  stopPolling();
  if (mounted && invitation.value) poll = setTimeout(() => void tick(), POLL_MS);
}

function expire(): void {
  stopPolling();
  generation += 1;
  invitation.value = null;
  expired.value = true;
}

async function tick(): Promise<void> {
  const current = invitation.value;
  if (!current) return;
  now.value = Date.now();
  if (now.value >= current['expires-at']) return expire();
  if (document.visibilityState !== 'hidden') {
    const asked = generation;
    try {
      const state = await api.fetchPairing();
      if (asked !== generation || !mounted) return;
      if (state.invitation === null) return expire();
      invitation.value = state.invitation;
    } catch {
      // A missed poll is retried on the next one.
    }
  }
  schedule();
}

function display(value: Invitation): void {
  generation += 1;
  invitation.value = value;
  expired.value = false;
  now.value = Date.now();
  schedule();
}

async function showCode(): Promise<void> {
  starting.value = true;
  showNote.value = null;
  copied.value = null;
  try {
    const state = await api.startPairing();
    if (state.invitation) display(state.invitation);
  } catch (error) {
    showNote.value = { tone: 'error', error };
  } finally {
    starting.value = false;
  }
}

async function cancelCode(): Promise<void> {
  stopPolling();
  generation += 1;
  invitation.value = null;
  expired.value = false;
  try {
    await api.cancelPairing();
  } catch (error) {
    showNote.value = { tone: 'error', error };
  }
}

async function answer(accept: boolean): Promise<void> {
  const asking = invitation.value?.request;
  if (!asking || answering.value) return;
  answering.value = true;
  stopPolling();
  generation += 1;
  try {
    const { device } = await api.answerPairing(accept);
    invitation.value = null;
    showNote.value = accept
      ? { tone: 'ok', key: 'pairedWith', params: { name: device.name } }
      : { tone: 'neutral', key: 'refusedHere', params: { name: device.name } };
    if (accept) emit('paired');
  } catch (error) {
    // Most likely the asking device gave up: look again at what is left.
    showNote.value = { tone: 'error', error };
    schedule();
  } finally {
    answering.value = false;
  }
}

/** Whole minutes left, rounded up. */
const minutesLeft = computed(() =>
  invitation.value ? Math.max(0, Math.ceil((invitation.value['expires-at'] - now.value) / 60_000)) : 0,
);

// --- Copying the code ---------------------------------------------------------

const codeBox = ref<HTMLElement | null>(null);
const copied = ref<'copied' | 'copySelected' | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

function selectCode(): void {
  const box = codeBox.value;
  const selection = window.getSelection();
  if (!box || !selection) return;
  const range = document.createRange();
  range.selectNodeContents(box);
  selection.removeAllRanges();
  selection.addRange(range);
}

async function copyCode(): Promise<void> {
  const code = invitation.value?.code;
  if (!code) return;
  try {
    // Missing outside secure contexts (an http origin), refused in some webviews.
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(code);
    copied.value = 'copied';
  } catch {
    selectCode();
    copied.value = 'copySelected';
  }
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => (copied.value = null), 4000);
}

// --- Entering a code ------------------------------------------------------------

const codeId = useId();
const code = ref('');
const joining = ref(false);
const joinNote = ref<Note | null>(null);

function outcomeNote(result: JoinOutcome): Note {
  switch (result.outcome) {
    case 'paired':
      return { tone: 'ok', key: 'pairedWith', params: { name: result.device.name } };
    case 'refused':
      return { tone: 'warn', key: refusalKey(result.refusal) };
    case 'unreachable':
      return { tone: 'warn', key: 'unreachable', detail: result.detail };
  }
}

async function join(): Promise<void> {
  const text = code.value.trim();
  if (!text || joining.value) return;
  joining.value = true;
  joinNote.value = null;
  try {
    const result = await api.joinPairing(text);
    joinNote.value = outcomeNote(result);
    if (result.outcome === 'paired') {
      code.value = '';
      emit('paired');
    }
  } catch (error) {
    joinNote.value = { tone: 'error', error };
  } finally {
    joining.value = false;
  }
}

// --- Scanning a code (phone app only) ------------------------------------------

const scannable = canScan();
/** While scanning, the camera picture fills the screen over the page. */
const scanning = ref(false);
const video = ref<HTMLVideoElement | null>(null);
let running: Scan | null = null;

function setScanning(on: boolean): void {
  scanning.value = on;
  document.documentElement.classList.toggle('scanning', on);
}

async function scan(): Promise<void> {
  if (scanning.value || joining.value) return;
  joinNote.value = null;
  setScanning(true);
  await nextTick(); // the overlay and its video are in the page
  if (!video.value) {
    setScanning(false);
    return;
  }
  running = startScan(video.value);
  try {
    const result = await running.result;
    if (result.kind === 'no-camera-permission') {
      joinNote.value = { tone: 'warn', key: 'noCameraPermission' };
    } else if (result.kind === 'no-camera') {
      joinNote.value = { tone: 'warn', key: 'noCamera' };
    } else if (result.kind === 'code') {
      code.value = result.text;
      setScanning(false);
      await join();
    }
  } catch (error) {
    joinNote.value = { tone: 'error', error };
  } finally {
    running = null;
    setScanning(false);
  }
}

function stopScan(): void {
  running?.stop();
}

// --- Lifetime ---------------------------------------------------------------------

onMounted(async () => {
  // A code shown before leaving this screen is still valid: show it again.
  const asked = generation;
  try {
    const state = await api.fetchPairing();
    if (mounted && asked === generation && state.invitation) display(state.invitation);
  } catch {
    // Nothing shown: the user can ask for a code.
  }
});

onBeforeUnmount(() => {
  mounted = false;
  stopPolling();
  clearTimeout(copiedTimer);
  if (scanning.value) {
    stopScan();
    setScanning(false);
  }
});
</script>

<template>
  <section class="card rise" style="--i: 5" data-test="pairing">
    <div class="card-head">
      <span class="chip-icon tint-purple"><AppIcon name="link" /></span>
      <div>
        <h3>{{ t('pairTitle') }}</h3>
        <p class="muted tiny" data-test="pairing-hint">{{ t('pairHint') }}</p>
      </div>
    </div>

    <!-- On this device: a code for the other one -->
    <div v-if="invitation?.request" class="request" data-test="pairing-request">
      <span class="request-badge" aria-hidden="true"><AppIcon name="devices" /></span>
      <p class="request-question" role="alert">{{ t('pairRequest', { name: invitation.request.name }) }}</p>
      <p class="muted small">{{ t('pairRequestText') }}</p>
      <div class="pair-actions">
        <button type="button" class="btn grow" :disabled="answering" data-test="refuse-pairing" @click="answer(false)">
          {{ t('refuse') }}
        </button>
        <button type="button" class="btn btn-primary grow" :disabled="answering" data-test="accept-pairing" @click="answer(true)">
          {{ answering ? t('working') : t('accept') }}
        </button>
      </div>
    </div>

    <div v-else-if="invitation" class="stage" data-test="pairing-show">
      <div class="qr-frame">
        <img class="qr" :src="api.pairingQrUrl(invitation['expires-at'])" :alt="t('codeQr')" data-test="pairing-qr" />
      </div>
      <p class="pill pill-amber countdown" data-test="pairing-countdown">
        {{ minutesLeft > 1 ? t('validMinutes', { n: minutesLeft }) : t('validLastMinute') }}
      </p>
      <p class="code-label tiny">{{ t('codeLabel') }}</p>
      <div ref="codeBox" class="code" data-test="pairing-code">{{ invitation.code }}</div>
      <div class="pair-actions">
        <button type="button" class="btn grow" data-test="copy-code" @click="copyCode">
          <AppIcon :name="copied === 'copied' ? 'check' : 'copy'" class="icon-s" />{{ t('copy') }}
        </button>
        <button type="button" class="btn btn-quiet grow" data-test="cancel-code" @click="cancelCode">
          {{ t('cancel') }}
        </button>
      </div>
      <p v-if="copied" class="copied tiny" role="status" data-test="copy-feedback">{{ t(copied) }}</p>
    </div>

    <template v-else>
      <p v-if="expired" class="notice notice-amber expired" role="status" data-test="pairing-expired">
        <AppIcon name="alert" class="icon-s" />{{ t('codeExpired') }}
      </p>
      <button type="button" class="btn btn-primary btn-block" :disabled="starting || joining" data-test="show-code" @click="showCode">
        <AppIcon name="qr" />{{ starting ? t('working') : expired ? t('showNewCode') : t('showCode') }}
      </button>
    </template>
    <OutcomeNote v-if="showNote" :note="showNote" class="note" data-test="pairing-outcome" />

    <p class="or" aria-hidden="true"><span>{{ t('or') }}</span></p>

    <!-- From this device: the code another one shows -->
    <button
      v-if="scannable"
      type="button"
      class="btn btn-primary btn-block scan"
      :disabled="joining || scanning"
      data-test="scan-code"
      @click="scan"
    >
      <AppIcon name="qr" class="icon-s" />{{ t('scanCode') }}
    </button>
    <Teleport to="body">
      <div v-if="scanning" class="scan-overlay" role="dialog" aria-modal="true" :aria-label="t('scanCode')" data-test="scan-overlay">
        <video ref="video" class="scan-video" autoplay muted playsinline aria-hidden="true" />
        <p class="scan-text">{{ t('scanHint') }}</p>
        <div class="scan-frame" aria-hidden="true" />
        <button type="button" class="btn scan-cancel" data-test="scan-cancel" @click="stopScan">{{ t('cancel') }}</button>
      </div>
    </Teleport>
    <div class="field join">
      <label class="label" :for="codeId">{{ t('enterCode') }}</label>
      <textarea
        :id="codeId"
        v-model="code"
        class="input input-mono"
        rows="3"
        autocapitalize="off"
        autocomplete="off"
        autocorrect="off"
        spellcheck="false"
        :disabled="joining"
        data-test="join-code"
      />
      <p class="hint">{{ t('enterCodeHint') }}</p>
    </div>
    <button type="button" class="btn btn-block" :disabled="joining || code.trim() === ''" data-test="join" @click="join">
      <AppIcon name="link" class="icon-s" />{{ joining ? t('working') : t('pair') }}
    </button>
    <div v-if="joining" class="waiting" role="status" data-test="join-waiting">
      <span class="spinner small-spinner" aria-hidden="true" />
      <p class="small">{{ t('joinWaiting') }}</p>
    </div>
    <OutcomeNote v-if="joinNote" :note="joinNote" class="note" data-test="join-outcome" />
  </section>
</template>

<style scoped>
.scan { margin-bottom: var(--s-5); }

.grow { flex: 1; }

.pair-actions { display: flex; width: 100%; }

.pair-actions > * + * { margin-left: var(--s-2); }

.note { margin-top: var(--s-3); }

/* The code on show: QR on white paper, countdown, the text to copy. */
.stage {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--s-5) var(--s-4) var(--s-4);
  border: 1px solid var(--line-soft);
  border-radius: var(--r-l);
  background: radial-gradient(18rem 12rem at 50% 0%, var(--purple-soft), transparent 70%), var(--accent-wash);
  animation: rise var(--slow) var(--ease) both;
}

.stage > * + * { margin-top: var(--s-3); }

.qr-frame {
  padding: var(--s-3);
  border-radius: var(--r-l);
  background: var(--qr-paper);
  box-shadow: var(--shadow-2), 0 0 0 0.375rem var(--card-edge);
}

.qr { display: block; width: 14rem; max-width: 64vw; height: auto; border-radius: var(--r-s); }

.countdown { font-variant-numeric: tabular-nums; }

.code-label { align-self: stretch; color: var(--muted); font-weight: 600; }

.code {
  align-self: stretch;
  max-height: 7.5rem;
  overflow-y: auto;
  padding: var(--s-3);
  border: 1px dashed var(--line);
  border-radius: var(--r-s);
  background: var(--card-solid);
  color: var(--ink-strong);
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  line-height: 1.5;
  word-break: break-all;
  user-select: all;
  -webkit-user-select: all;
}

.copied { color: var(--emerald-ink); }

/* Someone asks with our code: the question takes the code's place. */
.request {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--s-6) var(--s-4) var(--s-4);
  border: 1px solid var(--accent);
  border-radius: var(--r-l);
  background: var(--accent-wash);
  text-align: center;
  animation: rise var(--slow) var(--ease) both;
}

.request > * + * { margin-top: var(--s-2); }

.request-badge {
  display: grid;
  place-items: center;
  width: 3.5rem;
  height: 3.5rem;
  margin-bottom: var(--s-2);
  border-radius: var(--r-full);
  background: var(--card-solid);
  color: var(--accent);
  animation: beckon 2.4s var(--ease) infinite;
}

@keyframes beckon {
  0% { box-shadow: 0 0 0 0 var(--glow-rose); }
  70% { box-shadow: 0 0 0 0.875rem transparent; }
  100% { box-shadow: 0 0 0 0 transparent; }
}

.request-question { color: var(--ink-strong); font-family: var(--font-display); font-size: var(--fs-l); font-weight: var(--fw-display); overflow-wrap: anywhere; }

.request .pair-actions { margin-top: calc(var(--s-3) + var(--s-2)); }

.expired { margin-bottom: var(--s-3); }

/* "or" between the two ways, on a hairline. */
.or {
  display: flex;
  align-items: center;
  margin: var(--s-5) 0 var(--s-4);
  color: var(--faint);
  font-size: var(--fs-xs);
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.or::before, .or::after { content: ''; flex: 1; height: 1px; background: var(--line); }

.or > span { margin: 0 var(--s-3); }

.join { margin-bottom: var(--s-3); }

.waiting { display: flex; align-items: center; margin-top: var(--s-3); color: var(--muted); }

.waiting > * + * { margin-left: var(--s-3); }

.small-spinner { flex: none; width: 1.25rem; height: 1.25rem; margin: 0; border-width: 2px; }
</style>

<style>
/* While the camera scans, its picture fills the screen: only the scan
   overlay shows. */
html.scanning,
html.scanning body {
  background: #000 !important;
}

html.scanning #app {
  visibility: hidden;
}

.scan-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 100;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: calc(var(--s-7) + env(safe-area-inset-top)) var(--s-5) calc(var(--s-7) + env(safe-area-inset-bottom));
}

.scan-video {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: -1;
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: #000;
}

.scan-text {
  padding: var(--s-2) var(--s-4);
  border-radius: var(--r-full);
  background: rgb(0 0 0 / 0.55);
  color: #fff;
  font-size: var(--fs-s);
  text-align: center;
}

.scan-frame {
  width: 70vw;
  max-width: 18rem;
  height: 70vw;
  max-height: 18rem;
  border: 3px solid rgb(255 255 255 / 0.9);
  border-radius: var(--r-l);
  box-shadow: 0 0 0 100vmax rgb(0 0 0 / 0.35);
}

.scan-cancel {
  min-width: 10rem;
}
</style>
