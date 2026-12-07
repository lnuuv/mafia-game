import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export default async function NotFound() {
  const t = await getTranslations('errors');
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="font-display text-8xl font-bold gold-text">404</p>
      <h1 className="font-display text-3xl font-bold">{t('notFoundTitle')}</h1>
      <p className="text-muted">{t('notFound')}</p>
      <Link href="/" className="btn btn-gold">
        {t('goHome')}
      </Link>
    </main>
  );
}
