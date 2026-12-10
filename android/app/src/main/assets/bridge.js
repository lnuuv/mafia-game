/*
 * Mafia Android bridge. Injected by the app at document start into the
 * trusted origin only (WebViewCompat.addDocumentStartJavaScript); other
 * origins never see it. Talks to the app over the MafiaNativeBridge
 * WebMessageListener object, which is also restricted to the trusted origin.
 *
 * Provides:
 *   window.MafiaNative        versioned API for web code (src/client/native.ts)
 *   speechSynthesis           Android WebView has no working Web Speech synthesis;
 *                             the narrator speaks through Android TextToSpeech
 *   navigator.share polyfill  Android WebView has no Web Share; uses the share sheet
 *   navigator.vibrate         routed to the Android vibrator (with proper effects)
 *   navigator.wakeLock        routed to the window's keep-screen-on flag
 *   clipboard fallback        native copy when the async clipboard is refused
 */
(function () {
  'use strict';
  var CONFIG = __MAFIA_CONFIG__;
  if (window.MafiaNative) return;
  var port = window.MafiaNativeBridge;
  if (!port || typeof port.postMessage !== 'function') return;

  var nextId = 1;
  var pending = new Map();
  var listeners = new Map();
  var caps = CONFIG.capabilities || {};
  var backHandlers = [];
  var backManaged = false;

  function emit(name, data) {
    var set = listeners.get(name);
    if (!set) return;
    set.forEach(function (cb) {
      try {
        cb(data);
      } catch (err) {
        console.error('[MafiaNative] listener error', err);
      }
    });
  }

  function call(type, payload) {
    return new Promise(function (resolve, reject) {
      var id = nextId++;
      pending.set(id, { resolve: resolve, reject: reject });
      var msg = Object.assign({}, payload || {}, { id: id, type: type });
      try {
        port.postMessage(JSON.stringify(msg));
      } catch (err) {
        pending.delete(id);
        reject(err);
      }
    });
  }

  function handleBack(seq) {
    var handled = false;
    for (var i = backHandlers.length - 1; i >= 0 && !handled; i--) {
      try {
        handled = backHandlers[i]() === true;
      } catch (err) {
        console.error('[MafiaNative] back handler error', err);
      }
    }
    call('back.result', { seq: seq, handled: handled, managed: backManaged }).catch(function () {});
  }

  port.addEventListener('message', function (e) {
    var msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    if (typeof msg.re === 'number') {
      var p = pending.get(msg.re);
      if (!p) return;
      pending.delete(msg.re);
      if (msg.ok) p.resolve(msg.value);
      else p.reject(Object.assign(new Error(msg.error || 'native_error'), { code: msg.error || 'native_error' }));
      return;
    }
    if (msg.event === 'capabilities') {
      caps = msg.data || caps;
      emit('capabilities', caps);
      if (synth) synth._voicesChanged();
      return;
    }
    if (msg.event === 'back') {
      handleBack(msg.data && msg.data.seq);
      return;
    }
    if (msg.event) emit(msg.event, msg.data);
  });

  var api = {
    version: CONFIG.bridgeVersion,
    platform: 'android',
    appVersion: CONFIG.appVersion,
    get capabilities() {
      return caps;
    },
    /** Subscribe to app events: capabilities, resume, pause, network. Returns an unsubscribe function. */
    on: function (name, cb) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(cb);
      return function () {
        listeners.get(name).delete(cb);
      };
    },
    /** Opens the native QR scanner. Resolves with the text, or null if the player closed it. */
    scanQr: function () {
      return call('scanQr').then(function (v) {
        return v && typeof v.text === 'string' ? v.text : null;
      });
    },
    speak: function (text, lang, opts) {
      opts = opts || {};
      return call('tts.speak', { text: String(text), lang: lang, rate: opts.rate, pitch: opts.pitch, volume: opts.volume });
    },
    stopSpeaking: function () {
      return call('tts.stop');
    },
    /** Opens the system screen to download text-to-speech voices. */
    installVoice: function () {
      return call('tts.installVoice');
    },
    vibrate: function (pattern) {
      return call('vibrate', { pattern: pattern });
    },
    share: function (data) {
      return call('share', data || {});
    },
    copyText: function (text) {
      return call('copy', { text: String(text) });
    },
    keepAwake: function (on) {
      return call('keepAwake', { on: Boolean(on) });
    },
    /** Sends the app to the background (the game keeps its state). */
    exitApp: function () {
      return call('exit');
    },
    /**
     * Registers an Android back-button handler. The newest handler runs first;
     * return true when it handled the press. Returns an unregister function.
     */
    onBack: function (handler) {
      backHandlers.push(handler);
      return function () {
        var i = backHandlers.lastIndexOf(handler);
        if (i >= 0) backHandlers.splice(i, 1);
      };
    },
    /** Declares that the page manages back navigation itself (the app then skips its own prompts). */
    setBackManaged: function (managed) {
      backManaged = Boolean(managed);
    },
  };
  Object.freeze(api);
  Object.defineProperty(window, 'MafiaNative', { value: api, writable: false, configurable: false, enumerable: false });

  // ---------------------------------------------------------------------
  // speechSynthesis → Android TextToSpeech
  // ---------------------------------------------------------------------
  // Always replaced in the app: some WebView versions expose a speechSynthesis
  // object that has no voices and never speaks. The native engine knows which
  // voices are installed, takes audio focus, and can be stopped by the app.
  var synth = null;
  {
    var Utterance = function SpeechSynthesisUtterance(text) {
      var target = new EventTarget();
      target.text = text == null ? '' : String(text);
      target.lang = '';
      target.voice = null;
      target.rate = 1;
      target.pitch = 1;
      target.volume = 1;
      target.onstart = null;
      target.onend = null;
      target.onerror = null;
      target.__mafiaUtterance = true;
      return target;
    };

    var fire = function (u, type, extra) {
      var ev = new Event(type);
      ev.utterance = u;
      ev.elapsedTime = 0;
      if (extra) Object.keys(extra).forEach(function (k) { ev[k] = extra[k]; });
      try {
        u.dispatchEvent(ev);
        var h = u['on' + type];
        if (typeof h === 'function') h.call(u, ev);
      } catch (err) {
        console.error('[MafiaNative] speech event error', err);
      }
    };

    var voices = function () {
      var list = [];
      var tts = caps.tts || {};
      if (tts.ar) list.push({ voiceURI: 'android-tts-ar', name: 'Android voice (العربية)', lang: 'ar-SA', localService: true, default: false });
      if (tts.en) list.push({ voiceURI: 'android-tts-en', name: 'Android voice (English)', lang: 'en-US', localService: true, default: false });
      return list;
    };

    synth = new EventTarget();
    synth._queue = [];
    synth._current = null;
    synth.onvoiceschanged = null;
    Object.defineProperty(synth, 'speaking', { get: function () { return synth._current !== null; } });
    Object.defineProperty(synth, 'pending', { get: function () { return synth._queue.length > 0; } });
    Object.defineProperty(synth, 'paused', { get: function () { return false; } });
    synth.getVoices = voices;
    synth.pause = function () {};
    synth.resume = function () {};
    synth._voicesChanged = function () {
      var ev = new Event('voiceschanged');
      synth.dispatchEvent(ev);
      if (typeof synth.onvoiceschanged === 'function') synth.onvoiceschanged(ev);
    };
    synth._pump = function () {
      if (synth._current || synth._queue.length === 0) return;
      var u = (synth._current = synth._queue.shift());
      var text = (u.text || '').trim();
      fire(u, 'start');
      if (!text) {
        // Audio "unlock" utterances: nothing to say.
        synth._current = null;
        fire(u, 'end');
        synth._pump();
        return;
      }
      var lang = ((u.voice && u.voice.lang) || u.lang || document.documentElement.lang || 'en').slice(0, 2).toLowerCase();
      api
        .speak(text, lang === 'ar' ? 'ar' : 'en', { rate: u.rate, pitch: u.pitch, volume: u.volume })
        .then(
          function () {
            if (synth._current !== u) return;
            synth._current = null;
            fire(u, 'end');
            synth._pump();
          },
          function (err) {
            if (synth._current !== u) return;
            synth._current = null;
            fire(u, 'error', { error: (err && err.code) || 'synthesis-failed' });
            synth._pump();
          },
        );
    };
    synth.speak = function (u) {
      if (!u || !u.__mafiaUtterance) throw new TypeError('Expected a SpeechSynthesisUtterance');
      synth._queue.push(u);
      synth._pump();
    };
    synth.cancel = function () {
      var queued = synth._queue;
      synth._queue = [];
      queued.forEach(function (u) { fire(u, 'error', { error: 'canceled' }); });
      // Always stop natively: speech may have been started by an earlier document.
      api.stopSpeaking().catch(function () {});
      if (synth._current) {
        var c = synth._current;
        synth._current = null;
        fire(c, 'error', { error: 'interrupted' });
      }
    };
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance, configurable: true, writable: true });
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true, writable: true });
  }

  // ---------------------------------------------------------------------
  // navigator.share (Android WebView has none) → Android share sheet
  // ---------------------------------------------------------------------
  if (typeof navigator.share !== 'function') {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: function (data) {
        data = data || {};
        return api.share({ title: data.title, text: data.text, url: data.url }).then(function () {});
      },
    });
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: function (data) {
        return Boolean(data && (data.url || data.text));
      },
    });
  }

  // ---------------------------------------------------------------------
  // Vibration → Android vibrator (returns false on devices without one,
  // so the game falls back to a sound and a screen flash)
  // ---------------------------------------------------------------------
  Object.defineProperty(navigator, 'vibrate', {
    configurable: true,
    value: function (pattern) {
      if (!caps.vibrate) return false;
      var p = Array.isArray(pattern) ? pattern.slice(0, 16) : [Number(pattern) || 0];
      api.vibrate(p).catch(function () {});
      return true;
    },
  });

  // ---------------------------------------------------------------------
  // Screen Wake Lock → FLAG_KEEP_SCREEN_ON (reference-counted sentinels)
  // ---------------------------------------------------------------------
  var locks = 0;
  Object.defineProperty(navigator, 'wakeLock', {
    configurable: true,
    value: {
      request: function (type) {
        if (type && type !== 'screen') return Promise.reject(new TypeError('Only "screen" wake locks are supported'));
        var sentinel = new EventTarget();
        var released = false;
        sentinel.type = 'screen';
        sentinel.onrelease = null;
        Object.defineProperty(sentinel, 'released', { get: function () { return released; } });
        sentinel.release = function () {
          if (released) return Promise.resolve();
          released = true;
          locks = Math.max(0, locks - 1);
          var done = locks === 0 ? api.keepAwake(false) : Promise.resolve();
          var ev = new Event('release');
          sentinel.dispatchEvent(ev);
          if (typeof sentinel.onrelease === 'function') sentinel.onrelease(ev);
          return done.then(function () {});
        };
        locks++;
        return api.keepAwake(true).then(function () {
          return sentinel;
        });
      },
    },
  });

  // ---------------------------------------------------------------------
  // Clipboard: keep the web API, fall back to the native clipboard
  // ---------------------------------------------------------------------
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    var original = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = function (text) {
      return original(text).catch(function () {
        return api.copyText(text).then(function () {});
      });
    };
  } else {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: function (text) { return api.copyText(text).then(function () {}); } },
    });
  }

  // Fetch live capabilities (TTS voices become known asynchronously).
  call('hello').then(
    function (v) {
      if (v && v.capabilities) {
        caps = v.capabilities;
        emit('capabilities', caps);
        if (synth) synth._voicesChanged();
      }
    },
    function () {},
  );
  window.dispatchEvent(new Event('mafianativeready'));
})();
