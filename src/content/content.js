(function initIGVCContent(root) {
  'use strict';

  if (root.__IGVC_INITIALIZED__) {
    return;
  }
  root.__IGVC_INITIALIZED__ = true;

  const shared = root.IGVCShared;
  if (!shared) {
    return;
  }

  const {
    DEFAULT_SETTINGS,
    SPEED_OPTIONS,
    clamp,
    formatTime,
    sanitizeSettings,
    getStrings,
    getExtensionApi,
    StorageAdapter
  } = shared;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const BAR_HEIGHT_ESTIMATE = 58;
  const DEFAULT_NATIVE_MUTE_CLEARANCE = 58;
  const NATIVE_MUTE_MIN_VIDEO_WIDTH = 260;
  const OCCLUSION_THROTTLE_MS = 120;
  const SCRUB_SEEK_THROTTLE_MS = 75;
  const VOLUME_SAVE_DEBOUNCE_MS = 250;
  const SCAN_DEBOUNCE_MS = 150;
  const TEMP_REVEAL_MS = 1600;
  const TOUCH_REVEAL_MS = 2500;

  let settings = sanitizeSettings(DEFAULT_SETTINGS);
  const audioSession = {
    userInteracted: false,
    desiredMuted: null, // null = not set yet; false = keep unmuted; true = user muted
    desiredVolume: 1,
    hasSessionVolume: false,
    lastUserClickAt: 0,
    lastClickWasNativeMute: false
  };
  let shadowHost = null;
  let shadowRoot = null;
  let layerEl = null;
  let controllers = new Map();
  let pointerPos = { x: -1, y: -1 };
  let rafId = null;
  let lastOcclusionCheckAt = 0;
  let occlusionCache = new WeakMap();
  let volumeSaveTimer = null;
  let scanTimer = null;
  let mutationObserver = null;

  // ---------------------------------------------------------------------------
  // Safe DOM & SVG helpers (zero innerHTML / zero style attribute strings)
  // ---------------------------------------------------------------------------
  function createEl(tag, className, attrs) {
    const el = document.createElement(tag);
    if (className) {
      el.className = className;
    }
    if (attrs) {
      const keys = Object.keys(attrs);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (attrs[k] !== undefined && attrs[k] !== null) {
          el.setAttribute(k, String(attrs[k]));
        }
      }
    }
    return el;
  }

  function createSvgIcon(paths, viewBox) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', viewBox || '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < paths.length; i++) {
      const spec = paths[i];
      const node = document.createElementNS(SVG_NS, spec.tag || 'path');
      const keys = Object.keys(spec);
      for (let j = 0; j < keys.length; j++) {
        const k = keys[j];
        if (k !== 'tag') {
          node.setAttribute(k, String(spec[k]));
        }
      }
      svg.appendChild(node);
    }
    return svg;
  }

  const ICONS = {
    play: () => createSvgIcon([{ d: 'M8 5v14l11-7z', fill: 'currentColor' }]),
    pause: () => createSvgIcon([
      { d: 'M6 5h4v14H6z', fill: 'currentColor' },
      { d: 'M14 5h4v14h-4z', fill: 'currentColor' }
    ]),
    rewind: () => createSvgIcon([
      { d: 'M11 18V6l-8.5 6 8.5 6zm.5-6l8.5 6V6l-8.5 6z', fill: 'currentColor' }
    ]),
    forward: () => createSvgIcon([
      { d: 'M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z', fill: 'currentColor' }
    ]),
    volumeHigh: () => createSvgIcon([
      { d: 'M3 9v6h4l5 5V4L7 9H3z', fill: 'currentColor' },
      { d: 'M15.5 8.5a5 5 0 0 1 0 7', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' },
      { d: 'M18.5 5.5a9 9 0 0 1 0 13', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' }
    ]),
    volumeMuted: () => createSvgIcon([
      { d: 'M3 9v6h4l5 5V4L7 9H3z', fill: 'currentColor' },
      { d: 'M16 9l5 6m0-6l-5 6', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' }
    ]),
    pip: () => createSvgIcon([
      { tag: 'rect', x: '3', y: '5', width: '18', height: '14', rx: '2', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' },
      { tag: 'rect', x: '11', y: '11', width: '8', height: '6', rx: '1', fill: 'currentColor' }
    ]),
    fullscreen: () => createSvgIcon([
      { d: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
    ]),
    exitFullscreen: () => createSvgIcon([
      { d: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
    ])
  };

  function replaceIcon(el, iconFactory) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
    el.appendChild(iconFactory());
  }

  function formatSpeed(rate) {
    const num = Number(rate);
    if (!Number.isFinite(num)) return '1x';
    return (Math.round(num * 100) / 100) + 'x';
  }

  // ---------------------------------------------------------------------------
  // Pure geometry, clipping, occlusion, and active-video helpers
  // ---------------------------------------------------------------------------
  function getViewport() {
    const width = Number(root.innerWidth) || (document.documentElement && document.documentElement.clientWidth) || 1280;
    const height = Number(root.innerHeight) || (document.documentElement && document.documentElement.clientHeight) || 720;
    return { left: 0, top: 0, right: width, bottom: height, width, height };
  }

  function safeComputedStyle(el) {
    try {
      return typeof root.getComputedStyle === 'function' ? root.getComputedStyle(el) : null;
    } catch (_) {
      return null;
    }
  }

  function parseRgbaAlpha(colorStr) {
    if (!colorStr || colorStr === 'transparent') return 0;
    const str = String(colorStr).trim().toLowerCase();
    const rgbaMatch = str.match(/^rgba?\(([^)]+)\)$/);
    if (!rgbaMatch) {
      return 1;
    }
    const parts = rgbaMatch[1].split(/[,\s/]+/).filter(Boolean);
    if (parts.length >= 4) {
      const a = Number(parts[3]);
      return Number.isFinite(a) ? a : 1;
    }
    return 1;
  }

  function computeClippedRect(video, viewport) {
    if (!video || typeof video.getBoundingClientRect !== 'function') {
      return null;
    }
    const vp = viewport || getViewport();
    const full = video.getBoundingClientRect();
    if (!full || full.width <= 0 || full.height <= 0) {
      return null;
    }

    const vStyle = safeComputedStyle(video);
    if (vStyle && (vStyle.display === 'none' || vStyle.visibility === 'hidden' || vStyle.opacity === '0')) {
      return null;
    }

    let left = full.left;
    let top = full.top;
    let right = full.right;
    let bottom = full.bottom;

    let node = video.parentElement;
    let depth = 0;
    while (node && depth < 16 && node !== document.documentElement) {
      const cs = safeComputedStyle(node);
      if (cs) {
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') {
          return null;
        }
        const clips = (
          cs.overflow === 'hidden' || cs.overflow === 'clip' || cs.overflow === 'scroll' || cs.overflow === 'auto' ||
          cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.overflowX === 'scroll' || cs.overflowX === 'auto' ||
          cs.overflowY === 'hidden' || cs.overflowY === 'clip' || cs.overflowY === 'scroll' || cs.overflowY === 'auto'
        );
        if (clips && typeof node.getBoundingClientRect === 'function') {
          const ar = node.getBoundingClientRect();
          if (ar && ar.width > 0 && ar.height > 0) {
            left = Math.max(left, ar.left);
            top = Math.max(top, ar.top);
            right = Math.min(right, ar.right);
            bottom = Math.min(bottom, ar.bottom);
          } else {
            return null;
          }
        }
      }
      node = node.parentElement;
      depth++;
    }

    left = Math.max(left, vp.left);
    top = Math.max(top, vp.top);
    right = Math.min(right, vp.right);
    bottom = Math.min(bottom, vp.bottom);

    const width = right - left;
    const height = bottom - top;
    if (width <= 0 || height <= 0) {
      return null;
    }

    const fullArea = full.width * full.height;
    const clippedArea = width * height;
    const visibleRatio = fullArea > 0 ? clippedArea / fullArea : 0;

    return { left, top, right, bottom, width, height, visibleRatio };
  }

  function isElementInside(el, ancestor) {
    if (!el || !ancestor) return false;
    if (el === ancestor) return true;
    if (typeof ancestor.contains === 'function') {
      return ancestor.contains(el);
    }
    let cur = el.parentElement;
    while (cur) {
      if (cur === ancestor) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function getTopmostDialog(doc) {
    const d = doc || document;
    if (!d || typeof d.querySelectorAll !== 'function') return null;
    const dialogs = d.querySelectorAll('[role="dialog"]');
    if (!dialogs || dialogs.length === 0) return null;
    for (let i = dialogs.length - 1; i >= 0; i--) {
      const dlg = dialogs[i];
      const cs = safeComputedStyle(dlg);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) {
        continue;
      }
      const r = typeof dlg.getBoundingClientRect === 'function' ? dlg.getBoundingClientRect() : null;
      if (r && r.width > 40 && r.height > 40) {
        return dlg;
      }
    }
    return null;
  }

  function isVideoOccluded(video, clippedRect, hostEl, doc) {
    const d = doc || document;
    if (!video || !clippedRect) return true;

    const topDialog = getTopmostDialog(d);
    if (topDialog && !isElementInside(video, topDialog)) {
      return true;
    }

    if (d && typeof d.elementsFromPoint === 'function') {
      const cx = clippedRect.left + clippedRect.width / 2;
      const cy = clippedRect.top + clippedRect.height / 2;
      let hits = [];
      try {
        hits = d.elementsFromPoint(cx, cy) || [];
      } catch (_) {
        hits = [];
      }
      for (let i = 0; i < hits.length; i++) {
        const hit = hits[i];
        if (!hit || hit === hostEl || isElementInside(hit, hostEl)) {
          continue;
        }
        if (hit === video) {
          return false;
        }
        if (isElementInside(hit, video) || isElementInside(video, hit)) {
          continue;
        }
        const cs = safeComputedStyle(hit);
        if (!cs || cs.pointerEvents === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') {
          continue;
        }
        const alpha = parseRgbaAlpha(cs.backgroundColor);
        if (alpha > 0.5) {
          return true;
        }
      }
    }

    return false;
  }

  function detectNativeMuteRightInset(video, clippedRect) {
    if (!video || !clippedRect || clippedRect.width < NATIVE_MUTE_MIN_VIDEO_WIDTH) {
      return 0;
    }
    let container = video.parentElement;
    let matchedContainer = null;
    let depth = 0;
    while (container && depth < 6 && container !== document.body && container !== document.documentElement) {
      if (typeof container.getBoundingClientRect === 'function') {
        const cr = container.getBoundingClientRect();
        if (cr && cr.width > 0 && cr.width <= clippedRect.width + 80) {
          matchedContainer = container;
        } else if (cr && cr.width > clippedRect.width + 80) {
          break;
        }
      }
      container = container.parentElement;
      depth++;
    }
    if (!matchedContainer || typeof matchedContainer.querySelectorAll !== 'function') {
      return 0;
    }
    const buttons = matchedContainer.querySelectorAll('button, [role="button"]');
    let bestInset = 0;
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i];
      if (!btn || btn === shadowHost || isElementInside(btn, shadowHost)) continue;
      if (typeof btn.getBoundingClientRect !== 'function') continue;
      const cs = safeComputedStyle(btn);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) {
        continue;
      }
      const r = btn.getBoundingClientRect();
      if (!r || r.width < 18 || r.width > 64 || r.height < 18 || r.height > 64) {
        continue;
      }
      const inBottomRight = (
        r.right >= clippedRect.right - 36 &&
        r.right <= clippedRect.right + 6 &&
        r.bottom >= clippedRect.bottom - 68 &&
        r.bottom <= clippedRect.bottom + 6 &&
        r.left > clippedRect.left + clippedRect.width * 0.65
      );
      if (inBottomRight) {
        const needed = clamp(Math.ceil(clippedRect.right - r.left + 10), 52, 78);
        if (needed > bestInset) {
          bestInset = needed;
        }
      }
    }
    return bestInset;
  }

  function isBottomRightButtonTarget(target) {
    let cur = target;
    let depth = 0;
    while (cur && depth < 4 && cur !== document.body && cur !== document.documentElement) {
      const tag = String(cur.tagName || '').toUpperCase();
      const role = typeof cur.getAttribute === 'function' ? cur.getAttribute('role') : null;
      if ((tag === 'BUTTON' || role === 'button') && typeof cur.getBoundingClientRect === 'function') {
        const r = cur.getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0) {
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          let matched = false;
          controllers.forEach((ctrl) => {
            if (matched || !ctrl.lastClipped || ctrl.occluded) return;
            const c = ctrl.lastClipped;
            if (cx >= c.right - 72 && cx <= c.right + 8 && cy >= c.bottom - 72 && cy <= c.bottom + 8) {
              matched = true;
            }
          });
          if (matched) return true;
        }
      }
      cur = cur.parentElement;
      depth++;
    }
    return false;
  }

  function computeBarGeometry(clippedRect, currentSettings, pathname, detectedRightInset) {
    if (!clippedRect || clippedRect.width < 150 || clippedRect.height < 100 || clippedRect.visibleRatio < 0.4) {
      return { visible: false, x: -9999, y: -9999, width: 0, menuDown: false, osdX: -9999, osdY: -9999, compact: false, mini: false, rightInset: 0 };
    }

    const s = currentSettings || settings;
    const path = typeof pathname === 'string' ? pathname : ((root.location && root.location.pathname) || '');
    const leftInset = 8;
    const isStories = path.startsWith('/stories/');
    const isDirect = path.startsWith('/direct/');
    const reserveNativeMute = (
      s.position !== 'top' &&
      !(s.position === 'auto' && isStories) &&
      !isDirect &&
      clippedRect.width >= NATIVE_MUTE_MIN_VIDEO_WIDTH
    );
    let rightInset = leftInset;
    if (reserveNativeMute) {
      const targetInset = Number(detectedRightInset) > 0 ? Number(detectedRightInset) : DEFAULT_NATIVE_MUTE_CLEARANCE;
      const maxAllowed = Math.max(leftInset, Math.floor(clippedRect.width - leftInset - 150));
      rightInset = Math.min(targetInset, maxAllowed);
    }

    const width = Math.max(0, Math.round(clippedRect.width - leftInset - rightInset));
    if (width < 120) {
      return { visible: false, x: -9999, y: -9999, width: 0, menuDown: false, osdX: -9999, osdY: -9999, compact: false, mini: false, rightInset };
    }

    const x = Math.round(clippedRect.left + leftInset);
    const osdX = Math.round(clippedRect.left + clippedRect.width / 2);
    const osdY = Math.round(clippedRect.top + clippedRect.height / 2);

    let y;
    let menuDown = false;
    if (s.position === 'top') {
      y = Math.round(clippedRect.top + leftInset);
      menuDown = true;
    } else {
      const clearance = (s.position === 'auto' && isStories) ? 64 : leftInset;
      const desiredY = clippedRect.bottom - BAR_HEIGHT_ESTIMATE - clearance;
      y = Math.round(Math.max(clippedRect.top + 6, desiredY));
    }

    if (y + 34 > clippedRect.bottom) {
      return { visible: false, x: -9999, y: -9999, width: 0, menuDown: false, osdX, osdY, compact: false, mini: false, rightInset };
    }

    return {
      visible: true,
      x,
      y,
      width,
      menuDown,
      osdX,
      osdY,
      compact: width < 340,
      mini: width < 245,
      rightInset
    };
  }

  function pointInRect(pt, rect) {
    if (!pt || !rect) return false;
    return pt.x >= rect.left && pt.x <= rect.right && pt.y >= rect.top && pt.y <= rect.bottom;
  }

  function getActiveVideo(controllerMap, pt, doc) {
    const list = controllerMap instanceof Map ? Array.from(controllerMap.values()) : Array.from(controllerMap || []);
    const d = doc || document;
    const fsEl = d && (d.fullscreenElement || d.webkitFullscreenElement || null);
    if (fsEl) {
      const fsCtrl = list.find((c) => c && c.video === fsEl);
      if (fsCtrl) return fsCtrl;
    }

    const candidates = list.filter((c) => c && c.lastClipped && c.lastGeometry && c.lastGeometry.visible && !c.occluded);
    if (candidates.length === 0) return null;

    // 1. Hovered video rect or bar
    if (pt && pt.x >= 0 && pt.y >= 0) {
      const hovered = candidates.filter((c) => pointInRect(pt, c.lastClipped) || c.barHovered);
      if (hovered.length > 0) {
        hovered.sort((a, b) => (b.lastClipped.width * b.lastClipped.height) - (a.lastClipped.width * a.lastClipped.height));
        return hovered[0];
      }
    }

    const topDialog = getTopmostDialog(d);
    const vp = getViewport();
    const vpCx = vp.width / 2;
    const vpCy = vp.height / 2;

    function score(ctrl) {
      const area = ctrl.lastClipped.width * ctrl.lastClipped.height;
      const cx = ctrl.lastClipped.left + ctrl.lastClipped.width / 2;
      const cy = ctrl.lastClipped.top + ctrl.lastClipped.height / 2;
      const dist = Math.hypot(cx - vpCx, cy - vpCy);
      return area - dist * 120;
    }

    // 2 & 3. Topmost dialog videos (playing first, then largest)
    if (topDialog) {
      const inDialog = candidates.filter((c) => isElementInside(c.video, topDialog));
      if (inDialog.length > 0) {
        const playingInDialog = inDialog.filter((c) => !c.video.paused);
        const pool = playingInDialog.length > 0 ? playingInDialog : inDialog;
        pool.sort((a, b) => score(b) - score(a));
        return pool[0];
      }
    }

    // 4. Playing visible video with best score
    const playing = candidates.filter((c) => !c.video.paused);
    const finalPool = playing.length > 0 ? playing : candidates;
    finalPool.sort((a, b) => score(b) - score(a));
    return finalPool[0];
  }

  // ---------------------------------------------------------------------------
  // Shadow DOM Portal
  // ---------------------------------------------------------------------------
  function ensureShadowHost() {
    if (shadowHost && shadowHost.isConnected && shadowRoot && layerEl) {
      return true;
    }
    const mountTarget = document.documentElement || document.body;
    if (!mountTarget) {
      return false;
    }

    shadowHost = createEl('div', null, { id: 'igvc-shadow-host', 'aria-hidden': 'false' });
    if (typeof shadowHost.attachShadow === 'function') {
      shadowRoot = shadowHost.attachShadow({ mode: 'open' });
    } else {
      shadowRoot = shadowHost;
    }

    // Load stylesheet safely across Chromium, Firefox, Safari, and Userscript
    const inlineCss = typeof root.__IGVC_INLINE_CSS__ === 'string' ? root.__IGVC_INLINE_CSS__ : null;
    if (inlineCss) {
      let adopted = false;
      try {
        if (typeof root.CSSStyleSheet === 'function' && shadowRoot.adoptedStyleSheets !== undefined) {
          const sheet = new root.CSSStyleSheet();
          if (typeof sheet.replaceSync === 'function') {
            sheet.replaceSync(inlineCss);
            shadowRoot.adoptedStyleSheets = [sheet];
            adopted = true;
          }
        }
      } catch (_) {
        adopted = false;
      }
      if (!adopted) {
        const styleEl = createEl('style');
        styleEl.textContent = inlineCss;
        shadowRoot.appendChild(styleEl);
      }
    } else {
      const api = getExtensionApi();
      const cssUrl = api && api.runtime && typeof api.runtime.getURL === 'function'
        ? api.runtime.getURL('src/content/overlay.css')
        : 'src/content/overlay.css';
      const linkEl = createEl('link', null, { rel: 'stylesheet', href: cssUrl });
      shadowRoot.appendChild(linkEl);
    }

    layerEl = createEl('div', 'igvc-layer');
    shadowRoot.appendChild(layerEl);
    mountTarget.appendChild(shadowHost);
    return true;
  }

  function removeShadowHost() {
    if (shadowHost && shadowHost.parentNode) {
      shadowHost.parentNode.removeChild(shadowHost);
    }
    shadowHost = null;
    shadowRoot = null;
    layerEl = null;
  }

  // ---------------------------------------------------------------------------
  // Volume save debounce
  // ---------------------------------------------------------------------------
  function scheduleSaveVolume(vol) {
    if (!settings.rememberVolume) return;
    if (volumeSaveTimer) {
      clearTimeout(volumeSaveTimer);
    }
    volumeSaveTimer = setTimeout(() => {
      volumeSaveTimer = null;
      StorageAdapter.saveSettings({ savedVolume: clamp(vol, 0, 1) });
    }, VOLUME_SAVE_DEBOUNCE_MS);
  }

  // ---------------------------------------------------------------------------
  // VideoController
  // ---------------------------------------------------------------------------
  class VideoController {
    constructor(video) {
      this.video = video;
      this.destroyed = false;
      this.videoHovered = false;
      this.barHovered = false;
      this.tempRevealActive = false;
      this.tempRevealTimer = null;
      this.isScrubbing = false;
      this.scrubWasPlaying = false;
      this.lastScrubSeekAt = 0;
      this.osdTimer = null;
      this.lastClipped = null;
      this.lastGeometry = null;
      this.occluded = false;
      this.nativeRightInset = null;
      this.originalLoop = video.loop;
      this.menuOpen = false;
      this.isFullscreenOwner = false;
      this._fsSavedStyles = null;
      this.isApplyingAudio = false;
      this.sourceActivatedAt = Date.now();
      this.lastSourceKey = video.currentSrc || video.src || '';
      this.audioEnforceCount = 0;
      this.audioEnforceWindowAt = Date.now();

      this.buildDom();
      this.applyInitialPreferences();
      this.bindEvents();
      this.updateLabels();
      this.syncPlaybackState();
      this.syncProgress();
      this.syncVolume();
      this.syncSpeed();
      this.syncPipVisibility();
      this.updateVisibility();
    }

    buildDom() {
      this.wrapEl = createEl('div', 'igvc-bar-wrap');
      this.barEl = createEl('div', 'igvc-bar', { role: 'group' });

      // Progress scrubber
      this.progressWrap = createEl('div', 'igvc-progress-wrap', {
        role: 'slider',
        tabindex: '0',
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-valuenow': '0'
      });
      this.progressTrack = createEl('div', 'igvc-progress-track');
      this.bufferedEl = createEl('div', 'igvc-progress-buffered');
      this.playedEl = createEl('div', 'igvc-progress-played');
      this.thumbEl = createEl('div', 'igvc-progress-thumb');
      this.hoverTimeEl = createEl('div', 'igvc-hover-time');
      this.hoverTimeEl.textContent = '0:00';

      this.progressTrack.appendChild(this.bufferedEl);
      this.progressTrack.appendChild(this.playedEl);
      this.progressWrap.appendChild(this.progressTrack);
      this.progressWrap.appendChild(this.thumbEl);
      this.progressWrap.appendChild(this.hoverTimeEl);

      // Controls row
      this.controlsEl = createEl('div', 'igvc-controls');

      this.playBtn = createEl('button', 'igvc-btn igvc-btn-play', { type: 'button' });
      this.playBtn.appendChild(ICONS.play());

      this.rewindBtn = createEl('button', 'igvc-btn igvc-btn-skip igvc-btn-rewind', { type: 'button' });
      this.rewindBtn.appendChild(ICONS.rewind());
      this.rewindLabel = createEl('span', 'igvc-skip-label');
      this.rewindBtn.appendChild(this.rewindLabel);

      this.forwardBtn = createEl('button', 'igvc-btn igvc-btn-skip igvc-btn-forward', { type: 'button' });
      this.forwardLabel = createEl('span', 'igvc-skip-label');
      this.forwardBtn.appendChild(this.forwardLabel);
      this.forwardBtn.appendChild(ICONS.forward());

      this.timeEl = createEl('span', 'igvc-time');
      this.timeEl.textContent = '0:00 / 0:00';

      this.spacerEl = createEl('span', 'igvc-spacer');

      this.volumeGroup = createEl('div', 'igvc-volume-group');
      this.muteBtn = createEl('button', 'igvc-btn igvc-btn-mute', { type: 'button' });
      this.muteBtn.appendChild(ICONS.volumeHigh());
      this.volumeSliderWrap = createEl('div', 'igvc-volume-slider-wrap');
      this.volumeSlider = createEl('input', 'igvc-volume-slider', {
        type: 'range',
        min: '0',
        max: '1',
        step: '0.01',
        value: '1'
      });
      this.volumeSliderWrap.appendChild(this.volumeSlider);
      this.volumeGroup.appendChild(this.muteBtn);
      this.volumeGroup.appendChild(this.volumeSliderWrap);

      this.speedWrap = createEl('div', 'igvc-speed-wrap');
      this.speedBtn = createEl('button', 'igvc-btn igvc-btn-speed', {
        type: 'button',
        'aria-haspopup': 'true',
        'aria-expanded': 'false'
      });
      this.speedBtn.textContent = '1x';
      this.speedMenu = createEl('div', 'igvc-speed-menu', { role: 'menu' });
      this.speedOptionEls = [];
      for (let i = 0; i < SPEED_OPTIONS.length; i++) {
        const rate = SPEED_OPTIONS[i];
        const opt = createEl('button', 'igvc-speed-option', {
          type: 'button',
          role: 'menuitem',
          'data-rate': String(rate)
        });
        opt.textContent = formatSpeed(rate);
        this.speedOptionEls.push(opt);
        this.speedMenu.appendChild(opt);
      }
      this.speedWrap.appendChild(this.speedBtn);
      this.speedWrap.appendChild(this.speedMenu);

      this.pipBtn = createEl('button', 'igvc-btn igvc-btn-pip', { type: 'button' });
      this.pipBtn.appendChild(ICONS.pip());

      this.fsBtn = createEl('button', 'igvc-btn igvc-btn-fs', { type: 'button' });
      this.fsBtn.appendChild(ICONS.fullscreen());

      this.controlsEl.appendChild(this.playBtn);
      this.controlsEl.appendChild(this.rewindBtn);
      this.controlsEl.appendChild(this.forwardBtn);
      this.controlsEl.appendChild(this.timeEl);
      this.controlsEl.appendChild(this.spacerEl);
      this.controlsEl.appendChild(this.volumeGroup);
      this.controlsEl.appendChild(this.speedWrap);
      this.controlsEl.appendChild(this.pipBtn);
      this.controlsEl.appendChild(this.fsBtn);

      this.barEl.appendChild(this.progressWrap);
      this.barEl.appendChild(this.controlsEl);
      this.wrapEl.appendChild(this.barEl);

      this.osdEl = createEl('div', 'igvc-osd', { 'aria-live': 'polite' });

      if (layerEl) {
        layerEl.appendChild(this.wrapEl);
        layerEl.appendChild(this.osdEl);
      }
    }

    isCurrentlyVisible() {
      if (this.lastClipped !== null) {
        return Boolean(this.lastClipped && !this.occluded);
      }
      const clipped = computeClippedRect(this.video, getViewport());
      if (!clipped) return false;
      return !isVideoOccluded(this.video, clipped, shadowHost, document);
    }

    checkSourceChange() {
      const srcKey = this.video.currentSrc || this.video.src || '';
      if (srcKey !== this.lastSourceKey) {
        this.lastSourceKey = srcKey;
        this.sourceActivatedAt = Date.now();
        this.audioEnforceCount = 0;
      }
    }

    applyDesiredAudio(allowUnmute) {
      if (!settings.rememberVolume || this.destroyed) return;
      const now = Date.now();
      if (now - this.audioEnforceWindowAt > 1000) {
        this.audioEnforceWindowAt = now;
        this.audioEnforceCount = 0;
      }
      if (this.audioEnforceCount >= 8) return;

      this.isApplyingAudio = true;
      try {
        if (Number.isFinite(audioSession.desiredVolume)) {
          const targetVol = clamp(audioSession.desiredVolume, 0, 1);
          const curVol = Number(this.video.volume);
          if (!Number.isFinite(curVol) || Math.abs(curVol - targetVol) > 0.01) {
            try {
              this.video.volume = targetVol;
            } catch (_) {
              // Read-only volume on iOS Safari
            }
          }
        }
        if (
          allowUnmute &&
          audioSession.userInteracted &&
          audioSession.desiredMuted === false &&
          !this.video.paused &&
          this.isCurrentlyVisible() &&
          this.video.muted
        ) {
          this.video.muted = false;
          this.audioEnforceCount++;
          this.syncVolume();
        }
      } finally {
        this.isApplyingAudio = false;
      }
    }

    applyInitialPreferences() {
      if (settings.rememberVolume) {
        if (!audioSession.hasSessionVolume && Number.isFinite(settings.savedVolume)) {
          audioSession.desiredVolume = clamp(settings.savedVolume, 0, 1);
        }
        this.applyDesiredAudio(!this.video.paused);
      }
      if (settings.defaultSpeed !== 1) {
        try {
          this.video.playbackRate = settings.defaultSpeed;
        } catch (_) {
          // Ignore
        }
      }
      this.applyLoopSetting();
    }

    applyLoopSetting() {
      if (settings.disableLoop) {
        if (this.video.loop) {
          this.originalLoop = true;
        }
        this.video.loop = false;
      } else {
        this.video.loop = Boolean(this.originalLoop);
      }
    }

    stopEvent(e) {
      if (e && typeof e.stopPropagation === 'function') {
        e.stopPropagation();
      }
    }

    bindEvents() {
      this._onMediaPlay = () => {
        this.checkSourceChange();
        this.applyDesiredAudio(true);
        this.syncPlaybackState();
        this.updateVisibility();
      };
      this._onMediaPause = () => {
        this.syncPlaybackState();
        this.updateVisibility();
      };
      this._onMediaProgress = () => this.syncProgress();
      this._onMediaVolume = () => {
        if (this.isApplyingAudio) {
          this.syncVolume();
          return;
        }
        const now = Date.now();
        const sinceSource = now - this.sourceActivatedAt;
        const sinceClick = now - audioSession.lastUserClickAt;
        const isMuted = Boolean(this.video.muted);
        const vol = Number(this.video.volume);

        if (!isMuted && Number.isFinite(vol) && vol > 0) {
          if (
            settings.rememberVolume &&
            audioSession.desiredMuted === false &&
            sinceSource < 800 &&
            Math.abs(vol - audioSession.desiredVolume) > 0.02 &&
            sinceClick > 350
          ) {
            this.applyDesiredAudio(true);
            return;
          }
          audioSession.userInteracted = true;
          audioSession.desiredMuted = false;
          audioSession.desiredVolume = clamp(vol, 0, 1);
          audioSession.hasSessionVolume = true;
          scheduleSaveVolume(audioSession.desiredVolume);
        } else if (isMuted) {
          if (settings.rememberVolume && audioSession.userInteracted && audioSession.desiredMuted === false) {
            if (audioSession.lastClickWasNativeMute && sinceClick <= 450) {
              audioSession.desiredMuted = true;
            } else if (!this.video.paused && this.isCurrentlyVisible() && (sinceSource < 900 || sinceClick > 450)) {
              this.applyDesiredAudio(true);
              return;
            } else if (sinceClick <= 450 && sinceSource >= 900) {
              audioSession.desiredMuted = true;
            }
          }
        }
        this.syncVolume();
      };
      this._onMediaRate = () => this.syncSpeed();
      this._onMediaMeta = () => {
        this.checkSourceChange();
        this.applyDesiredAudio(!this.video.paused);
        this.syncProgress();
        this.syncPipVisibility();
      };
      this._onMediaEnded = () => {
        this.syncPlaybackState();
        this.updateVisibility();
      };

      const v = this.video;
      v.addEventListener('play', this._onMediaPlay);
      v.addEventListener('playing', this._onMediaPlay);
      v.addEventListener('pause', this._onMediaPause);
      v.addEventListener('ended', this._onMediaEnded);
      v.addEventListener('timeupdate', this._onMediaProgress);
      v.addEventListener('progress', this._onMediaProgress);
      v.addEventListener('durationchange', this._onMediaMeta);
      v.addEventListener('loadedmetadata', this._onMediaMeta);
      v.addEventListener('loadstart', this._onMediaMeta);
      v.addEventListener('canplay', this._onMediaMeta);
      v.addEventListener('emptied', this._onMediaMeta);
      v.addEventListener('seeking', this._onMediaProgress);
      v.addEventListener('seeked', this._onMediaProgress);
      v.addEventListener('waiting', this._onMediaProgress);
      v.addEventListener('volumechange', this._onMediaVolume);
      v.addEventListener('ratechange', this._onMediaRate);

      // Bar hover & click isolation
      this._onBarEnter = () => {
        this.barHovered = true;
        this.updateVisibility();
      };
      this._onBarLeave = () => {
        this.barHovered = false;
        this.updateVisibility();
      };
      this._onBarPointerStop = (e) => {
        this.stopEvent(e);
      };
      this.barEl.addEventListener('pointerenter', this._onBarEnter);
      this.barEl.addEventListener('pointerleave', this._onBarLeave);
      this.barEl.addEventListener('click', this._onBarPointerStop);
      this.barEl.addEventListener('dblclick', this._onBarPointerStop);
      this.barEl.addEventListener('mousedown', this._onBarPointerStop);
      this.barEl.addEventListener('pointerdown', this._onBarPointerStop);

      // Buttons
      this._onPlayClick = (e) => {
        this.stopEvent(e);
        this.togglePlay();
      };
      this._onRewindClick = (e) => {
        this.stopEvent(e);
        this.seekBy(-settings.skipSeconds);
      };
      this._onForwardClick = (e) => {
        this.stopEvent(e);
        this.seekBy(settings.skipSeconds);
      };
      this._onMuteClick = (e) => {
        this.stopEvent(e);
        this.toggleMute();
      };
      this._onVolumeInput = (e) => {
        this.stopEvent(e);
        this.setVolume(Number(this.volumeSlider.value));
      };
      this._onSpeedBtnClick = (e) => {
        this.stopEvent(e);
        this.toggleSpeedMenu();
      };
      this._onPipClick = (e) => {
        this.stopEvent(e);
        this.togglePip();
      };
      this._onFsClick = (e) => {
        this.stopEvent(e);
        this.toggleFullscreen();
      };

      this.playBtn.addEventListener('click', this._onPlayClick);
      this.rewindBtn.addEventListener('click', this._onRewindClick);
      this.forwardBtn.addEventListener('click', this._onForwardClick);
      this.muteBtn.addEventListener('click', this._onMuteClick);
      this.volumeSlider.addEventListener('input', this._onVolumeInput);
      this.volumeSlider.addEventListener('change', this._onVolumeInput);
      this.speedBtn.addEventListener('click', this._onSpeedBtnClick);
      this.pipBtn.addEventListener('click', this._onPipClick);
      this.fsBtn.addEventListener('click', this._onFsClick);

      this._onSpeedOptionHandlers = [];
      for (let i = 0; i < this.speedOptionEls.length; i++) {
        const opt = this.speedOptionEls[i];
        const rate = SPEED_OPTIONS[i];
        const fn = (e) => {
          this.stopEvent(e);
          this.setSpeed(rate);
          this.closeSpeedMenu();
        };
        this._onSpeedOptionHandlers.push({ el: opt, fn });
        opt.addEventListener('click', fn);
      }

      // Scrubber pointer events
      this._onScrubDown = (e) => this.handleScrubStart(e);
      this._onProgressPointerMove = (e) => this.handleProgressPointerMove(e);
      this._onScrubUp = (e) => this.handleScrubEnd(e);
      this._onScrubHoverLeave = () => this.hideHoverPreview();

      this.progressWrap.addEventListener('pointerdown', this._onScrubDown);
      this.progressWrap.addEventListener('pointermove', this._onProgressPointerMove);
      this.progressWrap.addEventListener('pointerup', this._onScrubUp);
      this.progressWrap.addEventListener('pointercancel', this._onScrubUp);
      this.progressWrap.addEventListener('pointerleave', this._onScrubHoverLeave);

      // Fullscreenchange listener to toggle native controls & prevent vertical zoom/crop
      this._onFullscreenChange = () => {
        const fsEl = document.fullscreenElement || document.webkitFullscreenElement || null;
        if (fsEl === this.video) {
          this.isFullscreenOwner = true;
          this.video.controls = true;
          this.applyFullscreenVideoStyles();
        } else if (this.isFullscreenOwner) {
          this.isFullscreenOwner = false;
          this.video.controls = false;
          this.restoreFullscreenVideoStyles();
        }
        this.syncFullscreenIcon();
        this.updateLayout(false);
      };
      document.addEventListener('fullscreenchange', this._onFullscreenChange);
      document.addEventListener('webkitfullscreenchange', this._onFullscreenChange);
    }

    applyFullscreenVideoStyles() {
      if (this._fsSavedStyles) return;
      const st = this.video && this.video.style;
      if (!st || typeof st.setProperty !== 'function') return;
      const props = [
        ['object-fit', 'contain'],
        ['background-color', '#000000'],
        ['width', '100%'],
        ['height', '100%'],
        ['max-width', '100%'],
        ['max-height', '100%'],
        ['transform', 'none'],
        ['border-radius', '0']
      ];
      const saved = [];
      for (let i = 0; i < props.length; i++) {
        const [prop, val] = props[i];
        const prevVal = typeof st.getPropertyValue === 'function' ? st.getPropertyValue(prop) : '';
        const prevPrio = typeof st.getPropertyPriority === 'function' ? st.getPropertyPriority(prop) : '';
        saved.push([prop, prevVal, prevPrio]);
        st.setProperty(prop, val, 'important');
      }
      this._fsSavedStyles = saved;
    }

    restoreFullscreenVideoStyles() {
      if (!this._fsSavedStyles) return;
      const st = this.video && this.video.style;
      const saved = this._fsSavedStyles;
      this._fsSavedStyles = null;
      if (!st) return;
      for (let i = 0; i < saved.length; i++) {
        const [prop, prevVal, prevPrio] = saved[i];
        if (prevVal) {
          if (typeof st.setProperty === 'function') st.setProperty(prop, prevVal, prevPrio || '');
        } else if (typeof st.removeProperty === 'function') {
          st.removeProperty(prop);
        }
      }
    }

    updateLabels() {
      const s = getStrings(settings.language);
      const skip = settings.skipSeconds;

      this.barEl.setAttribute('aria-label', s.appSubtitle);
      this.progressWrap.setAttribute('aria-label', s.seekTimeline);
      this.rewindLabel.textContent = '-' + skip + s.skipUnit;
      this.forwardLabel.textContent = '+' + skip + s.skipUnit;
      this.rewindBtn.title = s.rewind.replace('{s}', String(skip));
      this.rewindBtn.setAttribute('aria-label', this.rewindBtn.title);
      this.forwardBtn.title = s.forward.replace('{s}', String(skip));
      this.forwardBtn.setAttribute('aria-label', this.forwardBtn.title);
      this.volumeSlider.setAttribute('aria-label', s.volume);
      this.speedBtn.title = s.speed;
      this.speedBtn.setAttribute('aria-label', s.speed);
      this.pipBtn.title = s.pip;
      this.pipBtn.setAttribute('aria-label', s.pip);
      this.syncPlaybackState();
      this.syncVolume();
      this.syncFullscreenIcon();
    }

    getDuration() {
      const d = Number(this.video.duration);
      return Number.isFinite(d) && d > 0 ? d : 0;
    }

    getPointerRatio(e) {
      const rect = this.progressWrap.getBoundingClientRect();
      if (!rect || rect.width <= 0) return 0;
      return clamp((e.clientX - rect.left) / rect.width, 0, 1);
    }

    handleHoverPreview(e) {
      const dur = this.getDuration();
      if (dur <= 0) {
        this.hideHoverPreview();
        return;
      }
      const ratio = this.getPointerRatio(e);
      this.hoverTimeEl.textContent = formatTime(ratio * dur);
      this.hoverTimeEl.style.left = (ratio * 100).toFixed(2) + '%';
      this.hoverTimeEl.classList.add('is-shown');
    }

    hideHoverPreview() {
      this.hoverTimeEl.classList.remove('is-shown');
    }

    handleScrubStart(e) {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') {
        return;
      }
      this.stopEvent(e);
      if (typeof e.preventDefault === 'function') {
        e.preventDefault();
      }
      const dur = this.getDuration();
      if (dur <= 0) return;

      this.isScrubbing = true;
      this.scrubWasPlaying = !this.video.paused;
      this.progressWrap.classList.add('is-scrubbing');
      this.updateVisibility();

      if (typeof this.progressWrap.setPointerCapture === 'function' && e.pointerId !== undefined) {
        try {
          this.progressWrap.setPointerCapture(e.pointerId);
        } catch (_) {
          // Ignore in simulated/unsupported envs
        }
      }

      if (this.scrubWasPlaying && typeof this.video.pause === 'function') {
        try {
          this.video.pause();
        } catch (_) {
          // Ignore
        }
      }

      const ratio = this.getPointerRatio(e);
      this.renderProgressRatio(ratio, dur);
      this.commitSeek(ratio * dur, true);
    }

    handleProgressPointerMove(e) {
      if (this.isScrubbing) {
        this.handleScrubMove(e);
        return;
      }
      this.handleHoverPreview(e);
    }

    handleScrubMove(e) {
      if (!this.isScrubbing) return;
      this.stopEvent(e);
      const dur = this.getDuration();
      if (dur <= 0) return;

      const ratio = this.getPointerRatio(e);
      this.renderProgressRatio(ratio, dur);
      this.handleHoverPreview(e);

      const now = Date.now();
      if (now - this.lastScrubSeekAt >= SCRUB_SEEK_THROTTLE_MS) {
        this.lastScrubSeekAt = now;
        this.commitSeek(ratio * dur, false);
      }
    }

    handleScrubEnd(e) {
      if (!this.isScrubbing) return;
      this.stopEvent(e);
      this.isScrubbing = false;
      this.progressWrap.classList.remove('is-scrubbing');

      if (typeof this.progressWrap.releasePointerCapture === 'function' && e.pointerId !== undefined) {
        try {
          this.progressWrap.releasePointerCapture(e.pointerId);
        } catch (_) {
          // Ignore
        }
      }

      const dur = this.getDuration();
      if (dur > 0) {
        const ratio = this.getPointerRatio(e);
        this.renderProgressRatio(ratio, dur);
        this.commitSeek(ratio * dur, true);
      }

      if (this.scrubWasPlaying && typeof this.video.play === 'function') {
        try {
          const p = this.video.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {
          // Ignore autoplay restriction errors
        }
      }
      this.scrubWasPlaying = false;
      this.updateVisibility();
    }

    commitSeek(targetTime, immediate) {
      const dur = this.getDuration();
      if (dur <= 0) return;
      const safeTarget = clamp(targetTime, 0, Math.max(0, dur));
      try {
        this.video.currentTime = safeTarget;
      } catch (_) {
        // Ignore media state errors
      }
      if (immediate) {
        this.lastScrubSeekAt = Date.now();
      }
    }

    renderProgressRatio(ratio, dur) {
      const pct = (clamp(ratio, 0, 1) * 100).toFixed(3) + '%';
      this.playedEl.style.width = pct;
      this.thumbEl.style.left = pct;
      this.progressWrap.setAttribute('aria-valuenow', String(Math.round(clamp(ratio, 0, 1) * 100)));
      this.timeEl.textContent = formatTime(ratio * dur) + ' / ' + formatTime(dur);
    }

    syncProgress() {
      if (this.isScrubbing) return;
      const dur = this.getDuration();
      const cur = Number(this.video.currentTime) || 0;
      const ratio = dur > 0 ? clamp(cur / dur, 0, 1) : 0;
      this.renderProgressRatio(ratio, dur);

      let bufferedEnd = 0;
      try {
        const buf = this.video.buffered;
        if (buf && buf.length > 0 && dur > 0) {
          for (let i = 0; i < buf.length; i++) {
            if (buf.start(i) <= cur && cur <= buf.end(i)) {
              bufferedEnd = buf.end(i);
              break;
            }
          }
          if (bufferedEnd === 0) {
            bufferedEnd = buf.end(buf.length - 1);
          }
        }
      } catch (_) {
        bufferedEnd = 0;
      }
      const bufPct = dur > 0 ? (clamp(bufferedEnd / dur, 0, 1) * 100).toFixed(2) + '%' : '0%';
      this.bufferedEl.style.width = bufPct;
    }

    syncPlaybackState() {
      const s = getStrings(settings.language);
      const isPaused = Boolean(this.video.paused);
      replaceIcon(this.playBtn, isPaused ? ICONS.play : ICONS.pause);
      const label = isPaused ? s.play : s.pause;
      this.playBtn.title = label;
      this.playBtn.setAttribute('aria-label', label);
    }

    syncVolume() {
      const s = getStrings(settings.language);
      const muted = Boolean(this.video.muted) || Number(this.video.volume) === 0;
      replaceIcon(this.muteBtn, muted ? ICONS.volumeMuted : ICONS.volumeHigh);
      const label = muted ? s.unmute : s.mute;
      this.muteBtn.title = label;
      this.muteBtn.setAttribute('aria-label', label);
      this.volumeSlider.value = muted ? '0' : String(clamp(this.video.volume, 0, 1));
    }

    syncSpeed() {
      const rate = Number(this.video.playbackRate) || 1;
      this.speedBtn.textContent = formatSpeed(rate);
      for (let i = 0; i < this.speedOptionEls.length; i++) {
        const opt = this.speedOptionEls[i];
        const optRate = SPEED_OPTIONS[i];
        opt.classList.toggle('is-active', Math.abs(optRate - rate) < 0.01);
      }
    }

    syncPipVisibility() {
      const supported = Boolean(
        document.pictureInPictureEnabled &&
        typeof this.video.requestPictureInPicture === 'function' &&
        !this.video.disablePictureInPicture
      );
      this.pipBtn.classList.toggle('is-hidden', !supported);
    }

    syncFullscreenIcon() {
      const s = getStrings(settings.language);
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement || null;
      const active = fsEl === this.video;
      replaceIcon(this.fsBtn, active ? ICONS.exitFullscreen : ICONS.fullscreen);
      const label = active ? s.exitFullscreen : s.fullscreen;
      this.fsBtn.title = label;
      this.fsBtn.setAttribute('aria-label', label);
    }

    // Actions
    togglePlay() {
      const s = getStrings(settings.language);
      if (this.video.paused) {
        try {
          const p = this.video.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {
          // Ignore
        }
        this.showOsd(s.osdPlaying);
      } else {
        try {
          this.video.pause();
        } catch (_) {
          // Ignore
        }
        this.showOsd(s.osdPaused);
      }
      this.syncPlaybackState();
      this.triggerTempReveal(TEMP_REVEAL_MS);
    }

    seekBy(deltaSeconds) {
      const dur = this.getDuration();
      const cur = Number(this.video.currentTime) || 0;
      const delta = Number(deltaSeconds) || 0;
      let target = cur + delta;
      if (delta > 0 && dur > 0) {
        // Avoid tripping auto-advance to next Reel/Story
        target = Math.min(target, Math.max(0, dur - 0.1));
      }
      target = Math.max(0, dur > 0 ? Math.min(target, dur) : target);

      try {
        this.video.currentTime = target;
      } catch (_) {
        // Ignore
      }
      this.syncProgress();
      const prefix = delta > 0 ? '+' : '';
      this.showOsd(prefix + Math.round(delta) + 's');
      this.triggerTempReveal(TEMP_REVEAL_MS);
    }

    seekToPercent(pct) {
      const dur = this.getDuration();
      if (dur <= 0) return;
      const safePct = clamp(pct, 0, 0.999);
      const target = dur * safePct;
      try {
        this.video.currentTime = target;
      } catch (_) {
        // Ignore
      }
      this.syncProgress();
      this.showOsd(Math.round(safePct * 100) + '%');
      this.triggerTempReveal(TEMP_REVEAL_MS);
    }

    toggleMute() {
      const s = getStrings(settings.language);
      audioSession.userInteracted = true;
      if (this.video.muted || this.video.volume === 0) {
        const restore = audioSession.desiredVolume > 0.05
          ? audioSession.desiredVolume
          : (settings.savedVolume > 0.05 ? settings.savedVolume : 1);
        audioSession.desiredMuted = false;
        audioSession.desiredVolume = clamp(restore, 0, 1);
        audioSession.hasSessionVolume = true;
        this.isApplyingAudio = true;
        try {
          if (this.video.volume === 0) {
            try {
              this.video.volume = audioSession.desiredVolume;
            } catch (_) {
              // Ignore read-only volume
            }
          } else {
            audioSession.desiredVolume = clamp(this.video.volume, 0, 1);
          }
          this.video.muted = false;
        } finally {
          this.isApplyingAudio = false;
        }
        scheduleSaveVolume(audioSession.desiredVolume);
        this.showOsd(s.osdUnmuted.replace('{v}', String(Math.round((this.video.volume || 1) * 100))));
      } else {
        audioSession.desiredMuted = true;
        this.isApplyingAudio = true;
        try {
          this.video.muted = true;
        } finally {
          this.isApplyingAudio = false;
        }
        this.showOsd(s.osdMuted);
      }
      this.syncVolume();
      this.triggerTempReveal(TEMP_REVEAL_MS);
    }

    setVolume(val) {
      const v = clamp(val, 0, 1);
      audioSession.userInteracted = true;
      if (v > 0) {
        audioSession.desiredMuted = false;
        audioSession.desiredVolume = v;
        audioSession.hasSessionVolume = true;
        scheduleSaveVolume(v);
      } else {
        audioSession.desiredMuted = true;
      }
      this.isApplyingAudio = true;
      try {
        this.video.volume = v;
        this.video.muted = v === 0;
      } catch (_) {
        // Ignore
      } finally {
        this.isApplyingAudio = false;
      }
      this.syncVolume();
      this.triggerTempReveal(TEMP_REVEAL_MS);
    }

    setSpeed(rate) {
      const num = clamp(rate, 0.25, 4);
      try {
        this.video.playbackRate = num;
      } catch (_) {
        // Ignore
      }
      this.syncSpeed();
      this.showOsd(formatSpeed(num));
      this.triggerTempReveal(TEMP_REVEAL_MS);
    }

    stepSpeed(direction) {
      const cur = Number(this.video.playbackRate) || 1;
      let idx = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < SPEED_OPTIONS.length; i++) {
        const diff = Math.abs(SPEED_OPTIONS[i] - cur);
        if (diff < bestDiff) {
          bestDiff = diff;
          idx = i;
        }
      }
      const nextIdx = clamp(idx + direction, 0, SPEED_OPTIONS.length - 1);
      this.setSpeed(SPEED_OPTIONS[nextIdx]);
    }

    toggleSpeedMenu() {
      this.menuOpen = !this.menuOpen;
      this.speedMenu.classList.toggle('is-open', this.menuOpen);
      this.speedBtn.setAttribute('aria-expanded', String(this.menuOpen));
      this.updateVisibility();
    }

    closeSpeedMenu() {
      if (!this.menuOpen) return;
      this.menuOpen = false;
      this.speedMenu.classList.remove('is-open');
      this.speedBtn.setAttribute('aria-expanded', 'false');
      this.updateVisibility();
    }

    async togglePip() {
      const s = getStrings(settings.language);
      try {
        if (document.pictureInPictureElement === this.video && typeof document.exitPictureInPicture === 'function') {
          await document.exitPictureInPicture();
        } else if (typeof this.video.requestPictureInPicture === 'function') {
          await this.video.requestPictureInPicture();
          this.showOsd(s.osdPip);
        }
      } catch (_) {
        // Ignore PiP rejection
      }
    }

    async toggleFullscreen() {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement || null;
      try {
        if (fsEl === this.video) {
          if (typeof document.exitFullscreen === 'function') {
            await document.exitFullscreen();
          } else if (typeof document.webkitExitFullscreen === 'function') {
            await document.webkitExitFullscreen();
          }
        } else if (typeof this.video.requestFullscreen === 'function') {
          await this.video.requestFullscreen();
        } else if (typeof this.video.webkitRequestFullscreen === 'function') {
          await this.video.webkitRequestFullscreen();
        } else if (typeof this.video.webkitEnterFullscreen === 'function') {
          this.video.webkitEnterFullscreen();
        }
      } catch (_) {
        // Ignore fullscreen rejection
      }
    }

    showOsd(text) {
      if (!settings.showOsd || !this.osdEl) return;
      this.osdEl.textContent = text;
      if (this.lastGeometry && this.lastGeometry.visible) {
        this.osdEl.style.transform = 'translate3d(' + this.lastGeometry.osdX + 'px, ' + this.lastGeometry.osdY + 'px, 0) translate(-50%, -50%) scale(1)';
      }
      this.osdEl.classList.add('is-shown');
      if (this.osdTimer) {
        clearTimeout(this.osdTimer);
      }
      this.osdTimer = setTimeout(() => {
        this.osdTimer = null;
        if (this.osdEl) {
          this.osdEl.classList.remove('is-shown');
        }
      }, 750);
    }

    shouldShowBar() {
      return Boolean(
        settings.alwaysShow ||
        this.videoHovered ||
        this.barHovered ||
        this.isScrubbing ||
        this.menuOpen ||
        this.tempRevealActive
      );
    }

    updateVisibility() {
      if (!this.wrapEl) return;
      if (this.wrapEl.classList.contains('is-hidden-slot')) {
        this.wrapEl.classList.remove('is-visible');
        return;
      }
      this.wrapEl.classList.toggle('is-visible', this.shouldShowBar());
    }

    setVideoHovered(hovered) {
      const next = Boolean(hovered);
      if (this.videoHovered !== next) {
        this.videoHovered = next;
        this.updateVisibility();
      }
    }

    triggerTempReveal(durationMs) {
      this.tempRevealActive = true;
      this.updateVisibility();
      if (this.tempRevealTimer) {
        clearTimeout(this.tempRevealTimer);
      }
      this.tempRevealTimer = setTimeout(() => {
        this.tempRevealTimer = null;
        this.tempRevealActive = false;
        this.updateVisibility();
      }, durationMs || TEMP_REVEAL_MS);
    }

    updateLayout(checkOcclusion) {
      if (this.destroyed || !settings.enabled) {
        this.hideSlot();
        return;
      }
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement || null;
      if (fsEl === this.video) {
        this.hideSlot();
        return;
      }
      const vp = getViewport();
      const clipped = computeClippedRect(this.video, vp);
      this.lastClipped = clipped;

      if (!clipped) {
        this.occluded = true;
        this.lastGeometry = null;
        this.hideSlot();
        return;
      }

      if (checkOcclusion || !occlusionCache.has(this.video)) {
        this.occluded = isVideoOccluded(this.video, clipped, shadowHost, document);
        occlusionCache.set(this.video, this.occluded);
      } else {
        this.occluded = Boolean(occlusionCache.get(this.video));
      }

      if (this.occluded) {
        this.lastGeometry = null;
        this.hideSlot();
        return;
      }

      if (checkOcclusion || this.nativeRightInset === null) {
        this.nativeRightInset = detectNativeMuteRightInset(this.video, clipped);
      }
      const geom = computeBarGeometry(
        clipped,
        settings,
        root.location && root.location.pathname,
        this.nativeRightInset
      );
      this.lastGeometry = geom;
      if (!geom.visible) {
        this.hideSlot();
        return;
      }

      this.wrapEl.classList.remove('is-hidden-slot');
      this.wrapEl.classList.toggle('is-compact', geom.compact);
      this.wrapEl.classList.toggle('is-mini', geom.mini);
      this.wrapEl.classList.toggle('menu-down', geom.menuDown);
      this.wrapEl.style.width = geom.width + 'px';
      this.wrapEl.style.transform = 'translate3d(' + geom.x + 'px, ' + geom.y + 'px, 0)';

      if (this.osdEl.classList.contains('is-shown')) {
        this.osdEl.style.transform = 'translate3d(' + geom.osdX + 'px, ' + geom.osdY + 'px, 0) translate(-50%, -50%) scale(1)';
      }

      this.videoHovered = Boolean(pointerPos.x >= 0 && pointerPos.y >= 0 && pointInRect(pointerPos, clipped));
      this.updateVisibility();
    }

    hideSlot() {
      this.videoHovered = false;
      this.wrapEl.classList.add('is-hidden-slot');
      this.wrapEl.classList.remove('is-visible');
      this.closeSpeedMenu();
    }

    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;

      if (this.tempRevealTimer) clearTimeout(this.tempRevealTimer);
      if (this.osdTimer) clearTimeout(this.osdTimer);

      const v = this.video;
      v.removeEventListener('play', this._onMediaPlay);
      v.removeEventListener('playing', this._onMediaPlay);
      v.removeEventListener('pause', this._onMediaPause);
      v.removeEventListener('ended', this._onMediaEnded);
      v.removeEventListener('timeupdate', this._onMediaProgress);
      v.removeEventListener('progress', this._onMediaProgress);
      v.removeEventListener('durationchange', this._onMediaMeta);
      v.removeEventListener('loadedmetadata', this._onMediaMeta);
      v.removeEventListener('loadstart', this._onMediaMeta);
      v.removeEventListener('canplay', this._onMediaMeta);
      v.removeEventListener('emptied', this._onMediaMeta);
      v.removeEventListener('seeking', this._onMediaProgress);
      v.removeEventListener('seeked', this._onMediaProgress);
      v.removeEventListener('waiting', this._onMediaProgress);
      v.removeEventListener('volumechange', this._onMediaVolume);
      v.removeEventListener('ratechange', this._onMediaRate);

      document.removeEventListener('fullscreenchange', this._onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', this._onFullscreenChange);

      if (this.isFullscreenOwner) {
        v.controls = false;
        this.restoreFullscreenVideoStyles();
        this.isFullscreenOwner = false;
      }

      this.barEl.removeEventListener('pointerenter', this._onBarEnter);
      this.barEl.removeEventListener('pointerleave', this._onBarLeave);
      this.barEl.removeEventListener('click', this._onBarPointerStop);
      this.barEl.removeEventListener('dblclick', this._onBarPointerStop);
      this.barEl.removeEventListener('mousedown', this._onBarPointerStop);
      this.barEl.removeEventListener('pointerdown', this._onBarPointerStop);

      this.playBtn.removeEventListener('click', this._onPlayClick);
      this.rewindBtn.removeEventListener('click', this._onRewindClick);
      this.forwardBtn.removeEventListener('click', this._onForwardClick);
      this.muteBtn.removeEventListener('click', this._onMuteClick);
      this.volumeSlider.removeEventListener('input', this._onVolumeInput);
      this.volumeSlider.removeEventListener('change', this._onVolumeInput);
      this.speedBtn.removeEventListener('click', this._onSpeedBtnClick);
      this.pipBtn.removeEventListener('click', this._onPipClick);
      this.fsBtn.removeEventListener('click', this._onFsClick);

      for (let i = 0; i < this._onSpeedOptionHandlers.length; i++) {
        const item = this._onSpeedOptionHandlers[i];
        item.el.removeEventListener('click', item.fn);
      }

      this.progressWrap.removeEventListener('pointerdown', this._onScrubDown);
      this.progressWrap.removeEventListener('pointermove', this._onProgressPointerMove);
      this.progressWrap.removeEventListener('pointerup', this._onScrubUp);
      this.progressWrap.removeEventListener('pointercancel', this._onScrubUp);
      this.progressWrap.removeEventListener('pointerleave', this._onScrubHoverLeave);

      if (this.wrapEl && this.wrapEl.parentNode) {
        this.wrapEl.parentNode.removeChild(this.wrapEl);
      }
      if (this.osdEl && this.osdEl.parentNode) {
        this.osdEl.parentNode.removeChild(this.osdEl);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Discovery, RAF Loop & Global Listeners
  // ---------------------------------------------------------------------------
  function isEditableTarget(target) {
    if (!target || typeof target !== 'object') return false;
    const tag = String(target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    if (typeof target.getAttribute === 'function') {
      const ce = target.getAttribute('contenteditable');
      if (ce !== null && ce !== 'false') return true;
      if (target.getAttribute('role') === 'textbox') return true;
    }
    return false;
  }

  function eventTargetsEditable(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
    for (let i = 0; i < path.length; i++) {
      if (isEditableTarget(path[i])) {
        return true;
      }
    }
    return false;
  }

  function eventInsideBar(e) {
    if (!shadowRoot) return false;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
    return path.includes(shadowHost) || path.includes(shadowRoot);
  }

  function clearScheduledScan() {
    if (scanTimer !== null) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
  }

  function scheduleScan() {
    if (!settings.enabled || scanTimer !== null) {
      return;
    }
    scanTimer = setTimeout(() => {
      scanTimer = null;
      if (settings.enabled) {
        scanVideos();
      }
    }, SCAN_DEBOUNCE_MS);
  }

  function scanVideos() {
    if (!settings.enabled) {
      return;
    }
    if (!ensureShadowHost()) {
      return;
    }
    const videos = document.querySelectorAll('video');
    const seen = new Set();
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      seen.add(v);
      if (!controllers.has(v)) {
        const ctrl = new VideoController(v);
        controllers.set(v, ctrl);
        ctrl.updateLayout(true);
      }
    }
    controllers.forEach((ctrl, video) => {
      if (!seen.has(video) || !video.isConnected) {
        ctrl.destroy();
        controllers.delete(video);
      }
    });
    ensureRafLoop();
  }

  function teardownAllControllers() {
    controllers.forEach((ctrl) => ctrl.destroy());
    controllers.clear();
    stopRafLoop();
  }

  function tickLayout() {
    rafId = null;
    if (!settings.enabled || document.hidden || controllers.size === 0) {
      return;
    }
    const now = Date.now();
    const checkOcclusion = (now - lastOcclusionCheckAt) >= OCCLUSION_THROTTLE_MS;
    if (checkOcclusion) {
      lastOcclusionCheckAt = now;
    }
    controllers.forEach((ctrl, video) => {
      if (!video.isConnected) {
        ctrl.destroy();
        controllers.delete(video);
      } else {
        ctrl.updateLayout(checkOcclusion);
      }
    });
    if (controllers.size > 0) {
      ensureRafLoop();
    }
  }

  function ensureRafLoop() {
    if (rafId !== null || !settings.enabled || document.hidden || controllers.size === 0) {
      return;
    }
    if (typeof root.requestAnimationFrame === 'function') {
      rafId = root.requestAnimationFrame(tickLayout);
    }
  }

  function stopRafLoop() {
    if (rafId !== null && typeof root.cancelAnimationFrame === 'function') {
      root.cancelAnimationFrame(rafId);
    }
    rafId = null;
  }

  function handlePointerActivity(e) {
    if (!e || !settings.enabled) return;
    pointerPos = { x: e.clientX, y: e.clientY };
    controllers.forEach((ctrl) => {
      ctrl.setVideoHovered(Boolean(ctrl.lastClipped && !ctrl.occluded && pointInRect(pointerPos, ctrl.lastClipped)));
    });
  }

  function clearPointerHover() {
    pointerPos = { x: -1, y: -1 };
    controllers.forEach((ctrl) => ctrl.setVideoHovered(false));
  }

  function handleGlobalClickCloseMenu(e) {
    if (eventInsideBar(e)) return;
    controllers.forEach((ctrl) => ctrl.closeSpeedMenu());
  }

  function handleKeyDown(e) {
    if (!settings.enabled || !settings.enableShortcuts || !e) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (eventTargetsEditable(e)) return;

    const active = getActiveVideo(controllers, pointerPos, document);
    if (!active) return;

    const code = e.code || '';
    const key = e.key || '';
    let handled = false;

    if (code === 'ArrowLeft' || key === 'ArrowLeft') {
      active.seekBy(-settings.skipSeconds);
      handled = true;
    } else if (code === 'ArrowRight' || key === 'ArrowRight') {
      active.seekBy(settings.skipSeconds);
      handled = true;
    } else if (code === 'KeyJ' || key === 'j' || key === 'J') {
      active.seekBy(-Math.max(10, settings.skipSeconds * 2));
      handled = true;
    } else if (code === 'KeyL' || key === 'l' || key === 'L') {
      active.seekBy(Math.max(10, settings.skipSeconds * 2));
      handled = true;
    } else if (code === 'KeyK' || key === 'k' || key === 'K') {
      active.togglePlay();
      handled = true;
    } else if (code === 'Space' || key === ' ') {
      const path = (root.location && root.location.pathname) || '';
      const inMediaRoute = path.startsWith('/reels/') || path.startsWith('/reel/') || path.startsWith('/stories/');
      const inDialog = Boolean(getTopmostDialog(document) && isElementInside(active.video, getTopmostDialog(document)));
      const hoveringVideo = Boolean(active.lastClipped && pointInRect(pointerPos, active.lastClipped));
      if (hoveringVideo || active.barHovered || eventInsideBar(e) || inMediaRoute || inDialog) {
        active.togglePlay();
        handled = true;
      }
    } else if (code === 'KeyM' || key === 'm' || key === 'M') {
      active.toggleMute();
      handled = true;
    } else if (code === 'KeyF' || key === 'f' || key === 'F') {
      active.toggleFullscreen();
      handled = true;
    } else if ((e.shiftKey && code === 'Comma') || key === '<') {
      active.stepSpeed(-1);
      handled = true;
    } else if ((e.shiftKey && code === 'Period') || key === '>') {
      active.stepSpeed(1);
      handled = true;
    } else if (/^Digit[0-9]$/.test(code) || /^[0-9]$/.test(key)) {
      const digit = /^Digit([0-9])$/.test(code) ? Number(code.slice(5)) : Number(key);
      if (digit >= 0 && digit <= 9) {
        active.seekToPercent(digit / 10);
        handled = true;
      }
    }

    if (handled) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
      else if (typeof e.stopPropagation === 'function') e.stopPropagation();
    }
  }

  function applySettingsUpdate(next) {
    const prevEnabled = settings.enabled;
    const prevSavedVolume = settings.savedVolume;
    settings = sanitizeSettings(next);
    if (Number.isFinite(settings.savedVolume) && settings.savedVolume !== prevSavedVolume) {
      audioSession.desiredVolume = clamp(settings.savedVolume, 0, 1);
    }

    if (!settings.enabled) {
      clearScheduledScan();
      teardownAllControllers();
      removeShadowHost();
      return;
    }

    if (!prevEnabled && settings.enabled) {
      scanVideos();
      return;
    }

    controllers.forEach((ctrl) => {
      ctrl.updateLabels();
      ctrl.applyLoopSetting();
      ctrl.updateVisibility();
      ctrl.updateLayout(true);
    });
    ensureRafLoop();
  }

  function setupObservers() {
    if (typeof root.MutationObserver === 'function' && document.documentElement) {
      mutationObserver = new root.MutationObserver((records) => {
        if (!settings.enabled || !Array.isArray(records)) {
          return;
        }
        let hasElementChange = false;
        for (let i = 0; i < records.length; i++) {
          const rec = records[i];
          if (!rec) continue;
          if (shadowHost && rec.target && isElementInside(rec.target, shadowHost)) {
            continue;
          }
          const added = rec.addedNodes || [];
          const removed = rec.removedNodes || [];
          for (let j = 0; j < added.length; j++) {
            const n = added[j];
            if (n && (n.nodeType === 1 || n.tagName)) {
              hasElementChange = true;
              break;
            }
          }
          if (hasElementChange) break;
          for (let j = 0; j < removed.length; j++) {
            const n = removed[j];
            if (n && (n.nodeType === 1 || n.tagName)) {
              hasElementChange = true;
              break;
            }
          }
          if (hasElementChange) break;
        }
        if (hasElementChange) {
          scheduleScan();
        }
      });
      mutationObserver.observe(document.documentElement, { childList: true, subtree: true });
    }

    document.addEventListener('play', (e) => {
      if (settings.enabled && e && e.target && String(e.target.tagName || '').toUpperCase() === 'VIDEO') {
        scanVideos();
      }
    }, true);

    document.addEventListener('loadedmetadata', (e) => {
      if (settings.enabled && e && e.target && String(e.target.tagName || '').toUpperCase() === 'VIDEO') {
        scanVideos();
      }
    }, true);

    const markUserGesture = () => {
      audioSession.userInteracted = true;
    };
    const markPageClick = (e) => {
      audioSession.userInteracted = true;
      if (!eventInsideBar(e)) {
        audioSession.lastUserClickAt = Date.now();
        audioSession.lastClickWasNativeMute = isBottomRightButtonTarget(e && e.target);
      } else {
        audioSession.lastClickWasNativeMute = false;
      }
    };
    document.addEventListener('pointerdown', markPageClick, { capture: true, passive: true });
    document.addEventListener('click', markPageClick, { capture: true, passive: true });
    document.addEventListener('keydown', markUserGesture, { capture: true, passive: true });

    document.addEventListener('pointermove', handlePointerActivity, { passive: true });
    document.addEventListener('touchstart', (e) => {
      audioSession.userInteracted = true;
      if (e && e.touches && e.touches[0]) {
        const pt = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        controllers.forEach((ctrl) => {
          if (ctrl.lastClipped && !ctrl.occluded && pointInRect(pt, ctrl.lastClipped)) {
            ctrl.triggerTempReveal(TOUCH_REVEAL_MS);
          }
        });
      }
    }, { passive: true });
    if (document.documentElement && typeof document.documentElement.addEventListener === 'function') {
      document.documentElement.addEventListener('mouseleave', clearPointerHover);
    }
    root.addEventListener('blur', clearPointerHover);
    document.addEventListener('click', handleGlobalClickCloseMenu, true);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopRafLoop();
      } else if (settings.enabled) {
        scanVideos();
        ensureRafLoop();
      }
    });

    root.addEventListener('scroll', () => {
      if (settings.enabled && controllers.size > 0) {
        controllers.forEach((ctrl) => ctrl.updateLayout(false));
      }
    }, { capture: true, passive: true });

    root.addEventListener('resize', () => {
      if (settings.enabled && controllers.size > 0) {
        controllers.forEach((ctrl) => ctrl.updateLayout(true));
      }
    }, { passive: true });

    root.addEventListener('keydown', handleKeyDown, true);
  }

  async function bootstrap() {
    settings = await StorageAdapter.getSettings();
    audioSession.desiredVolume = clamp(settings.savedVolume, 0, 1);
    StorageAdapter.onSettingsChanged(applySettingsUpdate);
    setupObservers();
    if (settings.enabled) {
      scanVideos();
    }
  }

  // Expose testable API for automated verification
  root.__IGVC_API__ = {
    computeClippedRect,
    isVideoOccluded,
    detectNativeMuteRightInset,
    computeBarGeometry,
    getActiveVideo,
    scanVideos,
    applySettingsUpdate,
    getControllers: () => controllers,
    getShadowRoot: () => shadowRoot,
    getShadowHost: () => shadowHost,
    getSettings: () => settings,
    getAudioSession: () => audioSession
  };

  bootstrap();
})(globalThis);
