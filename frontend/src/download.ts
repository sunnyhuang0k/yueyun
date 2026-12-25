// Saving a server response as a file on the device.

/**
 * File name announced by a Content-Disposition header, or null.
 * Understands RFC 6266 `filename*=UTF-8''…` (preferred), quoted
 * `filename="…"` and bare `filename=…`.  Any directory part is dropped.
 */
export function dispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const clean = (name: string): string | null => {
    const base = name.split(/[\\/]/).pop()?.trim() ?? '';
    return base === '' ? null : base;
  };
  const extended = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(header);
  if (extended) {
    try {
      const name = clean(decodeURIComponent(extended[2].trim().replace(/^"|"$/g, '')));
      if (name) return name;
    } catch {
      // Malformed percent-encoding: fall back to the plain parameter.
    }
  }
  const quoted = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(header);
  if (quoted) return clean(quoted[1].replace(/\\(.)/g, '$1'));
  const bare = /filename\s*=\s*([^;]+)/i.exec(header);
  return bare ? clean(bare[1]) : null;
}

interface TauriInternals {
  invoke(command: string, args?: unknown): Promise<unknown>;
}

function shell(): TauriInternals | null {
  return (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__ ?? null;
}

function done(command: string, raw: unknown): boolean {
  if (typeof raw !== 'object' || raw === null || !('done' in raw) || typeof raw.done !== 'boolean') {
    throw new Error(`${command}: invalid answer from the app`);
  }
  return raw.done;
}

/**
 * Save `bytes` as a file named `filename` where the user chooses.  In the phone app
 * the web view does not handle downloads: the system "save as" picker
 * gives a place, the app shell writes the file there.  Answers false if
 * the user cancelled the picker.
 */
export async function saveFile(text: string, filename: string): Promise<boolean> {
  const internals = shell();
  if (!internals) {
    saveBlob(new Blob([text], { type: 'application/json' }), filename);
    return true;
  }
  return done('save_file', await internals.invoke('save_file', { name: filename, text }));
}

/** Whether Android's native file window is available. */
export const hasNativeFiles = (): boolean => shell() !== null;

/** Android file picker result; undefined when it was closed. */
export async function openNativeFile(): Promise<string | undefined> {
  const internals = shell();
  if (!internals) throw new Error('open_file: the app shell is unavailable');
  const raw = await internals.invoke('open_file');
  if (!done('open_file', raw)) return undefined;
  if (typeof raw !== 'object' || raw === null || !('text' in raw) || typeof raw.text !== 'string') {
    throw new Error('open_file: invalid text from the app');
  }
  return raw.text;
}

/** File.text() is unavailable in Chrome 74. */
export function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('cannot read the file'));
    reader.readAsText(file);
  });
}

/** Hand a blob to the browser as a download named `filename`. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Let the click start the download before the URL disappears.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
