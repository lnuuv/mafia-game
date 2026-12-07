'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { forgetRoom, useRecentRooms } from '@/client/recent';

export function RecentRooms() {
  const t = useTranslations('home');
  const rooms = useRecentRooms();
  if (rooms.length === 0) return null;
  return (
    <section className="panel p-4">
      <h2 className="mb-3 text-sm font-bold text-muted">{t('recent')}</h2>
      <ul className="divide-y divide-gold/10">
        {rooms.map((r) => (
          <li key={r.code} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate font-semibold">{r.name}</p>
              <p className="font-mono text-xs tracking-widest text-gold/80">{r.code}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Link href={`/room/${r.code}`} className="btn btn-outline btn-sm">
                {t('resume')}
              </Link>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  forgetRoom(r.code);
                }}
              >
                {t('forget')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
