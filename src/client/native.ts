'use client';

/**
 * The Android app's native bridge (window.MafiaNative), injected by the app's
 * WebView before the page's own scripts run. In a browser it does not exist and
 * every helper here returns null or does nothing, so the website works as before.
 *
 * The bridge also polyfills web APIs that Android's WebView lacks
 * (speechSynthesis, navigator.share, vibrate, wakeLock), so existing code keeps
 * using those standard APIs; this module covers what has no web equivalent:
 * the native QR scanner, the hardware back button and app lifecycle events.
 * See docs/ANDROID_ARCHITECTURE.md and android/app/src/main/assets/bridge.js.
 */

import { useEffect, useRef, useSyncExternalStore } from 'react';

export interface NativeCapabilities {
  /** Whether a text-to-speech voice is installed for each game language. */
  tts?: Partial<Record<'ar' | 'en', boolean>>;
  scanner?: boolean;
  vibrate?: boolean;
  share?: boolean;
  keepAwake?: boolean;
  installVoice?: boolean;
}

export type NativeEvent = 'capabilities' | 'resume' | 'pause' | 'network';

export interface MafiaNativeApi {
  readonly version: number;
  readonly platform: 'android';
  readonly appVersion: string;
  readonly capabilities: NativeCapabilities;
  on(event: NativeEvent, cb: (data: unknown) => void): () => void;
  /** Resolves with the scanned text, or null if the player closed the scanner. */
  scanQr(): Promise<string | null>;
  installVoice(): Promise<unknown>;
  /** Newest handler runs first; return true when the press was handled. */
  onBack(handler: () => boolean): () => void;
  setBackManaged(managed: boolean): void;
}

declare global {
  interface Window {
    MafiaNative?: MafiaNativeApi;
  }
}

/** Error codes the native scanner can reject with. */
export type ScanFailure = 'permission_denied' | 'no_camera' | 'busy' | 'unknown';

export function getNative(): MafiaNativeApi | null {
  if (typeof window === 'undefined') return null;
  const native = window.MafiaNative;
  return native && native.platform === 'android' ? native : null;
}

/** Maps a rejected scanQr() to a reason the UI can explain. */
export function scanFailure(err: unknown): ScanFailure {
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  return code === 'permission_denied' || code === 'no_camera' || code === 'busy' ? code : 'unknown';
}

const noSubscription = () => () => undefined;

/** The bridge, or null in a browser (and during server rendering and hydration). */
export function useNative(): MafiaNativeApi | null {
  return useSyncExternalStore(noSubscription, getNative, () => null);
}

function subscribeCapabilities(onChange: () => void): () => void {
  return getNative()?.on('capabilities', onChange) ?? (() => undefined);
}

/** Live app capabilities (voices are detected after start-up), or null in a browser. */
export function useNativeCapabilities(): NativeCapabilities | null {
  return useSyncExternalStore(subscribeCapabilities, () => getNative()?.capabilities ?? null, () => null);
}

/** Runs [cb] when the app emits [event] (e.g. 'resume' after returning from the background). */
export function useNativeEvent(event: NativeEvent, cb: (data: unknown) => void): void {
  const ref = useRef(cb);
  useEffect(() => {
    ref.current = cb;
  });
  useEffect(() => getNative()?.on(event, (data) => ref.current(data)), [event]);
}

/**
 * Handles the Android back button while [enabled]. The most recently enabled
 * handler runs first; [handler] returns true when it consumed the press.
 */
export function useBackHandler(enabled: boolean, handler: () => boolean): void {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    return getNative()?.onBack(() => ref.current());
  }, [enabled]);
}
