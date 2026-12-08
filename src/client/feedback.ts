'use client';

import { getNative } from './native';
import { getPrefs } from './prefs';

let audioCtx: AudioContext | null = null;

function ctx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    audioCtx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}

/** Unlocks audio playback; must be called from a user gesture on iOS. */
export function unlockAudio(): void {
  ctx();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      window.speechSynthesis.speak(u);
    } catch {
      /* ignore */
    }
  }
}

/** Short two-tone chime (fallback for devices without vibration). */
export function chime(): void {
  const prefs = getPrefs();
  if (prefs.muted) return;
  const ac = ctx();
  if (!ac) return;
  const now = ac.currentTime;
  [660, 880].forEach((freq, i) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + i * 0.16);
    gain.gain.exponentialRampToValueAtTime(0.25 * prefs.volume, now + i * 0.16 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.3);
    osc.connect(gain).connect(ac.destination);
    osc.start(now + i * 0.16);
    osc.stop(now + i * 0.16 + 0.32);
  });
}

export function canVibrate(): boolean {
  // The Android app polyfills navigator.vibrate everywhere; it reports whether there is a vibrator.
  const native = getNative();
  if (native) return native.capabilities.vibrate === true;
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

function flashScreen(): void {
  const el = document.body;
  el.classList.remove('alert-flash');
  void el.offsetWidth; // restart the animation
  el.classList.add('alert-flash');
  window.setTimeout(() => el.classList.remove('alert-flash'), 2000);
}

/**
 * "It's your turn" alert. Uses vibration when available and allowed, falling
 * back to a sound and/or a screen flash (room rules AND device prefs apply).
 */
export function alertTurn(rules: { vibration: boolean; visual: boolean; sound: boolean }): void {
  const prefs = getPrefs();
  let vibrated = false;
  if (rules.vibration && prefs.vibration && canVibrate()) {
    vibrated = navigator.vibrate([180, 90, 180]);
  }
  if ((rules.sound && prefs.alertSound) || (!vibrated && rules.vibration && prefs.vibration)) chime();
  if ((rules.visual && prefs.flash) || !vibrated) flashScreen();
}
