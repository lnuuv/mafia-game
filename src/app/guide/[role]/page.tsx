import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { FactionBadge } from '@/components/RoleCard';
import { cardSrc } from '@/lib/cards';
import { TopBar } from '@/components/TopBar';
import { ROLE_REGISTRY } from '@/engine/roles/registry';
import { CARD_IDS, type CardId } from '@/engine/types';
import { BulbIcon, ChevronBackIcon, ChevronForwardIcon, MoonIcon } from '@/components/icons';

function parseCard(raw: string): CardId | null {
  return (CARD_IDS as readonly string[]).includes(raw) ? (raw as CardId) : null;
}

export async function generateMetadata({ params }: PageProps<'/guide/[role]'>): Promise<Metadata> {
  const card = parseCard((await params).role);
  if (!card) return {};
  const tr = await getTranslations('roles');
  return { title: tr(`${card}.name`), description: tr(`${card}.tagline`) };
}

export default async function RolePage({ params }: PageProps<'/guide/[role]'>) {
  const card = parseCard((await params).role);
  if (!card) notFound();
  const t = await getTranslations('guide');
  const tr = await getTranslations('roles');
  const tf = await getTranslations('factions');
  const tsteps = await getTranslations('steps');
  const def = card === 'lovers' ? null : ROLE_REGISTRY[card];
  const index = CARD_IDS.indexOf(card);
  const prev = CARD_IDS[(index - 1 + CARD_IDS.length) % CARD_IDS.length];
  const next = CARD_IDS[(index + 1) % CARD_IDS.length];

  return (
    <>
      <TopBar back="/guide#roles" />
      <main className="mx-auto grid max-w-4xl gap-8 px-4 pb-20 pt-6 md:grid-cols-[minmax(0,320px)_1fr]">
        <div className="mx-auto w-full max-w-[320px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={cardSrc(card)}
            alt={tr(`${card}.name`)}
            width={600}
            height={900}
            className="fade-in w-full rounded-2xl shadow-[0_30px_80px_-20px_rgb(0_0_0/0.9),0_0_0_1px_rgb(212_175_55/0.5)]"
          />
        </div>
        <article className="space-y-5">
          <header className="space-y-2">
            <h1 className="font-display text-4xl font-bold gold-text">{tr(`${card}.name`)}</h1>
            <p className="text-lg italic text-muted">{tr(`${card}.tagline`)}</p>
            {def && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">{t('defaultFaction')}:</span>
                <FactionBadge faction={def.defaultFaction} />
                {def.allowedFactions.length > 1 && (
                  <span className="text-xs text-muted">({def.allowedFactions.map((f) => tf(f)).join(' / ')})</span>
                )}
                {def.unique && <span className="chip chip-muted">{t('unique')}</span>}
              </div>
            )}
          </header>
          <section className="panel p-4">
            <h2 className="mb-1 font-bold text-gold-light">{t('abilityTitle')}</h2>
            <p className="leading-relaxed">{tr(`${card}.ability`)}</p>
          </section>
          <section className="panel p-4">
            <h2 className="mb-1 font-bold text-gold-light">{t('goalRoleTitle')}</h2>
            <p className="leading-relaxed">{tr(`${card}.goal`)}</p>
          </section>
          {def && (
            <section className="panel p-4">
              <h2 className="mb-1 font-bold text-gold-light">{t('nightStepTitle')}</h2>
              <p className="flex items-center gap-2">
                {def.nightStep || def.actions.includes('mafia_kill') ? (
                  <>
                    <MoonIcon className="text-gold" /> {tsteps(def.nightStep ?? 'mafia')}
                  </>
                ) : (
                  t('noNightStep')
                )}
              </p>
              <p className="mt-1 text-xs text-muted">{t('minPlayers', { n: def.balance.minPlayers })}</p>
            </section>
          )}
          <section className="rounded-xl border border-gold/20 bg-gold/5 p-4">
            <h2 className="mb-1 flex items-center gap-2 font-bold text-gold-light">
              <BulbIcon /> {t('tipsTitle')}
            </h2>
            <p className="leading-relaxed">{tr(`${card}.tips`)}</p>
          </section>
          <nav className="flex items-center justify-between gap-2 pt-2">
            <Link href={`/guide/${prev}`} className="btn btn-ghost btn-sm">
              <ChevronBackIcon /> {tr(`${prev}.name`)}
            </Link>
            <Link href="/guide#roles" className="btn btn-outline btn-sm">
              {t('backToGuide')}
            </Link>
            <Link href={`/guide/${next}`} className="btn btn-ghost btn-sm">
              {tr(`${next}.name`)} <ChevronForwardIcon />
            </Link>
          </nav>
        </article>
      </main>
    </>
  );
}
