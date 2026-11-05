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
