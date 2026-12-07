import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TopBar } from '@/components/TopBar';
import { CreateRoomForm } from './CreateRoomForm';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('create');
  return { title: t('title') };
}

export default async function CreatePage() {
  const t = await getTranslations('create');
  return (
    <>
      <TopBar back="/" />
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6">
        <h1 className="mb-6 font-display text-3xl font-bold gold-text">{t('title')}</h1>
        <CreateRoomForm />
      </main>
    </>
  );
}
