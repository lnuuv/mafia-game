import { describe, expect, it } from 'vitest';
import { parseScanned } from '@/lib/scan';

const ORIGIN = 'https://mafia.example.app';

describe('QR / link parsing', () => {
  it('reads invite links from this site', () => {
    expect(parseScanned(`${ORIGIN}/j/AbCdEfGhIjKlMnOpQrSt12`, ORIGIN)).toEqual({ invite: 'AbCdEfGhIjKlMnOpQrSt12' });
  });

  it('reads room links and join links', () => {
    expect(parseScanned(`${ORIGIN}/room/K7MP2Q`, ORIGIN)).toEqual({ code: 'K7MP2Q' });
    expect(parseScanned(`${ORIGIN}/join?code=k7mp2q`, ORIGIN)).toEqual({ code: 'K7MP2Q' });
  });

  it('reads a bare code', () => {
    expect(parseScanned(' k7mp2q ', ORIGIN)).toEqual({ code: 'K7MP2Q' });
  });

  it('ignores links to other sites', () => {
    expect(parseScanned('https://evil.example/j/AbCdEfGhIjKlMnOpQrSt12', ORIGIN)).toBeNull();
    expect(parseScanned('javascript:alert(1)', ORIGIN)).toBeNull();
  });

  it('ignores junk', () => {
    expect(parseScanned('hello world', ORIGIN)).toBeNull();
    expect(parseScanned(`${ORIGIN}/settings`, ORIGIN)).toBeNull();
  });
});
