(function initPopup() {
  'use strict';

  const shared = globalThis.IGVCShared;
  if (!shared) return;

  const { StorageAdapter, getStrings, resolveLanguage } = shared;

  const els = {
    appName: document.getElementById('appName'),
    appSubtitle: document.getElementById('appSubtitle'),
    statusPill: document.getElementById('statusPill'),
    langToggle: document.getElementById('langToggle'),
    optEnabled: document.getElementById('opt-enabled'),
    lblEnabled: document.getElementById('lbl-enabled'),
    descEnabled: document.getElementById('desc-enabled'),
    lblSkip: document.getElementById('lbl-skip'),
    skipBtns: Array.from(document.querySelectorAll('#skip-group .seg-btn')),
    lblPosition: document.getElementById('lbl-position'),
    posBtns: Array.from(document.querySelectorAll('#position-group .seg-btn')),
    posAuto: document.getElementById('pos-auto'),
    posBottom: document.getElementById('pos-bottom'),
    posTop: document.getElementById('pos-top'),
    optAlwaysShow: document.getElementById('opt-alwaysShow'),
    lblAlwaysShow: document.getElementById('lbl-alwaysShow'),
    descAlwaysShow: document.getElementById('desc-alwaysShow'),
    optRememberVolume: document.getElementById('opt-rememberVolume'),
    lblRememberVolume: document.getElementById('lbl-rememberVolume'),
    descRememberVolume: document.getElementById('desc-rememberVolume'),
    optEnableShortcuts: document.getElementById('opt-enableShortcuts'),
    lblShortcuts: document.getElementById('lbl-shortcuts'),
    descShortcuts: document.getElementById('desc-shortcuts'),
    optShowOsd: document.getElementById('opt-showOsd'),
    lblOsd: document.getElementById('lbl-osd'),
    descOsd: document.getElementById('desc-osd'),
    optDisableLoop: document.getElementById('opt-disableLoop'),
    lblDisableLoop: document.getElementById('lbl-disableLoop'),
    descDisableLoop: document.getElementById('desc-disableLoop'),
    shortcutsHeading: document.getElementById('shortcuts-heading'),
    scSeek: document.getElementById('sc-seek'),
    scSeekBig: document.getElementById('sc-seek-big'),
    scPlay: document.getElementById('sc-play'),
    scMute: document.getElementById('sc-mute'),
    scFs: document.getElementById('sc-fs'),
    scSpeed: document.getElementById('sc-speed'),
    scJump: document.getElementById('sc-jump'),
    resetBtn: document.getElementById('resetBtn'),
    toast: document.getElementById('toast')
  };

  let currentSettings = null;
  let toastTimer = null;

  function showToast(text) {
    els.toast.textContent = text;
    els.toast.classList.add('is-shown');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = null;
      els.toast.classList.remove('is-shown');
    }, 1800);
  }

  function render(settings) {
    currentSettings = settings;
    const lang = resolveLanguage(settings.language);
    const s = getStrings(lang);

    document.documentElement.setAttribute('lang', lang);
    document.documentElement.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');

    els.appName.textContent = s.appName;
    els.appSubtitle.textContent = s.appSubtitle;
    els.statusPill.textContent = settings.enabled ? s.statusActive : s.statusPaused;
    els.statusPill.classList.toggle('is-off', !settings.enabled);
    els.langToggle.textContent = s.langToggleLabel;
    els.langToggle.setAttribute('aria-label', s.langToggleAria);

    els.lblEnabled.textContent = s.enabledLabel;
    els.descEnabled.textContent = s.enabledDesc;
    els.optEnabled.checked = settings.enabled;

    els.lblSkip.textContent = s.skipLabel;
    els.skipBtns.forEach((btn) => {
      const val = Number(btn.getAttribute('data-skip'));
      btn.textContent = val + s.skipUnit;
      const selected = val === settings.skipSeconds;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    });

    els.lblPosition.textContent = s.positionLabel;
    els.posAuto.textContent = s.posAuto;
    els.posBottom.textContent = s.posBottom;
    els.posTop.textContent = s.posTop;
    els.posBtns.forEach((btn) => {
      const pos = btn.getAttribute('data-pos');
      const selected = pos === settings.position;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    });

    els.lblAlwaysShow.textContent = s.alwaysShowLabel;
    els.descAlwaysShow.textContent = s.alwaysShowDesc;
    els.optAlwaysShow.checked = settings.alwaysShow;

    els.lblRememberVolume.textContent = s.rememberVolumeLabel;
    els.descRememberVolume.textContent = s.rememberVolumeDesc;
    els.optRememberVolume.checked = settings.rememberVolume;

    els.lblShortcuts.textContent = s.shortcutsLabel;
    els.descShortcuts.textContent = s.shortcutsDesc;
    els.optEnableShortcuts.checked = settings.enableShortcuts;

    els.lblOsd.textContent = s.osdLabel;
    els.descOsd.textContent = s.osdDesc;
    els.optShowOsd.checked = settings.showOsd;

    els.lblDisableLoop.textContent = s.disableLoopLabel;
    els.descDisableLoop.textContent = s.disableLoopDesc;
    els.optDisableLoop.checked = settings.disableLoop;

    els.shortcutsHeading.textContent = s.shortcutsHeading;
    els.scSeek.textContent = s.scSeek;
    els.scSeekBig.textContent = s.scSeekBig;
    els.scPlay.textContent = s.scPlayPause;
    els.scMute.textContent = s.scMute;
    els.scFs.textContent = s.scFullscreen;
    els.scSpeed.textContent = s.scSpeed;
    els.scJump.textContent = s.scJump;
    els.resetBtn.textContent = s.resetButton;
  }

  async function update(partial) {
    const next = await StorageAdapter.saveSettings(partial);
    render(next);
  }

  function bindEvents() {
    els.langToggle.addEventListener('click', () => {
      if (!currentSettings) return;
      const curLang = resolveLanguage(currentSettings.language);
      update({ language: curLang === 'ar' ? 'en' : 'ar' });
    });

    els.optEnabled.addEventListener('change', () => update({ enabled: els.optEnabled.checked }));
    els.optAlwaysShow.addEventListener('change', () => update({ alwaysShow: els.optAlwaysShow.checked }));
    els.optRememberVolume.addEventListener('change', () => update({ rememberVolume: els.optRememberVolume.checked }));
    els.optEnableShortcuts.addEventListener('change', () => update({ enableShortcuts: els.optEnableShortcuts.checked }));
    els.optShowOsd.addEventListener('change', () => update({ showOsd: els.optShowOsd.checked }));
    els.optDisableLoop.addEventListener('change', () => update({ disableLoop: els.optDisableLoop.checked }));

    els.skipBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.getAttribute('data-skip'));
        update({ skipSeconds: val });
      });
    });

    els.posBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const pos = btn.getAttribute('data-pos');
        update({ position: pos });
      });
    });

    els.resetBtn.addEventListener('click', async () => {
      const next = await StorageAdapter.resetSettings();
      render(next);
      showToast(getStrings(next.language).resetDone);
    });
  }

  StorageAdapter.getSettings().then((settings) => {
    render(settings);
    bindEvents();
  });

  StorageAdapter.onSettingsChanged((next) => {
    render(next);
  });
})();
