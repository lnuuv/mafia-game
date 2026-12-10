'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { AlertIcon } from '@/components/icons';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('errors');
  const tc = useTranslations('common');
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <AlertIcon className="text-6xl text-gold" />
      <h1 className="font-display text-3xl font-bold gold-text">{t('title')}</h1>
      <p className="text-muted">{t('SERVER_ERROR')}</p>
      <div className="flex gap-2">
        <button type="button" className="btn btn-gold" onClick={reset}>
          {tc('retry')}
        </button>
        <Link href="/" className="btn btn-ghost">
          {t('goHome')}
        </Link>
      </div>
    </main>
  );
}
