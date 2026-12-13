'use client';

import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Browser realtime connection. It only listens for payload-free "sync"
 * pings on the room's random channel; the actual data is always fetched
 * from the authenticated API. The publishable key cannot read any table
 * (Row Level Security allows only the server).
 */
let client: SupabaseClient | null = null;

function getClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  client ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 5 } },
  });
  return client;
}

export function subscribeRoom(
  channelId: string,
  onSync: () => void,
  onStatus: (connected: boolean) => void,
): () => void {
  const sb = getClient();
  if (!sb) {
    onStatus(false);
    return () => {};
  }
  const channel: RealtimeChannel = sb
    .channel(`room-${channelId}`, { config: { broadcast: { self: false } } })
    .on('broadcast', { event: 'sync' }, () => onSync())
    .subscribe((status) => onStatus(status === 'SUBSCRIBED'));
  return () => {
    void sb.removeChannel(channel);
  };
}

/** Listens for pings on a signed-in player's own channel (friend requests, game invitations). */
export function subscribeUser(channelId: string, onSync: () => void): () => void {
  const sb = getClient();
  if (!sb) return () => {};
  const channel: RealtimeChannel = sb
    .channel(`user-${channelId}`, { config: { broadcast: { self: false } } })
    .on('broadcast', { event: 'sync' }, () => onSync())
    .subscribe();
  return () => {
    void sb.removeChannel(channel);
  };
}
