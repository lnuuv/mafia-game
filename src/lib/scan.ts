const CODE_RE = /^[A-Z2-9]{6}$/;
const FRIEND_RE = /^[A-Z2-9]{8}$/;

/**
 * Accepts a room URL, an invite URL, an add-friend URL, or a bare room code or
 * friend ID (from a QR scan or paste). Links to other sites are rejected so a
 * malicious QR code cannot redirect players.
 */
export function parseScanned(text: string, origin: string): { code?: string; invite?: string; friend?: string } | null {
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
    const friend = url.pathname.match(/^\/f\/([A-Za-z2-9]{8})\/?$/)?.[1]?.toUpperCase();
    if (friend && FRIEND_RE.test(friend)) return { friend };
    const room = url.pathname.match(/^\/room\/([A-Za-z2-9]{6})\/?$/)?.[1]?.toUpperCase();
    if (room && CODE_RE.test(room)) return { code: room };
    const code = url.searchParams.get('code')?.trim().toUpperCase();
    if (code && CODE_RE.test(code)) return { code };
    return null;
  }
  const code = trimmed.toUpperCase().replace(/[\s-]/g, '');
  if (CODE_RE.test(code)) return { code };
  if (FRIEND_RE.test(code)) return { friend: code };
  return null;
}
