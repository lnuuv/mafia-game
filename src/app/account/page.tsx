import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TopBar } from '@/components/TopBar';
import { AccountPanel } from './AccountPanel';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('title') };
}

export default async function AccountPage({ searchParams }: PageProps<'/account'>) {
  const sp = await searchParams;
  const next = typeof sp.next === 'string' ? sp.next : undefined;
  const mode = sp.mode === 'signup' ? 'signup' : 'signin';
  return (
    <>
      <TopBar back="/" />
      <main className="mx-auto max-w-md px-4 pb-20 pt-6">
        <AccountPanel next={next} initialMode={mode} />
      </main>
    </>
  );
}
