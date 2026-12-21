(function initIGVCShared(root) {
  'use strict';

  if (root.IGVCShared) {
    return;
  }

  const STORAGE_KEY = 'igvc_settings_v1';
  const SKIP_OPTIONS = Object.freeze([3, 5, 10, 15]);
  const POSITION_OPTIONS = Object.freeze(['auto', 'bottom', 'top']);
  const SPEED_OPTIONS = Object.freeze([0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
  const LANGUAGE_OPTIONS = Object.freeze(['auto', 'ar', 'en']);

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    skipSeconds: 5,
    alwaysShow: false,
    position: 'auto',
    rememberVolume: true,
    savedVolume: 1,
    enableShortcuts: true,
    showOsd: true,
    disableLoop: false,
    defaultSpeed: 1,
    language: 'auto'
  });

  const STRINGS = Object.freeze({
    ar: Object.freeze({
      appName: 'InstaControl',
      appSubtitle: 'متحكم فيديوهات انستغرام',
      statusActive: 'نشط',
      statusPaused: 'متوقف',
      langToggleLabel: 'EN',
      langToggleAria: 'التبديل إلى اللغة الإنجليزية',
      enabledLabel: 'تفعيل الإضافة على انستغرام',
      enabledDesc: 'إظهار شريط التحكم فوق الفيديوهات والريلز والقصص',
      skipLabel: 'مقدار التقديم والترجيع',
      skipUnit: 'ث',
      alwaysShowLabel: 'إظهار الشريط دائماً',
      alwaysShowDesc: 'إبقاء الشريط ظاهراً دائماً بدلاً من الظهور عند تمرير الفأرة فقط',
      positionLabel: 'موضع شريط التحكم',
      posAuto: 'تلقائي',
      posBottom: 'أسفل',
      posTop: 'أعلى',
      rememberVolumeLabel: 'إبقاء الصوت مفعّلاً ونفس المستوى',
      rememberVolumeDesc: 'عدم كتم الريلز تلقائياً والاحتفاظ بمستوى الصوت عند التنقل',
      shortcutsLabel: 'اختصارات لوحة المفاتيح',
      shortcutsDesc: 'الأسهم، J/L، K، المسافة، M، F، الأرقام 0-9',
      osdLabel: 'إشعارات وسط الفيديو',
      osdDesc: 'عرض مؤشر سريع عند التقديم أو تغيير السرعة',
      disableLoopLabel: 'إيقاف التكرار التلقائي',
      disableLoopDesc: 'منع إعادة تشغيل الفيديو تلقائياً بعد انتهائه',
      shortcutsHeading: 'اختصارات سريعة',
      scSeek: 'ترجيع / تقديم',
      scSeekBig: 'ترجيع / تقديم سريع',
      scPlayPause: 'تشغيل / إيقاف مؤقت',
      scMute: 'كتم / تشغيل الصوت',
      scFullscreen: 'ملء الشاشة',
      scSpeed: 'تقليل / زيادة السرعة',
      scJump: 'الانتقال بنسبة مئوية',
      resetButton: 'إعادة الضبط الافتراضي',
      resetDone: 'تمت إعادة الإعدادات الافتراضية',
      // Overlay aria labels & tooltips
      play: 'تشغيل (K)',
      pause: 'إيقاف مؤقت (K)',
      rewind: 'ترجيع {s} ث (←)',
      forward: 'تقديم {s} ث (→)',
      mute: 'كتم الصوت (M)',
      unmute: 'إلغاء الكتم (M)',
      volume: 'مستوى الصوت',
      speed: 'سرعة التشغيل (< / >)',
      pip: 'صورة داخل صورة',
      fullscreen: 'ملء الشاشة (F)',
      exitFullscreen: 'إنهاء ملء الشاشة (F)',
      seekTimeline: 'شريط تقدم الفيديو',
      // OSD messages
      osdMuted: 'مكتوم',
      osdUnmuted: 'الصوت {v}%',
      osdPlaying: 'تشغيل',
      osdPaused: 'إيقاف مؤقت',
      osdPip: 'صورة داخل صورة',
      // Userscript menu
      menuToggleEnabled: 'InstaControl: {state} (انقر للتبديل)',
      menuToggleAlwaysShow: 'الإظهار الدائم للشريط: {state}',
      menuCycleSkip: 'مقدار القفز: {s} ث (انقر للتغيير)',
      menuToggleLang: 'اللغة: العربية (انقر للتبديل إلى EN)',
      stateOn: 'مفعّل',
      stateOff: 'معطّل'
    }),
    en: Object.freeze({
      appName: 'InstaControl',
      appSubtitle: 'Instagram Video Controls',
      statusActive: 'Active',
      statusPaused: 'Paused',
      langToggleLabel: 'العربية',
      langToggleAria: 'Switch language to Arabic',
      enabledLabel: 'Enable on Instagram',
      enabledDesc: 'Show control bar over videos, Reels, and Stories',
      skipLabel: 'Skip Interval',
      skipUnit: 's',
      alwaysShowLabel: 'Always Show Control Bar',
      alwaysShowDesc: 'Keep the bar visible at all times instead of only on hover',
      positionLabel: 'Control Bar Position',
      posAuto: 'Auto',
      posBottom: 'Bottom',
      posTop: 'Top',
      rememberVolumeLabel: 'Keep Audio & Volume Across Reels',
      rememberVolumeDesc: 'Stay unmuted at the same volume when moving between Reels and videos',
      shortcutsLabel: 'Keyboard Shortcuts',
      shortcutsDesc: 'Arrows, J/L, K, Space, M, F, digits 0-9',
      osdLabel: 'On-Screen Indicators',
      osdDesc: 'Show brief feedback when seeking or changing speed',
      disableLoopLabel: 'Disable Auto-Loop',
      disableLoopDesc: 'Stop videos from restarting automatically when ended',
      shortcutsHeading: 'Quick Shortcuts',
      scSeek: 'Rewind / Forward',
      scSeekBig: 'Long Rewind / Forward',
      scPlayPause: 'Play / Pause',
      scMute: 'Mute / Unmute',
      scFullscreen: 'Fullscreen',
      scSpeed: 'Slower / Faster Speed',
      scJump: 'Jump to 0%–90%',
      resetButton: 'Reset Defaults',
      resetDone: 'Defaults restored',
      // Overlay aria labels & tooltips
      play: 'Play (K)',
      pause: 'Pause (K)',
      rewind: 'Rewind {s}s (←)',
      forward: 'Forward {s}s (→)',
      mute: 'Mute (M)',
      unmute: 'Unmute (M)',
      volume: 'Volume',
      speed: 'Playback Speed (< / >)',
      pip: 'Picture-in-Picture',
      fullscreen: 'Fullscreen (F)',
      exitFullscreen: 'Exit Fullscreen (F)',
      seekTimeline: 'Seek timeline',
      // OSD messages
      osdMuted: 'Muted',
      osdUnmuted: 'Volume {v}%',
      osdPlaying: 'Playing',
      osdPaused: 'Paused',
      osdPip: 'Picture-in-Picture',
      // Userscript menu
      menuToggleEnabled: 'InstaControl: {state} (click to toggle)',
      menuToggleAlwaysShow: 'Always Show Bar: {state}',
      menuCycleSkip: 'Skip Step: {s}s (click to cycle)',
      menuToggleLang: 'Language: English (click for العربية)',
      stateOn: 'ON',
      stateOff: 'OFF'
    })
  });

  function clamp(value, min, max) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return min;
    }
    if (num < min) return min;
    if (num > max) return max;
    return num;
  }

  function formatTime(seconds) {
    const num = Number(seconds);
    if (!Number.isFinite(num) || num < 0) {
      return '0:00';
    }
    const total = Math.floor(num);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const secStr = secs < 10 ? '0' + secs : String(secs);
    if (hrs > 0) {
      const minStr = mins < 10 ? '0' + mins : String(mins);
      return hrs + ':' + minStr + ':' + secStr;
    }
    return mins + ':' + secStr;
  }

  function sanitizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const skipNum = Number(src.skipSeconds);
    const speedNum = Number(src.defaultSpeed);
    const volNum = Number(src.savedVolume);

    return {
      enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_SETTINGS.enabled,
      skipSeconds: SKIP_OPTIONS.includes(skipNum) ? skipNum : DEFAULT_SETTINGS.skipSeconds,
      alwaysShow: typeof src.alwaysShow === 'boolean' ? src.alwaysShow : DEFAULT_SETTINGS.alwaysShow,
      position: POSITION_OPTIONS.includes(src.position) ? src.position : DEFAULT_SETTINGS.position,
      rememberVolume: typeof src.rememberVolume === 'boolean' ? src.rememberVolume : DEFAULT_SETTINGS.rememberVolume,
      savedVolume: Number.isFinite(volNum) ? clamp(volNum, 0, 1) : DEFAULT_SETTINGS.savedVolume,
      enableShortcuts: typeof src.enableShortcuts === 'boolean' ? src.enableShortcuts : DEFAULT_SETTINGS.enableShortcuts,
      showOsd: typeof src.showOsd === 'boolean' ? src.showOsd : DEFAULT_SETTINGS.showOsd,
      disableLoop: typeof src.disableLoop === 'boolean' ? src.disableLoop : DEFAULT_SETTINGS.disableLoop,
      defaultSpeed: SPEED_OPTIONS.includes(speedNum) ? speedNum : DEFAULT_SETTINGS.defaultSpeed,
      language: LANGUAGE_OPTIONS.includes(src.language) ? src.language : DEFAULT_SETTINGS.language
    };
  }

  function resolveLanguage(pref) {
    if (pref === 'ar' || pref === 'en') {
      return pref;
    }
    try {
      const navLang = (root.navigator && (root.navigator.language || (root.navigator.languages && root.navigator.languages[0]))) || '';
      if (String(navLang).toLowerCase().startsWith('ar')) {
        return 'ar';
      }
    } catch (_) {
      // Ignore navigator errors
    }
    return 'en';
  }

  function getStrings(pref) {
    return STRINGS[resolveLanguage(pref)] || STRINGS.en;
  }

  function getExtensionApi() {
    if (root.browser && root.browser.storage && root.browser.storage.local) {
      return root.browser;
    }
    if (root.chrome && root.chrome.storage && root.chrome.storage.local) {
      return root.chrome;
    }
    return null;
  }

  function hasGMStorage() {
    return typeof root.GM_getValue === 'function' && typeof root.GM_setValue === 'function';
  }

  function extStorageGet(api, key) {
    return new Promise((resolve) => {
      try {
        let handled = false;
        const result = api.storage.local.get(key, (items) => {
          if (!handled) {
            handled = true;
            resolve(items || {});
          }
        });
        if (result && typeof result.then === 'function') {
          result.then(
            (items) => {
              if (!handled) {
                handled = true;
                resolve(items || {});
              }
            },
            () => {
              if (!handled) {
                handled = true;
                resolve({});
              }
            }
          );
        }
      } catch (_) {
        resolve({});
      }
    });
  }

  function extStorageSet(api, payload) {
    return new Promise((resolve) => {
      try {
        let handled = false;
        const result = api.storage.local.set(payload, () => {
          if (!handled) {
            handled = true;
            resolve();
          }
        });
        if (result && typeof result.then === 'function') {
          result.then(
            () => {
              if (!handled) {
                handled = true;
                resolve();
              }
            },
            () => {
              if (!handled) {
                handled = true;
                resolve();
              }
            }
          );
        }
      } catch (_) {
        resolve();
      }
    });
  }

  const localListeners = new Set();

  function notifyLocalListeners(settings) {
    localListeners.forEach((cb) => {
      try {
        cb(settings);
      } catch (_) {
        // Isolate listener failures
      }
    });
  }

  function readRawFromFallback() {
    if (hasGMStorage()) {
      try {
        const val = root.GM_getValue(STORAGE_KEY, null);
        if (val && typeof val === 'object') return val;
        if (typeof val === 'string') return JSON.parse(val);
      } catch (_) {
        return null;
      }
    }
    try {
      if (root.localStorage) {
        const raw = root.localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  function writeRawToFallback(settings) {
    if (hasGMStorage()) {
      try {
        root.GM_setValue(STORAGE_KEY, JSON.stringify(settings));
        return;
      } catch (_) {
        // Fallback below
      }
    }
    try {
      if (root.localStorage) {
        root.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      }
    } catch (_) {
      // Ignore storage quota / privacy errors
    }
  }

  const StorageAdapter = {
    async getSettings() {
      const api = getExtensionApi();
      if (api) {
        const data = await extStorageGet(api, STORAGE_KEY);
        return sanitizeSettings(data && data[STORAGE_KEY]);
      }
      return sanitizeSettings(readRawFromFallback());
    },

    async saveSettings(partial) {
      const current = await this.getSettings();
      const next = sanitizeSettings(Object.assign({}, current, partial || {}));
      const api = getExtensionApi();
      if (api) {
        const payload = {};
        payload[STORAGE_KEY] = next;
        await extStorageSet(api, payload);
        if (!api.storage.onChanged) {
          notifyLocalListeners(next);
        }
        return next;
      }
      writeRawToFallback(next);
      notifyLocalListeners(next);
      return next;
    },

    async resetSettings() {
      const next = sanitizeSettings(DEFAULT_SETTINGS);
      const api = getExtensionApi();
      if (api) {
        const payload = {};
        payload[STORAGE_KEY] = next;
        await extStorageSet(api, payload);
        if (!api.storage.onChanged) {
          notifyLocalListeners(next);
        }
        return next;
      }
      writeRawToFallback(next);
      notifyLocalListeners(next);
      return next;
    },

    onSettingsChanged(cb) {
      if (typeof cb !== 'function') {
        return () => {};
      }
      localListeners.add(cb);

      let extListener = null;
      const api = getExtensionApi();
      if (api && api.storage && api.storage.onChanged && typeof api.storage.onChanged.addListener === 'function') {
        extListener = (changes, areaName) => {
          if (areaName && areaName !== 'local') return;
          if (changes && changes[STORAGE_KEY]) {
            cb(sanitizeSettings(changes[STORAGE_KEY].newValue));
          }
        };
        api.storage.onChanged.addListener(extListener);
      }

      let winStorageListener = null;
      if (!api && typeof root.addEventListener === 'function') {
        winStorageListener = (event) => {
          if (event && event.key === STORAGE_KEY) {
            try {
              cb(sanitizeSettings(event.newValue ? JSON.parse(event.newValue) : DEFAULT_SETTINGS));
            } catch (_) {
              cb(sanitizeSettings(DEFAULT_SETTINGS));
            }
          }
        };
        root.addEventListener('storage', winStorageListener);
      }

      return () => {
        localListeners.delete(cb);
        if (extListener && api && api.storage && api.storage.onChanged) {
          try {
            api.storage.onChanged.removeListener(extListener);
          } catch (_) {
            // Ignore cleanup failure
          }
        }
        if (winStorageListener && typeof root.removeEventListener === 'function') {
          try {
            root.removeEventListener('storage', winStorageListener);
          } catch (_) {
            // Ignore cleanup failure
          }
        }
      };
    }
  };

  root.IGVCShared = {
    STORAGE_KEY,
    DEFAULT_SETTINGS,
    SKIP_OPTIONS,
    POSITION_OPTIONS,
    SPEED_OPTIONS,
    LANGUAGE_OPTIONS,
    STRINGS,
    clamp,
    formatTime,
    sanitizeSettings,
    resolveLanguage,
    getStrings,
    getExtensionApi,
    StorageAdapter
  };
})(globalThis);
