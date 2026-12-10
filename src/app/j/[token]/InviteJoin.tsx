'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { api } from '@/client/api';
import { JoinPanel } from '@/components/JoinPanel';
import { FullScreenLoader } from '@/components/ui';
import { MailIcon } from '@/components/icons';

/** Resolves an invitation link, then shows the join form for its room. */
export function InviteJoin({ token }: { token: string }) {
  const t = useTranslations('invite');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const router = useRouter();
  const [code, setCode] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    api<{ code: string }>(`/api/invite/${encodeURIComponent(token)}`)
      .then(async (r) => {
        // Already a member of this room? Go straight in.
        const preview = await api<{ isMember: boolean }>(`/api/rooms/${r.code}`).catch(() => ({ isMember: false }));
        if (preview.isMember) router.replace(`/room/${r.code}`);
        else setCode(r.code);
      })
      .catch(() => setInvalid(true));
  }, [token, router]);

  if (invalid) {
    return (
      <main className="mx-auto flex min-h-[70dvh] max-w-md flex-col items-center justify-center gap-5 px-4 text-center">
        <MailIcon className="text-5xl text-gold" />
        <p className="text-lg">{t('invalid')}</p>
        <Link href="/join" className="btn btn-gold">
          {te('goHome')}
        </Link>
      </main>
    );
  }
  if (!code) return <FullScreenLoader label={tc('loading')} />;
  return <JoinPanel code={code} invite={token} onJoined={() => router.replace(`/room/${code}`)} />;
}
