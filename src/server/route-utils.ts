import 'server-only';
import { roomCodeSchema } from '@/lib/schemas';
import { ApiError } from './errors';

/** Validates the `[code]` route segment. */
export async function codeParam(params: Promise<{ code: string }>): Promise<string> {
  const { code } = await params;
  const parsed = roomCodeSchema.safeParse(code);
  if (!parsed.success) throw new ApiError('ROOM_NOT_FOUND', 404);
  return parsed.data;
}
