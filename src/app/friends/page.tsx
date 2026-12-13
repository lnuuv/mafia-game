import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TopBar } from '@/components/TopBar';
import { FriendsPanel } from './FriendsPanel';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('friends');
  return { title: t('title') };
}

export default async function FriendsPage() {
  const t = await getTranslations('friends');
  return (
    <>
      <TopBar back="/" />
      <main className="mx-auto max-w-md px-4 pb-20 pt-6">
        <h1 className="mb-5 font-display text-4xl font-bold gold-text">{t('title')}</h1>
        <FriendsPanel />
      </main>
    </>
  );
}
