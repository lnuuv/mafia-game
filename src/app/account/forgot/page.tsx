import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TopBar } from '@/components/TopBar';
import { ForgotForm } from './ForgotForm';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('forgot');
  return { title: t('title') };
}

export default async function ForgotPage({ searchParams }: PageProps<'/account/forgot'>) {
  const t = await getTranslations('forgot');
  const sp = await searchParams;
  const email = typeof sp.email === 'string' ? sp.email.slice(0, 254) : '';
  const next = typeof sp.next === 'string' ? sp.next : undefined;
  return (
    <>
      <TopBar back="/account" />
      <main className="mx-auto max-w-md space-y-5 px-4 pb-20 pt-6">
        <h1 className="font-display text-3xl font-bold gold-text">{t('title')}</h1>
        <ForgotForm initialEmail={email} next={next} />
      </main>
    </>
  );
}
