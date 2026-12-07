import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TopBar } from '@/components/TopBar';
import { PrefsForm } from './PrefsForm';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('prefs');
  return { title: t('title') };
}

export default async function SettingsPage() {
  const t = await getTranslations('prefs');
  return (
    <>
      <TopBar back="/" />
      <main className="mx-auto max-w-xl px-4 pb-20 pt-6">
        <h1 className="font-display text-4xl font-bold gold-text">{t('title')}</h1>
        <p className="mb-6 text-sm text-muted">{t('subtitle')}</p>
        <PrefsForm />
      </main>
    </>
  );
}
