// Scanning a QR code with the camera, in the phone app only: the app shell
// (Tauri, `src-tauri`) runs its barcode-scanner plugin when the page asks
// through IPC.  In a browser there is no shell and no scanning: the code
// is typed or pasted instead.

interface TauriInternals {
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
}

const PLUGIN = 'plugin:barcode-scanner';

function shell(): TauriInternals | null {
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  return internals ?? null;
}

/** Whether this page runs inside the phone app, which can scan. */
export const canScan = (): boolean => shell() !== null;

export type ScanResult = { kind: 'code'; text: string } | { kind: 'cancelled' } | { kind: 'no-camera-permission' };

function need(): TauriInternals {
  const internals = shell();
  if (!internals) throw new Error('scanning needs the phone app');
  return internals;
}

/** Ask for the camera if not yet allowed; true when it may be used. */
async function cameraAllowed(internals: TauriInternals): Promise<boolean> {
  const state = (await internals.invoke(`${PLUGIN}|check_permissions`)) as { camera: string };
  if (state.camera === 'granted') return true;
  const asked = (await internals.invoke(`${PLUGIN}|request_permissions`)) as { camera: string };
  return asked.camera === 'granted';
}

/**
 * Scan one QR code.  The camera picture shows BEHIND the page, which must
 * make itself transparent meanwhile (see `scanning` in SettingsPairing).
 */
export async function scanQr(): Promise<ScanResult> {
  const internals = need();
  if (!(await cameraAllowed(internals))) return { kind: 'no-camera-permission' };
  try {
    const result = (await internals.invoke(`${PLUGIN}|scan`, { formats: ['QR_CODE'], windowed: true })) as {
      content: string;
    };
    return { kind: 'code', text: result.content };
  } catch (error) {
    // The plugin rejects with `{ message }` objects.
    const message = typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : String(error);
    if (message === 'cancelled') return { kind: 'cancelled' };
    throw new Error(message);
  }
}

/** Stop a running scan (its promise then answers "cancelled"). */
export async function cancelScan(): Promise<void> {
  await need().invoke(`${PLUGIN}|cancel`);
}
