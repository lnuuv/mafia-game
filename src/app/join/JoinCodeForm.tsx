'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { api, errorCode } from '@/client/api';
import { getNative, scanFailure } from '@/client/native';
import { QrScanner } from '@/components/QrScanner';
import { ErrorNote, Modal, Spinner } from '@/components/ui';
import { parseScanned } from '@/lib/scan';
import { CameraIcon } from '@/components/icons';

const CODE_RE = /^[A-Z2-9]{6}$/;

export function JoinCodeForm({ initialCode }: { initialCode: string }) {
  const t = useTranslations('join');
  const router = useRouter();
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const go = useCallback(
    async (value: string) => {
      const c = value.trim().toUpperCase();
      if (!CODE_RE.test(c)) {
        setError('ROOM_NOT_FOUND');
        return;
      }
      setBusy(true);
      setError(null);
      try {
        await api(`/api/rooms/${c}`);
        router.push(`/room/${c}`);
      } catch (err) {
        setError(errorCode(err));
        setBusy(false);
      }
    },
    [router],
  );

  const onScan = useCallback(
    (text: string) => {
      setScanning(false);
      const parsed = parseScanned(text, window.location.origin);
      if (!parsed) {
        setScanError(t('invalidQr'));
        return;
      }
      setScanError(null);
      if (parsed.invite) router.push(`/j/${parsed.invite}`);
      else if (parsed.friend) router.push(`/f/${parsed.friend}`);
      else if (parsed.code) {
        setCode(parsed.code);
        void go(parsed.code);
      }
    },
    [go, router, t],
  );

  const startScan = useCallback(async () => {
    setScanError(null);
    const native = getNative();
    if (!native) {
      setScanning(true);
      return;
    }
    // Android app: the native camera scanner (the WebView's camera is slower and has no torch).
    if (!native.capabilities.scanner) {
      setScanError(t('noCamera'));
      return;
    }
    try {
      const text = await native.scanQr();
      if (text) onScan(text);
    } catch (err) {
      const reason = scanFailure(err);
      if (reason === 'busy') return;
      setScanError(reason === 'permission_denied' ? t('cameraDenied') : t('noCamera'));
    }
  }, [onScan, t]);

  return (
    <div className="space-y-5">
      <form
        className="panel space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void go(code);
        }}
      >
        <div>
          <label htmlFor="code" className="label">
            {t('code')}
          </label>
          <input
            id="code"
            className="input text-center font-mono text-3xl tracking-[0.4em] uppercase"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={6}
            placeholder={t('codePlaceholder')}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            dir="ltr"
          />
        </div>
        <ErrorNote code={error} />
        <button type="submit" className="btn btn-gold w-full" disabled={busy || code.length !== 6}>
          {busy && <Spinner />}
          {t('find')}
        </button>
      </form>
      <button type="button" className="btn btn-outline w-full" onClick={() => void startScan()}>
        <CameraIcon /> {t('scan')}
      </button>
      {scanError && (
        <p role="alert" className="text-center text-sm text-blood-light">
          {scanError}
        </p>
      )}
      <Modal open={scanning} onClose={() => setScanning(false)}>
        {scanning && <QrScanner onResult={onScan} onClose={() => setScanning(false)} />}
      </Modal>
    </div>
  );
}
