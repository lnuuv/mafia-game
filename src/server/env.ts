import 'server-only';
import { ApiError } from './errors';

/** Server configuration, read lazily so builds never require secrets. */
export function serverEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serverKey = process.env.MAFIA_SERVER_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || undefined;
  if (!url || !publishableKey || (!serverKey && !serviceRoleKey)) {
    throw new ApiError('NOT_CONFIGURED', 503, { missing: ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'MAFIA_SERVER_KEY'] });
  }
  return {
    url,
    publishableKey,
    serverKey: serverKey ?? '',
    serviceRoleKey,
    /** Secret used to derive invitation and rejoin codes (HMAC). */
    signingSecret: serverKey || serviceRoleKey || '',
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || undefined,
  };
}

export function ttsEnv() {
  const provider = (process.env.TTS_PROVIDER || 'none').toLowerCase();
  return {
    provider: (['openai', 'elevenlabs', 'google'].includes(provider) ? provider : 'none') as 'none' | 'openai' | 'elevenlabs' | 'google',
    apiKey: process.env.TTS_API_KEY || '',
    voice: process.env.TTS_VOICE || '',
    model: process.env.TTS_MODEL || '',
  };
}
