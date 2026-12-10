'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { useBackHandler } from '@/client/native';
import { useNarrator } from '@/client/narrator';
import { usePrefs } from '@/client/prefs';
import { forgetRoom, rememberRoom } from '@/client/recent';
import { useRoom } from '@/client/useRoom';
import { RoomProvider } from '@/components/game/context';
import { ModeratorGame } from '@/components/game/Moderator';
import { DeviceGame, DirectorGame, PlayerGame } from '@/components/game/Screens';
import { JoinPanel } from '@/components/JoinPanel';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { Lobby } from '@/components/lobby/Lobby';
import { FullScreenLoader, useConfirm } from '@/components/ui';
import { AlertIcon, DoorIcon, SearchOffIcon } from '@/components/icons';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

/** Keeps the screen on while a game is running (if the device allows it). */
function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    const wl = (navigator as Navigator & { wakeLock: { request: (t: 'screen') => Promise<WakeLockSentinelLike> } }).wakeLock;
    let sentinel: WakeLockSentinelLike | null = null;
    let disposed = false;
    const acquire = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const s = await wl.request('screen');
        if (disposed) void s.release();
        else sentinel = s;
      } catch {
        /* denied (battery saver, iframe…) — nothing else to do */
      }
    };
    void acquire();
    const onVisible = () => void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release().catch(() => undefined);
    };
  }, [active]);
}

function CenterMessage({ icon, title, body, children }: { icon: React.ReactNode; title: string; body?: string; children?: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-6xl" aria-hidden>
        {icon}
      </p>
      <h1 className="font-display text-3xl font-bold gold-text">{title}</h1>
      {body && <p className="text-muted">{body}</p>}
      {children}
    </main>
  );
}

export function RoomApp({ code }: { code: string }) {
  const room = useRoom(code);
  const t = useTranslations('errors');
  const tl = useTranslations('left');
  const tc = useTranslations('common');
  const tg = useTranslations('game');
  const router = useRouter();
  const [confirm, confirmDialog] = useConfirm();
  const prefs = usePrefs();
  const view = room.view;
  const subtitles = useNarrator(room.status === 'ready' ? view : null, code);

  const roomName = view?.room.name;
  useEffect(() => {
    if (room.status === 'ready' && roomName) rememberRoom(code, roomName);
    if (room.status === 'not_found' || room.status === 'left') forgetRoom(code);
  }, [room.status, roomName, code]);

  const inGame = room.status === 'ready' && view?.room.status === 'in_game';
  useWakeLock(Boolean(inGame && prefs.keepAwake));

  // Android back button (dialogs register later, so they close first). Leaving the
  // screen never leaves the room: the game keeps running and Home lists it.
  useBackHandler(true, () => {
    // Already on the way out: the URL changes a moment before this screen unmounts.
    if (!window.location.pathname.startsWith('/room/')) return false;
    if (inGame) {
      void confirm(tg('leaveScreen'), { confirmLabel: tg('leaveScreenConfirm') }).then((ok) => {
        if (ok) router.push('/');
      });
    } else {
      router.push('/');
    }
    return true;
  });

  switch (room.status) {
    case 'loading':
      return <FullScreenLoader label={tc('loading')} />;
    case 'not_found':
      return (
        <CenterMessage icon={<SearchOffIcon />} title={t('notFoundTitle')} body={t('roomGone')}>
          <Link href="/" className="btn btn-gold">
            {t('goHome')}
          </Link>
        </CenterMessage>
      );
    case 'left':
      return (
        <CenterMessage icon={<DoorIcon />} title={tl('title')}>
          <Link href="/" className="btn btn-gold">
            {t('goHome')}
          </Link>
        </CenterMessage>
      );
    case 'error':
      return (
        <CenterMessage icon={<AlertIcon />} title={t('title')} body={room.errorCode && t.has(room.errorCode) ? t(room.errorCode) : t('SERVER_ERROR')}>
          <div className="flex gap-2">
            <button type="button" className="btn btn-gold" onClick={room.refresh}>
              {tc('retry')}
            </button>
            <Link href="/" className="btn btn-ghost">
              {t('goHome')}
            </Link>
          </div>
        </CenterMessage>
      );
    case 'not_member':
      return (
        <>
          <header className="sticky top-0 z-30 border-b border-gold/10 bg-night/80 backdrop-blur-md">
            <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
              <Link href="/" className="font-display text-lg font-bold gold-text">
                {tc('appName')}
              </Link>
              <LanguageSwitch />
            </div>
          </header>
          <main className="mx-auto max-w-md px-4 pb-16 pt-6">
            <JoinPanel code={code} onJoined={room.refresh} />
          </main>
        </>
      );
    case 'ready':
      break;
  }

  if (!view) return <FullScreenLoader label={tc('loading')} />;

  let screen: React.ReactNode;
  if (view.room.status === 'lobby' || !view.game) {
    screen = <Lobby />;
  } else {
    switch (view.game.viewer) {
      case 'moderator':
        screen = <ModeratorGame />;
        break;
      case 'director':
        screen = <DirectorGame subtitles={subtitles} />;
        break;
      case 'device':
        screen = <DeviceGame />;
        break;
      default:
        screen = <PlayerGame />;
    }
  }

  return (
    <RoomProvider code={code} view={view} offset={room.offset} busy={room.busy} live={room.live} online={room.online} run={room.run}>
      {screen}
      {confirmDialog}
      {view.me.kind !== 'director' && subtitles.length > 0 && view.room.status === 'in_game' && (
        <p aria-live="polite" className="sr-only">
          {subtitles[subtitles.length - 1]}
        </p>
      )}
    </RoomProvider>
  );
}
