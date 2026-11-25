// Display choices of this device, kept by the page (like the language in
// i18n.ts and the last screen in App.vue): not synced, not in the records.

import { ref, watch } from 'vue';

const KNOWLEDGE_KEY = 'yueyun.knowledge';

/** Whether Today shows the phase knowledge cards (hormones, symptoms,
 *  precautions, relief).  On unless turned off in Settings. */
export const showKnowledge = ref(localStorage.getItem(KNOWLEDGE_KEY) !== 'off');

watch(showKnowledge, (on) => localStorage.setItem(KNOWLEDGE_KEY, on ? 'on' : 'off'));

/** How the Calendar screen shows the periods: a month grid, or lists. */
export type CalendarMode = 'month' | 'list';

const CALENDAR_KEY = 'yueyun.calendar';

export const calendarMode = ref<CalendarMode>(localStorage.getItem(CALENDAR_KEY) === 'list' ? 'list' : 'month');

watch(calendarMode, (mode) => localStorage.setItem(CALENDAR_KEY, mode));
