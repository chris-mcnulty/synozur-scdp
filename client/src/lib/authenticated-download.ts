import { getSessionId } from "@/lib/queryClient";

/**
 * Parse a filename from an HTTP Content-Disposition header.
 * Supports RFC 5987 `filename*=UTF-8''...` as well as standard `filename="..."`
 * and unquoted `filename=...`.
 */
export function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const starMatch = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;]+)/i.exec(header);
  if (starMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(starMatch[1].trim().replace(/^["']|["']$/g, ''));
      if (decoded) return decoded;
    } catch {
      // fall through to plain filename
    }
  }
  const plainMatch = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\s]+)/i.exec(header);
  const raw = plainMatch?.[1] ?? plainMatch?.[2];
  return raw ? raw.trim() : null;
}

async function extractErrorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json') && text) {
    try {
      const parsed = JSON.parse(text);
      if (parsed?.message) return String(parsed.message);
      if (parsed?.error) return String(parsed.error);
    } catch {
      // fall through
    }
  }
  return text || res.statusText || `Request failed (${res.status})`;
}

function authHeaders(): Record<string, string> {
  const sid = getSessionId();
  return sid ? { 'x-session-id': sid } : {};
}

/**
 * Fetch a file from an authenticated API endpoint and trigger a browser download,
 * preserving the server-supplied filename and extension from Content-Disposition.
 */
export async function downloadAuthenticatedFile(
  url: string,
  fallbackFilename: string,
): Promise<{ filename: string }> {
  const res = await fetch(url, {
    headers: authHeaders(),
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }
  const filename = parseContentDispositionFilename(res.headers.get('Content-Disposition')) || fallbackFilename;
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Revoke asynchronously so Safari/Firefox finish reading the blob URL
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  return { filename };
}

/**
 * Fetch an HTML document from an authenticated API endpoint and open it in a new
 * browser tab via an object Blob URL so the session header is sent properly.
 */
export async function openAuthenticatedHtmlPreview(url: string): Promise<void> {
  const res = await fetch(url, {
    headers: authHeaders(),
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }
  const html = await res.text();
  const blob = new Blob([html], { type: 'text/html; charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const win = window.open(objectUrl, '_blank', 'noopener,noreferrer');
  if (!win) {
    URL.revokeObjectURL(objectUrl);
    throw new Error('Pop-up was blocked by your browser. Please allow pop-ups for this site or use Download PDF.');
  }
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}
