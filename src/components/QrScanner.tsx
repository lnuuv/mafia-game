'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

/**
 * Camera QR scanner. Uses the native BarcodeDetector when available and the
 * jsQR library otherwise. Everything runs on the device.
 */
export function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const t = useTranslations('join');
  const tc = useTranslations('common');
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(t('noCamera'));
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      } catch (err) {
        setError((err as DOMException)?.name === 'NotAllowedError' ? t('cameraDenied') : t('noCamera'));
        return;
      }
      const video = videoRef.current;
      if (!video || stopped) return;
      video.srcObject = stream;
      await video.play().catch(() => undefined);

      const Native = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
      const detector = Native ? new Native({ formats: ['qr_code'] }) : null;
      const jsQR = detector ? null : (await import('jsqr')).default;

      const tick = async () => {
        if (stopped || !video.videoWidth) {
          raf = requestAnimationFrame(tick);
          return;
        }
        try {
          if (detector) {
            const codes = await detector.detect(video);
            if (codes[0]?.rawValue) return onResult(codes[0].rawValue);
          } else if (jsQR && ctx) {
            const w = Math.min(640, video.videoWidth);
            const h = Math.round((video.videoHeight / video.videoWidth) * w);
            canvas.width = w;
            canvas.height = h;
            ctx.drawImage(video, 0, 0, w, h);
            const img = ctx.getImageData(0, 0, w, h);
            const code = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
            if (code?.data) return onResult(code.data);
          }
        } catch {
          /* keep scanning */
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    void start();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [onResult, t]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{t('scanHint')}</p>
      {error ? (
        <p role="alert" className="rounded-xl border border-blood/40 bg-blood/10 p-3 text-blood-light">
          {error}
        </p>
      ) : (
        <div className="relative overflow-hidden rounded-2xl border border-gold/40 bg-black">
          <video ref={videoRef} playsInline muted className="aspect-square w-full object-cover" />
          <div className="pointer-events-none absolute inset-[14%] rounded-xl border-2 border-gold/70 shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]" />
        </div>
      )}
      <button type="button" className="btn btn-ghost w-full" onClick={onClose}>
        {tc('close')}
      </button>
    </div>
  );
}
