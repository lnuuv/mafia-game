import 'server-only';
import type { FriendEntry, FriendRelation, FriendsView, RoomFriend, RoomInviteView } from '@/lib/account';
import { findProfileByFriendCode, type ProfileRow } from './account';
import { db, dbFail, isUniqueViolation } from './db';
import { ApiError } from './errors';
import { signalUser } from './realtime';
import type { MemberRow, RoomRow } from './repo';

/**
 * Friends: one `friendships` row per pair. It starts as a request
 * (pending, from requester to addressee) and becomes `accepted`.
 * Friends can invite each other into a game room.
 */

interface FriendshipRow {
  requester_id: string;
  addressee_id: string;
  status: 'pending' | 'accepted';
  created_at: string;
  responded_at: string | null;
}

interface PublicProfile {
  id: string;
  username: string;
  friend_code: string;
  channel_id: string;
}

const FRIENDSHIP_COLS = 'requester_id, addressee_id, status, created_at, responded_at';

async function pairRow(a: string, b: string): Promise<FriendshipRow | null> {
  const { data, error } = await db()
    .from('friendships')
    .select(FRIENDSHIP_COLS)
    .or(`and(requester_id.eq.${a},addressee_id.eq.${b}),and(requester_id.eq.${b},addressee_id.eq.${a})`)
    .maybeSingle();
  if (error) dbFail('pairRow', error);
  return (data as FriendshipRow | null) ?? null;
}

function relationOf(meId: string, row: FriendshipRow | null): FriendRelation {
  if (!row) return 'none';
  if (row.status === 'accepted') return 'friend';
  return row.requester_id === meId ? 'outgoing' : 'incoming';
}

async function otherByCode(me: ProfileRow, code: string): Promise<ProfileRow> {
  const other = await findProfileByFriendCode(code);
  if (!other) throw new ApiError('FRIEND_NOT_FOUND', 404);
  if (other.id === me.id) throw new ApiError('CANNOT_ADD_SELF', 400);
  return other;
}

/** What another player is to me, for the "add friend" page. */
export async function lookupFriend(me: ProfileRow, code: string): Promise<{ code: string; username: string; relation: FriendRelation }> {
  const other = await findProfileByFriendCode(code);
  if (!other) throw new ApiError('FRIEND_NOT_FOUND', 404);
  if (other.id === me.id) return { code, username: other.username, relation: 'self' };
  return { code, username: other.username, relation: relationOf(me.id, await pairRow(me.id, other.id)) };
}

async function acceptRow(requesterId: string, addresseeId: string): Promise<void> {
  const { error } = await db()
    .from('friendships')
    .update({ status: 'accepted', responded_at: new Date().toISOString() })
    .eq('requester_id', requesterId)
    .eq('addressee_id', addresseeId)
    .eq('status', 'pending');
  if (error) dbFail('acceptFriend', error);
}

/** Sends a friend request (or accepts theirs, if they already asked). */
export async function requestFriend(me: ProfileRow, code: string): Promise<FriendRelation> {
  const other = await otherByCode(me, code);
  const row = await pairRow(me.id, other.id);
  const relation = relationOf(me.id, row);
  if (relation === 'friend' || relation === 'outgoing') return relation;
  if (relation === 'incoming') {
    await acceptRow(other.id, me.id);
    await signalUser(other.channel_id);
    return 'friend';
  }
  const { error } = await db().from('friendships').insert({ requester_id: me.id, addressee_id: other.id });
  if (error) {
    if (/friend_limit/.test(error.message)) throw new ApiError('FRIEND_LIMIT', 409);
    if (isUniqueViolation(error)) return relationOf(me.id, await pairRow(me.id, other.id)); // they asked at the same moment
    dbFail('requestFriend', error);
  }
  await signalUser(other.channel_id);
  return 'outgoing';
}

export async function acceptFriend(me: ProfileRow, code: string): Promise<FriendRelation> {
  const other = await otherByCode(me, code);
  const relation = relationOf(me.id, await pairRow(me.id, other.id));
  if (relation !== 'incoming') return relation;
  await acceptRow(other.id, me.id);
  await signalUser(other.channel_id);
  return 'friend';
}

/** Declines or cancels a request, or removes a friend. */
export async function removeFriend(me: ProfileRow, code: string): Promise<FriendRelation> {
  const other = await otherByCode(me, code);
  const { error } = await db()
    .from('friendships')
    .delete()
    .or(`and(requester_id.eq.${me.id},addressee_id.eq.${other.id}),and(requester_id.eq.${other.id},addressee_id.eq.${me.id})`);
  if (error) dbFail('removeFriend', error);
  await signalUser(other.channel_id);
  return 'none';
}

export async function listFriends(me: ProfileRow): Promise<FriendsView> {
  const { data, error } = await db()
    .from('friendships')
    .select(
      `${FRIENDSHIP_COLS}, requester:profiles!friendships_requester_id_fkey (username, friend_code), addressee:profiles!friendships_addressee_id_fkey (username, friend_code)`,
    )
    .or(`requester_id.eq.${me.id},addressee_id.eq.${me.id}`)
    .order('created_at', { ascending: false })
    .limit(400);
  if (error) dbFail('listFriends', error);
  type Side = { username: string; friend_code: string } | null;
  const view: FriendsView = { friends: [], incoming: [], outgoing: [] };
  for (const row of (data ?? []) as unknown as (FriendshipRow & { requester: Side; addressee: Side })[]) {
    const mine = row.requester_id === me.id;
    const other = mine ? row.addressee : row.requester;
    if (!other) continue;
    const entry: FriendEntry = { code: other.friend_code, username: other.username, since: row.responded_at ?? row.created_at };
    if (row.status === 'accepted') view.friends.push(entry);
    else if (mine) view.outgoing.push(entry);
    else view.incoming.push(entry);
  }
  view.friends.sort((a, b) => a.username.localeCompare(b.username));
  return view;
}

async function acceptedFriends(meId: string): Promise<PublicProfile[]> {
  const { data, error } = await db()
    .from('friendships')
    .select(
      'requester_id, requester:profiles!friendships_requester_id_fkey (id, username, friend_code, channel_id), addressee:profiles!friendships_addressee_id_fkey (id, username, friend_code, channel_id)',
    )
    .eq('status', 'accepted')
    .or(`requester_id.eq.${meId},addressee_id.eq.${meId}`)
    .limit(400);
  if (error) dbFail('acceptedFriends', error);
  const out: PublicProfile[] = [];
  for (const row of (data ?? []) as unknown as { requester_id: string; requester: PublicProfile | null; addressee: PublicProfile | null }[]) {
    const other = row.requester_id === meId ? row.addressee : row.requester;
    if (other) out.push(other);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Inviting friends into a room
// ---------------------------------------------------------------------------

/** Who may invite friends: the room's host always; other players while the room is open to its code. */
export function canInviteFriends(room: RoomRow, member: MemberRow): boolean {
  if (room.mode === 'single_device' || room.status !== 'lobby' || member.kind === 'local') return false;
  return member.is_host || (room.allow_join_by_code && !room.locked);
}

export async function listRoomFriends(room: RoomRow, me: ProfileRow): Promise<RoomFriend[]> {
  const friends = await acceptedFriends(me.id);
  if (friends.length === 0) return [];
  const ids = friends.map((f) => f.id);
  const [members, invites] = await Promise.all([
    db().from('room_members').select('account_id').eq('room_id', room.id).in('account_id', ids),
    db().from('room_friend_invites').select('to_user').eq('room_id', room.id).in('to_user', ids).gt('expires_at', new Date().toISOString()),
  ]);
  if (members.error) dbFail('listRoomFriends.members', members.error);
  if (invites.error) dbFail('listRoomFriends.invites', invites.error);
  const inRoom = new Set((members.data ?? []).map((m) => m.account_id as string));
  const invited = new Set((invites.data ?? []).map((i) => i.to_user as string));
  return friends
    .map((f) => ({
      code: f.friend_code,
      username: f.username,
      state: inRoom.has(f.id) ? ('in_room' as const) : invited.has(f.id) ? ('invited' as const) : ('none' as const),
    }))
    .sort((a, b) => a.username.localeCompare(b.username));
}

export async function inviteFriendToRoom(room: RoomRow, member: MemberRow, me: ProfileRow, code: string): Promise<void> {
  if (!canInviteFriends(room, member)) throw new ApiError('FORBIDDEN', 403);
  const friend = await otherByCode(me, code);
  if (relationOf(me.id, await pairRow(me.id, friend.id)) !== 'friend') throw new ApiError('NOT_FRIENDS', 403);
  const now = Date.now();
  const { error } = await db()
    .from('room_friend_invites')
    .upsert(
      {
        room_id: room.id,
        from_user: me.id,
        to_user: friend.id,
        created_at: new Date(now).toISOString(),
        expires_at: new Date(now + 3 * 3600 * 1000).toISOString(),
      },
      { onConflict: 'room_id,to_user' },
    );
  if (error) dbFail('inviteFriendToRoom', error);
  await signalUser(friend.channel_id);
}

/** Open invitations to games that can still be joined. */
export async function listMyInvites(me: ProfileRow): Promise<RoomInviteView[]> {
  const { data, error } = await db()
    .from('room_friend_invites')
    .select('id, created_at, room:rooms (code, name, status, locked, mode), sender:profiles!room_friend_invites_from_user_fkey (username)')
    .eq('to_user', me.id)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) dbFail('listMyInvites', error);
  type Row = {
    id: string;
    created_at: string;
    room: { code: string; name: string; status: string; locked: boolean; mode: string } | null;
    sender: { username: string } | null;
  };
  return ((data ?? []) as unknown as Row[])
    .filter((r) => r.room && r.sender && r.room.status === 'lobby' && r.room.mode !== 'single_device')
    .map((r) => ({ id: r.id, from: r.sender!.username, room: { code: r.room!.code, name: r.room!.name }, createdAt: r.created_at }));
}

export async function findMyInvite(me: ProfileRow, id: string): Promise<{ id: string; room_id: string } | null> {
  const { data, error } = await db()
    .from('room_friend_invites')
    .select('id, room_id')
    .eq('id', id)
    .eq('to_user', me.id)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) dbFail('findMyInvite', error);
  return data ?? null;
}

/** True when a friend invited this account into the room (lets it in without the code). */
export async function hasRoomInvite(roomId: string, accountId: string): Promise<boolean> {
  const { data, error } = await db()
    .from('room_friend_invites')
    .select('id')
    .eq('room_id', roomId)
    .eq('to_user', accountId)
    .gt('expires_at', new Date().toISOString())
    .limit(1);
  if (error) dbFail('hasRoomInvite', error);
  return (data ?? []).length > 0;
}

export async function deleteRoomInvite(roomId: string, accountId: string): Promise<void> {
  const { error } = await db().from('room_friend_invites').delete().eq('room_id', roomId).eq('to_user', accountId);
  if (error) console.warn('[friends] deleteRoomInvite failed', error.message);
}

export async function declineInvite(me: ProfileRow, id: string): Promise<void> {
  const { error } = await db().from('room_friend_invites').delete().eq('id', id).eq('to_user', me.id);
  if (error) dbFail('declineInvite', error);
}
