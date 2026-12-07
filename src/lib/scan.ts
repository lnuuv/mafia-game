const CODE_RE = /^[A-Z2-9]{6}$/;

/**
 * Accepts a room URL, an invite URL or a bare code (from a QR scan or paste).
 * Links to other sites are rejected so a malicious QR code cannot redirect players.
 */
export function parseScanned(text: string, origin: string): { code?: string; invite?: string } | null {
  const trimmed = text.trim();
  let url: URL | null = null;
  try {
    url = new URL(trimmed);
  } catch {
    url = null;
  }
  if (url) {
    if (url.origin !== origin) return null;
    const invite = url.pathname.match(/^\/j\/([A-Za-z0-9_-]{16,64})\/?$/)?.[1];
    if (invite) return { invite };
    const room = url.pathname.match(/^\/room\/([A-Za-z2-9]{6})\/?$/)?.[1]?.toUpperCase();
    if (room && CODE_RE.test(room)) return { code: room };
    const code = url.searchParams.get('code')?.trim().toUpperCase();
    if (code && CODE_RE.test(code)) return { code };
    return null;
  }
  const code = trimmed.toUpperCase();
  return CODE_RE.test(code) ? { code } : null;
}
