// Pages of the app's website (privacy policy, terms of use), opened out
// of the app.

import type { Lang } from './types';

/** The app's website: `~/work/perso/yy/yueyun-site`. */
export const SITE_URL = 'https://yueyun.0k.io/';

export type SitePage = 'privacy' | 'terms';

/** Address of a page of the website, in the language `lang`. */
export function siteUrl(page: SitePage, lang: Lang): string {
  return `${SITE_URL}${page}/?lang=${lang}`;
}

interface TauriInternals {
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
}

/**
 * Open `url` in the system browser.  In the phone app a followed link
 * would replace the app in its own window, with no way back: the app
 * shell hands it to the browser instead (its capability allows only the
 * website).  Null outside the app, where the link opens itself.
 */
export function openOutside(url: string): Promise<unknown> | null {
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  return internals ? internals.invoke('plugin:opener|open_url', { url }) : null;
}
