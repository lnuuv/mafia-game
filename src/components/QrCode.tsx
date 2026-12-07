'use client';

import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

/** Renders a QR code locally (no third-party service sees the invite link). */
export function QrCode({ value, size = 220, label }: { value: string; size?: number; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0e0c10', light: '#f3e9d2' },
    })
      .then((url) => !cancelled && setSrc(url))
      .catch(() => !cancelled && setSrc(null));
    return () => {
      cancelled = true;
    };
  }, [value, size]);
  return (
    <div className="rounded-2xl bg-ink p-2 shadow-[0_0_0_1px_rgb(212_175_55/0.6),0_20px_50px_-20px_rgb(212_175_55/0.5)]" style={{ width: size + 16 }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} width={size} height={size} alt={label} className="block rounded-lg" />
      ) : (
        <div style={{ width: size, height: size }} className="animate-pulse rounded-lg bg-black/10" />
      )}
    </div>
  );
}
