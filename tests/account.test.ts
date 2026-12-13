import { describe, expect, it } from 'vitest';
import {
  emailSchema,
  formatFriendCode,
  friendCodeSchema,
  passwordSchema,
  resetCodeSchema,
  safeNext,
  signUpSchema,
  usernameKey,
  usernameSchema,
} from '@/lib/account';
import { parseScanned } from '@/lib/scan';

const ORIGIN = 'https://mafia.example';

describe('usernames', () => {
  it('accepts Arabic and Latin names with digits, _ . - and single spaces', () => {
    expect(usernameSchema.parse('أسامة')).toBe('أسامة');
    expect(usernameSchema.parse('  Osama_99  ')).toBe('Osama_99');
    expect(usernameSchema.parse('أبو   أحمد')).toBe('أبو أحمد');
    expect(usernameSchema.parse('lay.la-7')).toBe('lay.la-7');
  });

  it('rejects names that are too short, too long or start with a symbol', () => {
    expect(usernameSchema.safeParse('ab').success).toBe(false);
    expect(usernameSchema.safeParse('a'.repeat(21)).success).toBe(false);
    expect(usernameSchema.safeParse('_osama').success).toBe(false);
    expect(usernameSchema.safeParse('os@ma').success).toBe(false);
    expect(usernameSchema.safeParse('<b>x</b>').success).toBe(false);
    expect(usernameSchema.safeParse('ali\u200Bhasan').data).toBe('alihasan'); // invisible characters are dropped
  });

  it('treats case, spacing, short vowels and tatweel as the same name', () => {
    expect(usernameKey('Osama')).toBe(usernameKey('OSAMA'));
    expect(usernameKey('أبو  أحمد')).toBe(usernameKey('أبو أحمد'));
    expect(usernameKey('مُحَمَّد')).toBe(usernameKey('محمد'));
    expect(usernameKey('محـــمد')).toBe(usernameKey('محمد'));
    expect(usernameKey('Ｏｓａｍａ')).toBe(usernameKey('osama'));
    expect(usernameKey('ليلى')).not.toBe(usernameKey('ليلي'));
  });
});

describe('sign-up fields', () => {
  it('normalises emails and checks passwords', () => {
    expect(emailSchema.parse('  Osama@Example.COM ')).toBe('osama@example.com');
    expect(emailSchema.safeParse('not-an-email').success).toBe(false);
    expect(passwordSchema.safeParse('short').success).toBe(false);
    expect(passwordSchema.safeParse('long enough').success).toBe(true);
    expect(passwordSchema.safeParse('        ').success).toBe(false);
    // bcrypt only reads 72 bytes: longer passwords are refused instead of cut.
    expect(passwordSchema.safeParse('x'.repeat(72)).success).toBe(true);
    expect(passwordSchema.safeParse('ح'.repeat(37)).success).toBe(false);
  });

  it('validates a whole sign-up', () => {
    const ok = signUpSchema.safeParse({ email: 'a@b.co', password: 'password1', username: 'ليلى', fullName: ' Layla ', age: 19 });
    expect(ok.success && ok.data.fullName).toBe('Layla');
    expect(ok.success && ok.data.language).toBe('ar');
    expect(signUpSchema.safeParse({ email: 'a@b.co', password: 'password1', username: 'ليلى', fullName: 'L', age: 3 }).success).toBe(false);
    expect(signUpSchema.safeParse({ email: 'a@b.co', password: 'password1', username: 'ليلى', fullName: 'L', age: 20.5 }).success).toBe(false);
  });

  it('accepts reset codes with spaces but only digits', () => {
    expect(resetCodeSchema.parse('123 456')).toBe('123456');
    expect(resetCodeSchema.safeParse('12345').success).toBe(false);
    expect(resetCodeSchema.safeParse('12a456').success).toBe(false);
  });
});

describe('friend IDs', () => {
  it('accepts typed IDs with a dash or lower case', () => {
    expect(friendCodeSchema.parse('abcd-2345')).toBe('ABCD2345');
    expect(friendCodeSchema.safeParse('ABCD-0345').success).toBe(false); // 0 is not in the alphabet
    expect(friendCodeSchema.safeParse('ABC2345').success).toBe(false);
    expect(formatFriendCode('ABCD2345')).toBe('ABCD-2345');
  });

  it('reads add-friend links and bare IDs from QR codes, only from this site', () => {
    expect(parseScanned(`${ORIGIN}/f/abcd2345`, ORIGIN)).toEqual({ friend: 'ABCD2345' });
    expect(parseScanned('ABCD-2345', ORIGIN)).toEqual({ friend: 'ABCD2345' });
    expect(parseScanned('https://evil.example/f/ABCD2345', ORIGIN)).toBeNull();
    expect(parseScanned(`${ORIGIN}/f/ABCD234`, ORIGIN)).toBeNull();
    // Room codes still win for 6 characters.
    expect(parseScanned('K7MP2Q', ORIGIN)).toEqual({ code: 'K7MP2Q' });
  });
});

describe('redirect after sign-in', () => {
  it('allows only paths on this site', () => {
    expect(safeNext('/f/ABCD2345')).toBe('/f/ABCD2345');
    expect(safeNext('//evil.example')).toBeNull();
    expect(safeNext('/\\evil.example')).toBeNull();
    expect(safeNext('https://evil.example')).toBeNull();
    expect(safeNext(undefined)).toBeNull();
  });
});
