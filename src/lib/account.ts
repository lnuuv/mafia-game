import { z } from 'zod';
import { languageSchema } from './schemas';

/**
 * Account rules shared by the forms and the API: what a username, password,
 * age and friend ID may look like. The server repeats every check.
 */

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const PASSWORD_MIN = 8;
/** bcrypt (used by Supabase Auth) reads at most 72 bytes of a password. */
export const PASSWORD_MAX_BYTES = 72;
export const AGE_MIN = 6;
export const AGE_MAX = 120;

const clean = (s: string) => s.normalize('NFC').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim();

/** Letters (any script), digits, and _ . - or single spaces between words. */
const USERNAME_RE = /^[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}_.\- ]*$/u;

export const usernameSchema = z
  .string()
  .transform(clean)
  .pipe(z.string().min(USERNAME_MIN).max(USERNAME_MAX).regex(USERNAME_RE));

/**
 * Key that decides whether two usernames are "the same": ignores case,
 * spacing, Arabic short vowels and the tatweel, and full-width forms.
 */
export function usernameKey(username: string): string {
  return username
    .normalize('NFKC')
    .replace(/[ً-ٰٟـ]/g, '')
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export const emailSchema = z
  .string()
  .transform((s) => s.trim().toLowerCase())
  .pipe(z.email().max(254));

const byteLength = (s: string) => new TextEncoder().encode(s).length;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN)
  .refine((s) => byteLength(s) <= PASSWORD_MAX_BYTES, { message: 'too_long' })
  .refine((s) => s.trim().length > 0, { message: 'blank' });

export const fullNameSchema = z.string().transform(clean).pipe(z.string().min(1).max(60));

export const ageSchema = z.number().int().min(AGE_MIN).max(AGE_MAX);

/** Friend IDs: 8 characters without look-alikes (no 0/O/1/I/L). Accepts "ABCD-2345". */
export const FRIEND_CODE_RE = /^[A-Z2-9]{8}$/;
export const friendCodeSchema = z
  .string()
  .transform((s) => s.toUpperCase().replace(/[\s-]/g, ''))
  .pipe(z.string().regex(FRIEND_CODE_RE));

export function formatFriendCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** Password reset code from the email (Supabase sends 6 digits by default). */
export const resetCodeSchema = z
  .string()
  .transform((s) => s.replace(/\s/g, ''))
  .pipe(z.string().regex(/^\d{6,10}$/));

export const signUpSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  username: usernameSchema,
  fullName: fullNameSchema,
  age: ageSchema,
  language: languageSchema.default('ar'),
});

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
});

export const forgotSchema = z.object({ email: emailSchema });

export const resetSchema = z.object({
  email: emailSchema,
  code: resetCodeSchema,
  password: passwordSchema,
});

export const updateProfileSchema = z
  .object({
    username: usernameSchema.optional(),
    fullName: fullNameSchema.optional(),
    age: ageSchema.optional(),
  })
  .refine((v) => v.username !== undefined || v.fullName !== undefined || v.age !== undefined);

export const deleteAccountSchema = z.object({ password: z.string().min(1).max(200) });

export const friendActionSchema = z.object({
  action: z.enum(['request', 'accept', 'remove']),
  code: friendCodeSchema,
});

export const roomInviteSchema = z.object({ friend: friendCodeSchema });

export const inviteAnswerSchema = z.object({
  id: z.uuid(),
  action: z.enum(['accept', 'decline']),
  language: languageSchema.default('ar'),
});

// ---------------------------------------------------------------------------
// API payloads
// ---------------------------------------------------------------------------

export interface AccountView {
  username: string;
  fullName: string;
  age: number;
  email: string;
  friendCode: string;
  /** Random realtime channel that pings this account (friend requests, invitations). */
  channel: string;
}

export type FriendRelation = 'self' | 'friend' | 'incoming' | 'outgoing' | 'none';

export interface FriendEntry {
  code: string;
  username: string;
  since: string;
}

export interface FriendsView {
  friends: FriendEntry[];
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
}

export interface RoomFriend {
  code: string;
  username: string;
  state: 'in_room' | 'invited' | 'none';
}

export interface RoomInviteView {
  id: string;
  from: string;
  room: { code: string; name: string };
  createdAt: string;
}

/** Only same-site paths are allowed after signing in (no open redirects). */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  return next.length <= 200 ? next : null;
}
