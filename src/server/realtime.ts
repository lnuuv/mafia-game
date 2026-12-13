import 'server-only';
import { serverEnv } from './env';

/**
 * Real-time transport abstraction (server side).
 *
 * The server never pushes game data over the realtime channel. It only
 * broadcasts a tiny "something changed" signal; every client then fetches
 * its own authorised view over HTTPS. This keeps secrets out of the
 * broadcast medium entirely and makes the transport easy to replace.
 */
export interface RealtimePublisher {
  publish(topic: string, event: string, payload: Record<string, unknown>): Promise<void>;
}

class SupabaseBroadcastPublisher implements RealtimePublisher {
  async publish(topic: string, event: string, payload: Record<string, unknown>): Promise<void> {
    const env = serverEnv();
    try {
      const res = await fetch(`${env.url}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: { apikey: env.publishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ topic, event, payload, private: false }] }),
        cache: 'no-store',
      });
      if (!res.ok) console.warn('[realtime] broadcast failed', res.status, await res.text().catch(() => ''));
    } catch (err) {
      // Clients also poll, so a lost signal only delays an update.
      console.warn('[realtime] broadcast error', err);
    }
  }
}

let publisher: RealtimePublisher = new SupabaseBroadcastPublisher();

export function setRealtimePublisher(p: RealtimePublisher): void {
  publisher = p;
}

export function roomTopic(channelId: string): string {
  return `room-${channelId}`;
}

export async function signalRoom(channelId: string, version: string): Promise<void> {
  await publisher.publish(roomTopic(channelId), 'sync', { v: version });
}

export function userTopic(channelId: string): string {
  return `user-${channelId}`;
}

/** Pings a signed-in player's devices (friend requests and game invitations changed). */
export async function signalUser(channelId: string): Promise<void> {
  await publisher.publish(userTopic(channelId), 'sync', { v: Date.now().toString(36) });
}
