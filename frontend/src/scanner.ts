// Scanning a QR code with the camera, in the phone app only: the page opens
// the rear camera itself (getUserMedia; the app shell asks Android for the
// camera permission) and decodes its frames with the free `qr` library: no
// Google component.  In a browser there is no scanning: the code is typed or
// pasted instead.

import { QRCamera, QRCanvas, frameLoop } from 'qr/dom.js';

/** Whether this page runs inside the phone app, which can scan. */
export const canScan = (): boolean =>
  '__TAURI_INTERNALS__' in window && typeof navigator.mediaDevices?.getUserMedia === 'function';

export type ScanResult =
  | { kind: 'code'; text: string }
  | { kind: 'cancelled' }
  | { kind: 'no-camera-permission' }
  | { kind: 'no-camera' };

/** A running scan: its result, and how to stop it (the result is then "cancelled"). */
export interface Scan {
  result: Promise<ScanResult>;
  stop(): void;
}

/** What a failed camera opening means for the user; null: an unexpected error. */
function cameraFailure(error: unknown): ScanResult | null {
  const name = error instanceof Error || error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return { kind: 'no-camera-permission' };
  // No camera, or one already used by another app.
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError') return { kind: 'no-camera' };
  return null;
}

/** Camera settings not (yet) in TypeScript's DOM types. */
interface FocusConstraints extends MediaTrackConstraintSet {
  focusMode?: string;
}

/**
 * Open the rear camera in a sharp enough picture for a pairing code (a
 * dense QR code, often read off another screen): HD rather than the
 * screen size the `qr` library asks for, and continuous focus where the
 * camera has it.
 */
async function rearCamera(video: HTMLVideoElement): Promise<QRCamera> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  const [track] = stream.getVideoTracks();
  const focus: FocusConstraints = { focusMode: 'continuous' };
  await track?.applyConstraints({ advanced: [focus] }).catch(() => {
    // No focus setting on this camera: its default.
  });
  return new QRCamera(video, stream);
}

/** Scan one QR code with the rear camera, shown in `video`. */
export function startScan(video: HTMLVideoElement): Scan {
  let done = false;
  let camera: QRCamera | null = null;
  let cancelLoop: (() => void) | null = null;
  let settle: (result: ScanResult) => void = () => {};
  let fail: (error: unknown) => void = () => {};
  const result = new Promise<ScanResult>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });

  const finish = (outcome: ScanResult): void => {
    if (done) return;
    done = true;
    cancelLoop?.();
    camera?.stop();
    settle(outcome);
  };

  void (async () => {
    let opened: QRCamera;
    try {
      opened = await rearCamera(video);
    } catch (error) {
      const outcome = cameraFailure(error);
      if (outcome) finish(outcome);
      else if (!done) {
        done = true;
        fail(error);
      }
      return;
    }
    if (done) {
      opened.stop(); // stopped while the camera was opening
      return;
    }
    camera = opened;
    const canvas = new QRCanvas();
    let reading = false;
    cancelLoop = frameLoop(() => {
      if (reading || done) return;
      reading = true;
      opened
        .readFrame(canvas)
        .then((decoded) => {
          // A frame without a code gives nothing: wait for the next one.
          if (typeof decoded === 'string' && decoded !== '') finish({ kind: 'code', text: decoded });
        })
        .catch(() => {
          // An unreadable frame: the next one may do.
        })
        .finally(() => {
          reading = false;
        });
    }, video);
  })();

  return { result, stop: () => finish({ kind: 'cancelled' }) };
}
