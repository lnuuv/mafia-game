/**
 * Digital Asset Links for the Android app (served at /.well-known/assetlinks.json).
 *
 * Android checks this file to verify that https://<site>/j/…, /room/… and /join
 * links may open directly in the app instead of the browser ("App Links").
 * The entries list SHA-256 fingerprints of the certificates that sign the app,
 * which are public values (not secrets). They come from optional environment
 * variables, comma-separated so a key rotation can list old and new:
 *
 *   ANDROID_CERT_SHA256        release signing certificate(s) → com.lnuuv.mafia
 *   ANDROID_DEBUG_CERT_SHA256  debug certificate(s)           → com.lnuuv.mafia.debug
 *
 * Unset (the default), the file is an empty list and links simply open in the browser.
 */

export const ANDROID_PACKAGE = 'com.lnuuv.mafia';
export const ANDROID_DEBUG_PACKAGE = `${ANDROID_PACKAGE}.debug`;

const FINGERPRINT_RE = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export interface AssetLinkStatement {
  relation: string[];
  target: { namespace: 'android_app'; package_name: string; sha256_cert_fingerprints: string[] };
}

/** Parses a comma-separated list of SHA-256 fingerprints, ignoring anything malformed. */
export function parseFingerprints(value: string | undefined): string[] {
  if (!value) return [];
  const out = value
    .split(',')
    .map((f) => f.trim().toUpperCase())
    .filter((f) => FINGERPRINT_RE.test(f));
  return [...new Set(out)];
}

export function buildAssetLinks(env: { release?: string; debug?: string }): AssetLinkStatement[] {
  const entries: [string, string[]][] = [
    [ANDROID_PACKAGE, parseFingerprints(env.release)],
    [ANDROID_DEBUG_PACKAGE, parseFingerprints(env.debug)],
  ];
  return entries
    .filter(([, fingerprints]) => fingerprints.length > 0)
    .map(([pkg, fingerprints]) => ({
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: fingerprints },
    }));
}
