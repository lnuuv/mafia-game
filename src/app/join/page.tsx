import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TopBar } from '@/components/TopBar';
import { JoinCodeForm } from './JoinCodeForm';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('join');
  return { title: t('title') };
}

export default async function JoinPage({ searchParams }: PageProps<'/join'>) {
  const t = await getTranslations('join');
  const sp = await searchParams;
  const initial = typeof sp.code === 'string' ? sp.code : '';
  return (
    <>
      <TopBar back="/" />
      <main className="mx-auto max-w-md px-4 pb-16 pt-6">
        <h1 className="mb-6 font-display text-3xl font-bold gold-text">{t('title')}</h1>
        <JoinCodeForm initialCode={initial} />
      </main>
    </>
  );
}
