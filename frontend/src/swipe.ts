// Moving between the screens with a horizontal swipe of the finger, like
// tapping the tab bar: left goes to the next screen, right to the previous.

import { onBeforeUnmount, onMounted, type Ref } from 'vue';

export type SwipeDirection = 'left' | 'right';

export interface TouchPoint {
  x: number;
  y: number;
  /** ms */
  time: number;
}

/** A swipe must travel this far sideways (px)… */
const MIN_DISTANCE = 60;
/** …clearly more sideways than up or down (scrolling stays scrolling)… */
const MIN_RATIO = 2;
/** …and quickly: a slow drag is reading, not a gesture. */
const MAX_DURATION_MS = 800;
/** Android's back gesture starts at the screen edges: leave them to it. */
const EDGE = 24;

/** What a touch from `start` to `end` means on a screen `width` wide. */
export function swipeDirection(start: TouchPoint, end: TouchPoint, width: number): SwipeDirection | null {
  if (start.x < EDGE || start.x > width - EDGE) return null;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < MIN_DISTANCE) return null;
  if (Math.abs(dx) < MIN_RATIO * Math.abs(dy)) return null;
  if (end.time - start.time > MAX_DURATION_MS) return null;
  return dx < 0 ? 'left' : 'right';
}

/** Where a swipe never starts: forms, open sheets, dialogs and menus. */
const IGNORED = 'input, textarea, select, [role="dialog"], [role="alertdialog"], [role="menu"]';

/** Call `onSwipe` when the user swipes sideways on `target`. */
export function useSwipe(target: Ref<HTMLElement | null>, onSwipe: (direction: SwipeDirection) => void): void {
  let start: TouchPoint | null = null;

  const begin = (event: TouchEvent): void => {
    const touch = event.touches[0];
    const ignored = event.target instanceof Element && event.target.closest(IGNORED);
    start = event.touches.length === 1 && touch && !ignored ? { x: touch.clientX, y: touch.clientY, time: event.timeStamp } : null;
  };
  const end = (event: TouchEvent): void => {
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const direction = swipeDirection(start, { x: touch.clientX, y: touch.clientY, time: event.timeStamp }, window.innerWidth);
    start = null;
    if (direction) onSwipe(direction);
  };
  const cancel = (): void => {
    start = null;
  };

  onMounted(() => {
    const el = target.value;
    el?.addEventListener('touchstart', begin, { passive: true });
    el?.addEventListener('touchend', end, { passive: true });
    el?.addEventListener('touchcancel', cancel, { passive: true });
  });
  onBeforeUnmount(() => {
    const el = target.value;
    el?.removeEventListener('touchstart', begin);
    el?.removeEventListener('touchend', end);
    el?.removeEventListener('touchcancel', cancel);
  });
}
