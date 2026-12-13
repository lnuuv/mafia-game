import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TopBar } from '@/components/TopBar';
import { friendCodeSchema } from '@/lib/account';
import { AddFriendPanel } from './AddFriendPanel';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('friends');
  return { title: t('addTitle'), robots: { index: false } };
}

/** Add-friend link (`/f/<friend ID>`), shared as a link or a QR code. */
export default async function AddFriendPage({ params }: PageProps<'/f/[code]'>) {
  const t = await getTranslations('friends');
  const parsed = friendCodeSchema.safeParse((await params).code);
  return (
    <>
      <TopBar back="/" />
      <main className="mx-auto max-w-md px-4 pb-20 pt-6">
        <h1 className="mb-5 font-display text-3xl font-bold gold-text">{t('addTitle')}</h1>
        <AddFriendPanel code={parsed.success ? parsed.data : null} />
      </main>
    </>
  );
}
