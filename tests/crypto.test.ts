import { describe, expect, it } from 'vitest';
import { inviteToken, nameKey, randomCode, randomToken, rejoinCode, safeEqual, sha256Hex } from '@/server/crypto';

const SECRET = 'test-secret-that-is-long-enough-for-hmac-usage';

describe('tokens and codes', () => {
  it('session tokens are long, URL-safe and unique', () => {
    const a = randomToken();
    const b = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it('room codes use the unambiguous alphabet only', () => {
    for (let i = 0; i < 200; i++) expect(randomCode()).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
  });

  it('invite tokens are deterministic per invitation and secret', () => {
    const t1 = inviteToken(SECRET, 'inv-1');
    expect(t1).toBe(inviteToken(SECRET, 'inv-1'));
    expect(t1).not.toBe(inviteToken(SECRET, 'inv-2'));
    expect(t1).not.toBe(inviteToken(`${SECRET}x`, 'inv-1'));
    expect(t1).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('rejoin codes are 6 typeable characters and differ per member', () => {
    const c = rejoinCode(SECRET, 'member-a');
    expect(c).toMatch(/^[A-Z2-9]{6}$/);
    expect(c).toBe(rejoinCode(SECRET, 'member-a'));
    expect(c).not.toBe(rejoinCode(SECRET, 'member-b'));
  });

  it('purposes are domain-separated (an invite token is not a rejoin code)', () => {
    expect(inviteToken(SECRET, 'x').slice(0, 6)).not.toBe(rejoinCode(SECRET, 'x'));
  });

  it('safeEqual compares without throwing on different lengths', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });

  it('sha256Hex hashes to 64 hex characters', () => {
    expect(sha256Hex('x')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('nameKey treats case, width and spacing variants as the same name', () => {
    expect(nameKey('  Sara  Ali ')).toBe(nameKey('sara ali'));
    expect(nameKey('ＳＡＲＡ')).toBe(nameKey('sara'));
    expect(nameKey('سارة')).not.toBe(nameKey('سارا'));
  });
});
