import { buildAssetLinks } from '@/lib/assetlinks';

/** Android App Links verification. See src/lib/assetlinks.ts and docs/ANDROID.md. */
export function GET() {
  const statements = buildAssetLinks({
    release: process.env.ANDROID_CERT_SHA256,
    debug: process.env.ANDROID_DEBUG_CERT_SHA256,
  });
  return Response.json(statements, {
    headers: { 'Cache-Control': 'public, max-age=3600' },
  });
}
