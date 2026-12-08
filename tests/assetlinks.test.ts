import { describe, expect, it } from 'vitest';
import { ANDROID_DEBUG_PACKAGE, ANDROID_PACKAGE, buildAssetLinks, parseFingerprints } from '@/lib/assetlinks';

const A = Array.from({ length: 32 }, (_, i) => (i * 7).toString(16).padStart(2, '0').slice(-2)).join(':');
const B = Array.from({ length: 32 }, () => 'AB').join(':');

describe('asset links', () => {
  it('is empty until fingerprints are configured', () => {
    expect(buildAssetLinks({})).toEqual([]);
    expect(buildAssetLinks({ release: '', debug: '  ' })).toEqual([]);
  });

  it('normalises, de-duplicates and validates fingerprints', () => {
    expect(parseFingerprints(` ${A.toLowerCase()} , ${A}, ${B}`)).toEqual([A.toUpperCase(), B]);
    expect(parseFingerprints('AB:CD, not-a-fingerprint, ' + B + ':00')).toEqual([]);
  });

  it('lists the release and debug packages separately', () => {
    const links = buildAssetLinks({ release: B, debug: A });
    expect(links).toHaveLength(2);
    expect(links[0]).toEqual({
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: [B] },
    });
    expect(links[1].target.package_name).toBe(ANDROID_DEBUG_PACKAGE);
    expect(links[1].target.sha256_cert_fingerprints).toEqual([A.toUpperCase()]);
  });
});
