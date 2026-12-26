import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

// ---------------------------------------------------------------------------
// Helpers to inspect ZIP central directory
// ---------------------------------------------------------------------------
function parseZipEntries(buffer) {
  assert.equal(buffer.readUInt32LE(0), 0x04034b50, 'ZIP must start with PK\\x03\\x04');
  // Find EOCD from end
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65558); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, 'EOCD record must exist');
  const count = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const names = [];
  let ptr = cdOffset;
  for (let i = 0; i < count; i++) {
    assert.equal(buffer.readUInt32LE(ptr), 0x02014b50, 'Valid central directory header');
    const nameLen = buffer.readUInt16LE(ptr + 28);
    const extraLen = buffer.readUInt16LE(ptr + 30);
    const commentLen = buffer.readUInt16LE(ptr + 32);
    const name = buffer.toString('utf8', ptr + 46, ptr + 46 + nameLen);
    names.push(name);
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

// ---------------------------------------------------------------------------
// Minimal DOM simulation for behavioral VM testing
// ---------------------------------------------------------------------------
function createMockEnvironment(initialUrlPath = '/', initialSettings = {}) {
  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _sync() {
      this._el._className = Array.from(this._set).join(' ');
    }
    _fromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    add(...cls) {
      cls.forEach((c) => c && this._set.add(c));
      this._sync();
    }
    remove(...cls) {
      cls.forEach((c) => this._set.delete(c));
      this._sync();
    }
    contains(c) {
      return this._set.has(c);
    }
    toggle(c, force) {
      const want = force !== undefined ? Boolean(force) : !this._set.has(c);
      if (want) this._set.add(c);
      else this._set.delete(c);
      this._sync();
      return want;
    }
  }

  class MockEventTarget {
    constructor() {
      this._listeners = new Map();
    }
    addEventListener(type, fn, opts) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push({ fn, capture: Boolean(opts === true || (opts && opts.capture)) });
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      const idx = list.findIndex((item) => item.fn === fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    dispatchEvent(evt) {
      const event = typeof evt === 'object' ? evt : { type: String(evt) };
      if (!event.target) event.target = this;
      if (typeof event.preventDefault !== 'function') {
        event.defaultPrevented = false;
        event.preventDefault = () => { event.defaultPrevented = true; };
      }
      if (typeof event.stopPropagation !== 'function') {
        event.propagationStopped = false;
        event.stopPropagation = () => { event.propagationStopped = true; };
      }
      if (typeof event.stopImmediatePropagation !== 'function') {
        event.immediateStopped = false;
        event.stopImmediatePropagation = () => {
          event.immediateStopped = true;
          event.propagationStopped = true;
        };
      }
      if (typeof event.composedPath !== 'function') {
        const pathArr = [];
        let cur = event.target;
        while (cur) {
          pathArr.push(cur);
          cur = cur.parentNode || cur.host || null;
        }
        event.composedPath = () => pathArr;
      }

      const list = (this._listeners.get(event.type) || []).slice();
      for (const item of list) {
        if (event.immediateStopped) break;
        item.fn.call(this, event);
      }
      return !event.defaultPrevented;
    }
  }

  class MockElement extends MockEventTarget {
    constructor(tagName) {
      super();
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attrs = new Map();
      const styleMap = new Map();
      this.style = {
        transform: '',
        width: '',
        left: '',
        setProperty(prop, val, prio = '') {
          styleMap.set(prop, { val: String(val), prio: String(prio || '') });
        },
        getPropertyValue(prop) {
          return styleMap.has(prop) ? styleMap.get(prop).val : '';
        },
        getPropertyPriority(prop) {
          return styleMap.has(prop) ? styleMap.get(prop).prio : '';
        },
        removeProperty(prop) {
          styleMap.delete(prop);
        }
      };
      this._className = '';
      this.classList = new MockClassList(this);
      this.textContent = '';
      this.value = '';
      this.isConnected = false;
      this.shadowRoot = null;
      this._rect = { left: 100, top: 100, right: 500, bottom: 600, width: 400, height: 500 };
      this._computedStyle = {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        overflow: 'visible',
        overflowX: 'visible',
        overflowY: 'visible',
        pointerEvents: 'auto',
        backgroundColor: 'rgba(0, 0, 0, 0)'
      };
    }
    get parentElement() {
      return this.parentNode && this.parentNode.tagName ? this.parentNode : null;
    }
    get className() {
      return this._className;
    }
    set className(v) {
      this._className = String(v || '');
      this.classList._fromString(this._className);
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === 'class') this.className = val;
      if (k === 'value') this.value = val;
    }
    getAttribute(k) {
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(k) {
      return this.attrs.has(k);
    }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      this._setConnected(child, this.isConnected || this === doc.documentElement);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
        this._setConnected(child, false);
      }
      return child;
    }
    _setConnected(node, state) {
      node.isConnected = state;
      if (node.children) {
        for (const ch of node.children) this._setConnected(ch, state);
      }
      if (node.shadowRoot) {
        node.shadowRoot.isConnected = state;
        for (const ch of node.shadowRoot.children) this._setConnected(ch, state);
      }
    }
    contains(other) {
      if (other === this) return true;
      for (const ch of this.children) {
        if (ch.contains && ch.contains(other)) return true;
      }
      return false;
    }
    attachShadow() {
      const sr = new MockElement('#shadow-root');
      sr.host = this;
      sr.isConnected = this.isConnected;
      this.shadowRoot = sr;
      return sr;
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
    setPointerCapture() {}
    releasePointerCapture() {}
    matches(selector) {
      if (selector.includes(',')) {
        return selector.split(',').some((part) => this.matches(part.trim()));
      }
      const parts = selector.split(/(?=[.#\[])/);
      for (const p of parts) {
        if (!p) continue;
        if (p.startsWith('.')) {
          if (!this.classList.contains(p.slice(1))) return false;
        } else if (p.startsWith('#')) {
          if (this.getAttribute('id') !== p.slice(1)) return false;
        } else if (p.startsWith('[') && p.endsWith(']')) {
          const inner = p.slice(1, -1);
          const m = inner.match(/^([^=]+)="([^"]*)"$/);
          if (m) {
            if (this.getAttribute(m[1]) !== m[2]) return false;
          } else if (!this.hasAttribute(inner)) {
            return false;
          }
        } else {
          if (this.tagName !== p.toUpperCase()) return false;
        }
      }
      return true;
    }
    querySelectorAll(selector) {
      const out = [];
      const visit = (node) => {
        for (const ch of node.children) {
          if (ch.matches && ch.matches(selector)) out.push(ch);
          visit(ch);
        }
      };
      visit(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    get firstChild() {
      return this.children[0] || null;
    }
  }

  class MockVideo extends MockElement {
    constructor() {
      super('video');
      this.duration = 60;
      this.currentTime = 10;
      this.paused = true;
      this.muted = false;
      this.volume = 0.8;
      this.playbackRate = 1;
      this.loop = true;
      this.controls = false;
      this.disablePictureInPicture = false;
      this.buffered = { length: 1, start: () => 0, end: () => 30 };
    }
    play() {
      this.paused = false;
      this.dispatchEvent({ type: 'play' });
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
      this.dispatchEvent({ type: 'pause' });
    }
    requestPictureInPicture() {
      return Promise.resolve();
    }
    requestFullscreen() {
      doc.fullscreenElement = this;
      doc.dispatchEvent({ type: 'fullscreenchange' });
      return Promise.resolve();
    }
  }

  const doc = new MockEventTarget();
  doc.hidden = false;
  doc.fullscreenElement = null;
  doc.pictureInPictureEnabled = true;
  doc.documentElement = new MockElement('html');
  doc.documentElement.isConnected = true;
  doc.body = new MockElement('body');
  doc.documentElement.appendChild(doc.body);
  doc.createElement = (tag) => new MockElement(tag);
  doc.createElementNS = (_ns, tag) => new MockElement(tag);
  doc.querySelectorAll = (sel) => doc.documentElement.querySelectorAll(sel);
  doc.querySelector = (sel) => doc.documentElement.querySelector(sel);
  doc.elementsFromPoint = () => [];
  doc.exitFullscreen = () => {
    doc.fullscreenElement = null;
    doc.dispatchEvent({ type: 'fullscreenchange' });
    return Promise.resolve();
  };

  // Mock chrome.storage.local
  const storeData = {
    igvc_settings_v1: { ...initialSettings }
  };
  const storageListeners = [];
  const chromeMock = {
    runtime: {
      getURL: (p) => 'chrome-extension://test-id/' + p
    },
    storage: {
      local: {
        get: (key, cb) => {
          const out = {};
          if (key in storeData) out[key] = { ...storeData[key] };
          if (typeof cb === 'function') cb(out);
          return Promise.resolve(out);
        },
        set: (payload, cb) => {
          const changes = {};
          for (const k of Object.keys(payload)) {
            changes[k] = { oldValue: storeData[k], newValue: payload[k] };
            storeData[k] = payload[k];
          }
          if (typeof cb === 'function') cb();
          storageListeners.forEach((fn) => fn(changes, 'local'));
          return Promise.resolve();
        }
      },
      onChanged: {
        addListener: (fn) => storageListeners.push(fn),
        removeListener: (fn) => {
          const i = storageListeners.indexOf(fn);
          if (i >= 0) storageListeners.splice(i, 1);
        }
      }
    }
  };

  const winTarget = new MockEventTarget();
  const timers = new Map();
  let nextTimerId = 1;
  const ctx = {
    document: doc,
    window: null,
    chrome: chromeMock,
    navigator: { language: 'ar-SA' },
    location: { pathname: initialUrlPath },
    innerWidth: 1280,
    innerHeight: 720,
    getComputedStyle: (el) => el._computedStyle || {
      display: 'block', visibility: 'visible', opacity: '1',
      overflow: 'visible', overflowX: 'visible', overflowY: 'visible',
      pointerEvents: 'auto', backgroundColor: 'rgba(0, 0, 0, 0)'
    },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    setTimeout: (fn) => {
      const id = nextTimerId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    addEventListener: winTarget.addEventListener.bind(winTarget),
    removeEventListener: winTarget.removeEventListener.bind(winTarget),
    dispatchEvent: winTarget.dispatchEvent.bind(winTarget),
    console,
    Math, Date, Object, Array, String, Number, Boolean, RegExp, JSON, Promise, Map, Set, WeakMap, Error
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;

  const vmCtx = vm.createContext(ctx);
  const configCode = fs.readFileSync(path.join(ROOT, 'src', 'shared', 'config.js'), 'utf8');
  const contentCode = fs.readFileSync(path.join(ROOT, 'src', 'content', 'content.js'), 'utf8');
  vm.runInContext(configCode, vmCtx, { filename: 'src/shared/config.js' });
  vm.runInContext(contentCode, vmCtx, { filename: 'src/content/content.js' });

  return { ctx, doc, MockElement, MockVideo, chromeMock };
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

// ---------------------------------------------------------------------------
// Execute verification suite
// ---------------------------------------------------------------------------
async function run() {
  console.log('\n1. Syntax, JSON & Security Checks');
  const jsFiles = [
    'src/shared/config.js',
    'src/content/content.js',
    'src/popup/popup.js',
    'dist/userscript/instagram-video-controls.user.js'
  ];
  for (const rel of jsFiles) {
    await test(`JS syntax valid: ${rel}`, () => {
      const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      new vm.Script(code, { filename: rel });
    });
  }

  await test('Root, Chromium & Firefox manifests valid', () => {
    const rootM = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    const chrM = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'chromium', 'manifest.json'), 'utf8'));
    const ffM = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'firefox', 'manifest.json'), 'utf8'));

    assert.equal(rootM.manifest_version, 3);
    assert.ok(rootM.homepage_url, 'Root manifest must include homepage_url');
    assert.equal(chrM.manifest_version, 3);
    assert.equal(ffM.manifest_version, 3);
    assert.equal(chrM.browser_specific_settings, undefined, 'Chromium manifest must NOT contain browser_specific_settings');
    assert.ok(ffM.browser_specific_settings?.gecko?.id, 'Firefox manifest must include gecko.id');
    assert.deepEqual(
      ffM.browser_specific_settings?.gecko?.data_collection_permissions?.required,
      ['none'],
      'Firefox manifest must declare data_collection_permissions'
    );
  });

  await test('Open-source repository hygiene files exist', () => {
    for (const rel of ['.gitignore', 'LICENSE', '.github/workflows/ci.yml']) {
      const p = path.join(ROOT, rel);
      assert.ok(fs.existsSync(p) && fs.statSync(p).size > 0, `${rel} must exist and be non-empty`);
    }
    const contentJs = fs.readFileSync(path.join(ROOT, 'src', 'content', 'content.js'), 'utf8');
    assert.ok(!contentJs.includes('_onScrubHoverMove'), 'Duplicate pointermove listener must be removed');
    assert.ok(!contentJs.includes('isDestroyed'), 'Unused isDestroyed flag must be removed');
    assert.ok(!contentJs.includes('hasUserChangedVolume'), 'Unused hasUserChangedVolume flag must be removed');
  });

  await test('Locales JSON valid (en & ar)', () => {
    const en = JSON.parse(fs.readFileSync(path.join(ROOT, '_locales', 'en', 'messages.json'), 'utf8'));
    const ar = JSON.parse(fs.readFileSync(path.join(ROOT, '_locales', 'ar', 'messages.json'), 'utf8'));
    assert.ok(en.extName?.message && en.extDescription?.message);
    assert.ok(ar.extName?.message && ar.extDescription?.message);
  });

  await test('PNG icons valid with exact dimensions', () => {
    const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    for (const size of [16, 32, 48, 128]) {
      const buf = fs.readFileSync(path.join(ROOT, 'icons', `icon${size}.png`));
      assert.ok(buf.subarray(0, 8).equals(sig), `icon${size}.png magic header`);
      assert.equal(buf.toString('ascii', 12, 16), 'IHDR');
      assert.equal(buf.readUInt32BE(16), size, `icon${size}.png width`);
      assert.equal(buf.readUInt32BE(20), size, `icon${size}.png height`);
    }
  });

  await test('Static security check (no innerHTML / outerHTML / insertAdjacentHTML / document.write / eval)', () => {
    const srcFiles = [
      'src/shared/config.js',
      'src/content/content.js',
      'src/popup/popup.js',
      'src/popup/popup.html'
    ];
    const forbidden = [/\.innerHTML\b/, /\.outerHTML\b/, /insertAdjacentHTML\s*\(/, /document\.write\s*\(/, /\beval\s*\(/];
    for (const rel of srcFiles) {
      const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      for (const re of forbidden) {
        assert.ok(!re.test(text), `Forbidden pattern ${re} found in ${rel}`);
      }
    }
  });

  await test('ZIP and XPI archives valid with POSIX forward-slash paths', () => {
    for (const name of ['instacontrol-chromium.zip', 'instacontrol-firefox.xpi']) {
      const buf = fs.readFileSync(path.join(ROOT, 'dist', name));
      const entries = parseZipEntries(buf);
      assert.ok(entries.includes('manifest.json'), `${name} must contain manifest.json`);
      assert.ok(entries.includes('src/content/content.js'), `${name} must contain content.js`);
      assert.ok(entries.includes('src/content/overlay.css'), `${name} must contain overlay.css`);
      for (const entry of entries) {
        assert.ok(!entry.includes('\\'), `${name} entry must not contain backslashes: ${entry}`);
      }
    }
  });

  console.log('\n2. Shared Config & Behavioral VM Tests');

  await test('Shared config helpers: formatTime, sanitizeSettings, bilingual strings', async () => {
    const { ctx } = createMockEnvironment('/');
    await flushMicrotasks();
    const shared = ctx.IGVCShared;
    assert.equal(shared.formatTime(0), '0:00');
    assert.equal(shared.formatTime(65), '1:05');
    assert.equal(shared.formatTime(3661), '1:01:01');
    assert.equal(shared.formatTime(NaN), '0:00');
    assert.equal(shared.formatTime(-10), '0:00');

    const cleaned = shared.sanitizeSettings({ skipSeconds: 99, position: 'weird', savedVolume: 5, language: 'ar' });
    assert.equal(cleaned.skipSeconds, 5);
    assert.equal(cleaned.position, 'auto');
    assert.equal(cleaned.savedVolume, 1);
    assert.equal(cleaned.language, 'ar');

    assert.equal(shared.resolveLanguage('auto'), 'ar'); // navigator.language is ar-SA
    assert.equal(shared.getStrings('ar').appSubtitle, 'متحكم فيديوهات انستغرام');
    assert.equal(shared.getStrings('en').appSubtitle, 'Instagram Video Controls');

    // saveSettings must trigger onSettingsChanged exactly once when chrome.storage.onChanged exists
    let changeCount = 0;
    const unsub = shared.StorageAdapter.onSettingsChanged(() => { changeCount++; });
    await shared.StorageAdapter.saveSettings({ skipSeconds: 10 });
    unsub();
    assert.equal(changeCount, 1, 'onSettingsChanged must fire exactly once on saveSettings');
  });

  await test('Video discovery, Shadow DOM portal, Play/Pause, Rewind/Forward & clamping', async () => {
    const { ctx, doc, MockVideo } = createMockEnvironment('/');
    await flushMicrotasks();

    const video = new MockVideo();
    video.currentTime = 58;
    video.duration = 60;
    doc.body.appendChild(video);

    const api = ctx.__IGVC_API__;
    api.scanVideos();

    assert.equal(api.getControllers().size, 1);
    const sr = api.getShadowRoot();
    assert.ok(sr, 'Shadow root created');
    const link = sr.querySelector('link');
    assert.ok(link && link.getAttribute('href').includes('overlay.css'), 'overlay.css loaded via link tag');

    const playBtn = sr.querySelector('.igvc-btn-play');
    const fwdBtn = sr.querySelector('.igvc-btn-forward');
    const rwdBtn = sr.querySelector('.igvc-btn-rewind');

    playBtn.dispatchEvent({ type: 'click' });
    assert.equal(video.paused, false, 'Play button resumes video');
    playBtn.dispatchEvent({ type: 'click' });
    assert.equal(video.paused, true, 'Play button pauses video');

    // Clamp forward near end (60 - 0.1 = 59.9)
    fwdBtn.dispatchEvent({ type: 'click' });
    assert.equal(Math.round(video.currentTime * 10), 599, 'Forward clamps to duration - 0.1');

    // Rewind and clamp at 0
    video.currentTime = 2;
    rwdBtn.dispatchEvent({ type: 'click' });
    assert.equal(video.currentTime, 0, 'Rewind clamps at 0');
  });

  await test('Scrubber pointer drag seeks accurately and restores playing state', async () => {
    const { ctx, doc, MockVideo } = createMockEnvironment('/');
    await flushMicrotasks();

    const video = new MockVideo();
    video.paused = false;
    video.currentTime = 10;
    video.duration = 100;
    doc.body.appendChild(video);

    const api = ctx.__IGVC_API__;
    api.scanVideos();
    const prog = api.getShadowRoot().querySelector('.igvc-progress-wrap');
    prog._rect = { left: 100, top: 500, right: 500, bottom: 516, width: 400, height: 16 };

    prog.dispatchEvent({ type: 'pointerdown', clientX: 200, pointerId: 1, button: 0, pointerType: 'mouse' });
    assert.equal(video.paused, true, 'Pauses during scrub to prevent audio stutter');
    assert.equal(Math.round(video.currentTime), 25, 'Pointerdown seeks to 25%');

    prog.dispatchEvent({ type: 'pointermove', clientX: 400, pointerId: 1 });
    prog.dispatchEvent({ type: 'pointerup', clientX: 400, pointerId: 1 });
    assert.equal(Math.round(video.currentTime), 75, 'Pointerup commits exact 75%');
    assert.equal(video.paused, false, 'Resumes playback after scrub');
  });

  await test('Speed menu, mute toggle & volume slider work correctly', async () => {
    const { ctx, doc, MockVideo } = createMockEnvironment('/');
    await flushMicrotasks();

    const video = new MockVideo();
    doc.body.appendChild(video);
    const api = ctx.__IGVC_API__;
    api.scanVideos();

    const sr = api.getShadowRoot();
    const speedBtn = sr.querySelector('.igvc-btn-speed');
    speedBtn.dispatchEvent({ type: 'click' });
    const opts = sr.querySelectorAll('.igvc-speed-option');
    const opt15 = opts.find((o) => o.getAttribute('data-rate') === '1.5');
    assert.ok(opt15, '1.5x option exists');
    opt15.dispatchEvent({ type: 'click' });
    assert.equal(video.playbackRate, 1.5, 'Playback rate updated to 1.5x');

    const muteBtn = sr.querySelector('.igvc-btn-mute');
    muteBtn.dispatchEvent({ type: 'click' });
    assert.equal(video.muted, true, 'Mute toggled on');
    muteBtn.dispatchEvent({ type: 'click' });
    assert.equal(video.muted, false, 'Mute toggled off');

    const slider = sr.querySelector('.igvc-volume-slider');
    slider.value = '0.35';
    slider.dispatchEvent({ type: 'input' });
    assert.equal(video.volume, 0.35, 'Volume updated via slider');
  });

  await test('Keyboard shortcuts work & ignore editable fields', async () => {
    const { ctx, doc, MockElement, MockVideo } = createMockEnvironment('/reel/abc123/');
    await flushMicrotasks();

    const video = new MockVideo();
    video.duration = 100;
    video.currentTime = 20;
    doc.body.appendChild(video);

    const api = ctx.__IGVC_API__;
    api.scanVideos();

    // Ignored inside INPUT, TEXTAREA, contenteditable
    const input = new MockElement('input');
    const textarea = new MockElement('textarea');
    const ceDiv = new MockElement('div');
    ceDiv.setAttribute('contenteditable', 'true');

    for (const el of [input, textarea, ceDiv]) {
      ctx.dispatchEvent({ type: 'keydown', code: 'ArrowRight', key: 'ArrowRight', target: el });
      assert.equal(video.currentTime, 20, `Shortcut ignored inside ${el.tagName}`);
    }

    // Active shortcuts
    ctx.dispatchEvent({ type: 'keydown', code: 'ArrowRight', key: 'ArrowRight', target: doc.body });
    assert.equal(video.currentTime, 25);
    ctx.dispatchEvent({ type: 'keydown', code: 'ArrowLeft', key: 'ArrowLeft', target: doc.body });
    assert.equal(video.currentTime, 20);
    ctx.dispatchEvent({ type: 'keydown', code: 'KeyL', key: 'l', target: doc.body });
    assert.equal(video.currentTime, 30);
    ctx.dispatchEvent({ type: 'keydown', code: 'KeyJ', key: 'j', target: doc.body });
    assert.equal(video.currentTime, 20);
    ctx.dispatchEvent({ type: 'keydown', code: 'Digit5', key: '5', target: doc.body });
    assert.equal(video.currentTime, 50);
    ctx.dispatchEvent({ type: 'keydown', code: 'KeyK', key: 'k', target: doc.body });
    assert.equal(video.paused, false);
    ctx.dispatchEvent({ type: 'keydown', code: 'KeyM', key: 'm', target: doc.body });
    assert.equal(video.muted, true);
    ctx.dispatchEvent({ type: 'keydown', code: 'Period', key: '>', shiftKey: true, target: doc.body });
    assert.equal(video.playbackRate, 1.25);
    ctx.dispatchEvent({ type: 'keydown', code: 'Comma', key: '<', shiftKey: true, target: doc.body });
    assert.equal(video.playbackRate, 1);
  });

  await test('Stories bottom clearance offset, dialog occlusion & carousel clipping', async () => {
    const { ctx, doc, MockElement, MockVideo } = createMockEnvironment('/stories/alice/123/');
    await flushMicrotasks();
    const api = ctx.__IGVC_API__;

    const rect = { left: 200, top: 40, right: 600, bottom: 680, width: 400, height: 640, visibleRatio: 1 };
    const storiesGeom = api.computeBarGeometry(rect, { position: 'auto' }, '/stories/alice/123/');
    const feedGeom = api.computeBarGeometry(rect, { position: 'auto' }, '/');
    assert.ok(rect.bottom - storiesGeom.y >= 60 + 50, 'Stories route applies >= 60px bottom clearance');
    assert.ok(storiesGeom.y < feedGeom.y - 40, 'Stories bar sits well above Feed bar');

    // Carousel clipping hides off-slide video
    const clipParent = new MockElement('div');
    clipParent._computedStyle.overflow = 'hidden';
    clipParent._rect = { left: 100, top: 100, right: 400, bottom: 500, width: 300, height: 400 };
    const offSlideVideo = new MockVideo();
    offSlideVideo._rect = { left: 450, top: 100, right: 750, bottom: 500, width: 300, height: 400 };
    clipParent.appendChild(offSlideVideo);
    doc.body.appendChild(clipParent);
    assert.equal(api.computeClippedRect(offSlideVideo, { left: 0, top: 0, right: 1280, bottom: 720 }), null, 'Off-slide video clipped to null');

    // Modal occlusion hides background video while keeping dialog video visible
    const bgVideo = new MockVideo();
    bgVideo._rect = { left: 100, top: 100, right: 500, bottom: 500, width: 400, height: 400 };
    doc.body.appendChild(bgVideo);

    const dialog = new MockElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog._rect = { left: 200, top: 50, right: 1080, bottom: 670, width: 880, height: 620 };
    const modalVideo = new MockVideo();
    modalVideo._rect = { left: 300, top: 100, right: 700, bottom: 550, width: 400, height: 450 };
    dialog.appendChild(modalVideo);
    doc.body.appendChild(dialog);

    assert.equal(api.isVideoOccluded(bgVideo, bgVideo._rect, null, doc), true, 'Background video occluded by open dialog');
    assert.equal(api.isVideoOccluded(modalVideo, modalVideo._rect, null, doc), false, 'Modal video inside dialog remains visible');
  });

  await test('Fullscreen toggles native controls temporarily; live disable & disconnect clean up', async () => {
    const { ctx, doc, MockVideo } = createMockEnvironment('/');
    await flushMicrotasks();

    const video = new MockVideo();
    video.style.setProperty('object-fit', 'cover', '');
    doc.body.appendChild(video);
    const api = ctx.__IGVC_API__;
    api.scanVideos();

    // Enter & exit fullscreen
    const wrapEl = api.getShadowRoot().querySelector('.igvc-bar-wrap');
    await video.requestFullscreen();
    assert.equal(video.controls, true, 'Native controls enabled in fullscreen');
    assert.equal(wrapEl.classList.contains('is-hidden-slot'), true, 'Custom overlay bar hidden in fullscreen');
    assert.equal(video.style.getPropertyValue('object-fit'), 'contain', 'Overrides object-fit to contain in fullscreen');
    assert.equal(video.style.getPropertyPriority('object-fit'), 'important', 'Uses !important priority for object-fit');
    assert.equal(video.style.getPropertyValue('background-color'), '#000000', 'Sets black pillarbox background in fullscreen');
    assert.equal(video.style.getPropertyValue('transform'), 'none', 'Clears transform in fullscreen');
    assert.equal(video.style.getPropertyValue('border-radius'), '0', 'Clears border-radius in fullscreen');
    assert.equal(api.getActiveVideo(api.getControllers(), { x: -1, y: -1 }, doc)?.video, video, 'getActiveVideo targets fullscreen video even while bar is hidden');

    await doc.exitFullscreen();
    assert.equal(video.controls, false, 'Native controls disabled after exiting fullscreen');
    assert.equal(wrapEl.classList.contains('is-hidden-slot'), false, 'Custom overlay bar restored after exiting fullscreen');
    assert.equal(video.style.getPropertyValue('object-fit'), 'cover', 'Restores original inline object-fit after exiting fullscreen');
    assert.equal(video.style.getPropertyValue('background-color'), '', 'Removes added background-color after exiting fullscreen');
    assert.equal(video.style.getPropertyValue('transform'), '', 'Removes added transform after exiting fullscreen');
    assert.equal(video.style.getPropertyValue('border-radius'), '', 'Removes added border-radius after exiting fullscreen');

    // Live disable destroys controllers and removes shadow host
    api.applySettingsUpdate({ enabled: false });
    assert.equal(api.getControllers().size, 0, 'Controllers cleared on disable');
    assert.equal(api.getShadowHost(), null, 'Shadow host removed on disable');

    // Re-enable scans and re-attaches
    api.applySettingsUpdate({ enabled: true });
    assert.equal(api.getControllers().size, 1, 'Controller re-attached on re-enable');

    // Disconnect removes controller
    doc.body.removeChild(video);
    api.scanVideos();
    assert.equal(api.getControllers().size, 0, 'Disconnected video controller cleaned up');
  });

  await test('Hover-only control bar shows on hover and hides on leave/blur unless alwaysShow', async () => {
    const { ctx, doc, MockVideo } = createMockEnvironment('/reel/xyz/');
    await flushMicrotasks();

    const video = new MockVideo();
    video._rect = { left: 100, top: 100, right: 500, bottom: 600, width: 400, height: 500 };
    doc.body.appendChild(video);

    const api = ctx.__IGVC_API__;
    api.scanVideos();

    const sr = api.getShadowRoot();
    const wrapEl = sr.querySelector('.igvc-bar-wrap');
    const barEl = sr.querySelector('.igvc-bar');

    // Starts hidden when pointer is outside (even when video is paused)
    assert.equal(wrapEl.classList.contains('is-visible'), false, 'Hidden by default when pointer outside');

    // Hovering inside video shows the bar
    doc.dispatchEvent({ type: 'pointermove', clientX: 250, clientY: 300 });
    assert.equal(wrapEl.classList.contains('is-visible'), true, 'Shown when pointer hovers video');

    // Moving outside hides the bar
    doc.dispatchEvent({ type: 'pointermove', clientX: 900, clientY: 300 });
    assert.equal(wrapEl.classList.contains('is-visible'), false, 'Hidden when pointer leaves video');

    // Hovering the bar itself keeps it visible
    barEl.dispatchEvent({ type: 'pointerenter' });
    assert.equal(wrapEl.classList.contains('is-visible'), true, 'Shown when pointer enters bar');
    barEl.dispatchEvent({ type: 'pointerleave' });
    assert.equal(wrapEl.classList.contains('is-visible'), false, 'Hidden when pointer leaves bar');

    // Window blur clears hover and hides bar
    doc.dispatchEvent({ type: 'pointermove', clientX: 250, clientY: 300 });
    assert.equal(wrapEl.classList.contains('is-visible'), true, 'Visible before blur');
    ctx.dispatchEvent({ type: 'blur' });
    assert.equal(wrapEl.classList.contains('is-visible'), false, 'Hidden on window blur');

    // alwaysShow overrides hover requirement
    api.applySettingsUpdate({ enabled: true, alwaysShow: true });
    assert.equal(wrapEl.classList.contains('is-visible'), true, 'Visible when alwaysShow is enabled');
  });

  await test('Cross-Reel unmute & volume persist while ignoring off-screen videos and respecting user mute', async () => {
    const { ctx, doc, MockVideo } = createMockEnvironment('/reels/1/');
    await flushMicrotasks();

    const api = ctx.__IGVC_API__;
    const reel1 = new MockVideo();
    reel1.muted = true;
    reel1.volume = 1;
    reel1.currentSrc = 'https://cdn.example/reel1.mp4';
    reel1._rect = { left: 200, top: 60, right: 600, bottom: 680, width: 400, height: 620 };
    doc.body.appendChild(reel1);
    api.scanVideos();

    // User sets volume to 0.45 and unmutes via Reel 1's slider
    const slider1 = api.getShadowRoot().querySelector('.igvc-volume-slider');
    slider1.value = '0.45';
    slider1.dispatchEvent({ type: 'input' });
    assert.equal(reel1.muted, false, 'Reel 1 unmuted');
    assert.equal(reel1.volume, 0.45, 'Reel 1 volume set to 0.45');
    assert.equal(api.getAudioSession().desiredMuted, false, 'Session remembers unmuted state');
    assert.equal(api.getAudioSession().desiredVolume, 0.45, 'Session remembers volume 0.45');

    // Reel 2 mounts muted at volume 1 and starts playing while visible -> auto-unmutes at 0.45
    const reel2 = new MockVideo();
    reel2.muted = true;
    reel2.volume = 1;
    reel2.currentSrc = 'https://cdn.example/reel2.mp4';
    reel2._rect = { left: 200, top: 60, right: 600, bottom: 680, width: 400, height: 620 };
    doc.body.appendChild(reel2);
    api.scanVideos();
    await reel2.play();
    assert.equal(reel2.muted, false, 'Reel 2 automatically stays unmuted');
    assert.equal(reel2.volume, 0.45, 'Reel 2 inherits volume 0.45');

    // Instagram programmatically re-mutes Reel 2 with no recent user click -> re-enforced unmuted
    reel2.muted = true;
    reel2.dispatchEvent({ type: 'volumechange' });
    assert.equal(reel2.muted, false, 'Programmatic re-mute by Instagram is overridden');
    assert.equal(reel2.volume, 0.45, 'Volume remains 0.45 after override');

    // Off-screen preloaded Reel MUST NOT be unmuted
    const offscreen = new MockVideo();
    offscreen.muted = true;
    offscreen.volume = 1;
    offscreen.currentSrc = 'https://cdn.example/reel-preload.mp4';
    offscreen._rect = { left: 200, top: 1800, right: 600, bottom: 2420, width: 400, height: 620 };
    doc.body.appendChild(offscreen);
    api.scanVideos();
    await offscreen.play();
    assert.equal(offscreen.muted, true, 'Off-screen preloaded Reel stays muted');

    // User explicitly clicks our Mute button on Reel 2 -> Reel 3 stays muted
    const muteBtns = api.getShadowRoot().querySelectorAll('.igvc-btn-mute');
    const reel2MuteBtn = muteBtns[1];
    reel2MuteBtn.dispatchEvent({ type: 'click' });
    assert.equal(reel2.muted, true, 'Reel 2 muted by explicit user click');
    assert.equal(api.getAudioSession().desiredMuted, true, 'Session records explicit user mute');

    const reel3 = new MockVideo();
    reel3.muted = true;
    reel3.volume = 1;
    reel3.currentSrc = 'https://cdn.example/reel3.mp4';
    reel3._rect = { left: 200, top: 60, right: 600, bottom: 680, width: 400, height: 620 };
    doc.body.appendChild(reel3);
    api.scanVideos();
    await reel3.play();
    assert.equal(reel3.muted, true, 'Reel 3 stays muted after explicit user mute');
  });

  await test('Smart right clearance protects Instagram native mute button and respects native mute clicks', async () => {
    const { ctx, doc, MockElement, MockVideo } = createMockEnvironment('/reels/abc/');
    await flushMicrotasks();
    const api = ctx.__IGVC_API__;

    const wideRect = { left: 200, top: 40, right: 720, bottom: 700, width: 520, height: 660, visibleRatio: 1 };
    const reelsGeom = api.computeBarGeometry(wideRect, { position: 'auto' }, '/reels/abc/');
    assert.ok(reelsGeom.rightInset >= 52, 'Reels route reserves right clearance by default');
    assert.ok(reelsGeom.x + reelsGeom.width <= wideRect.right - 52, 'Bar ends cleanly left of native mute button');

    const feedGeom = api.computeBarGeometry(wideRect, { position: 'auto' }, '/');
    assert.ok(feedGeom.rightInset >= 52, 'Feed route reserves right clearance by default');

    const storiesGeom = api.computeBarGeometry(wideRect, { position: 'auto' }, '/stories/user/123/');
    assert.equal(storiesGeom.rightInset, 8, 'Stories route keeps full width (bar lifted above reply box)');

    const topGeom = api.computeBarGeometry(wideRect, { position: 'top' }, '/reels/abc/');
    assert.equal(topGeom.rightInset, 8, 'Top position keeps full width');

    const dmGeom = api.computeBarGeometry(wideRect, { position: 'auto' }, '/direct/t/123/');
    assert.equal(dmGeom.rightInset, 8, 'Direct messages route keeps full width');

    const narrowRect = { left: 100, top: 100, right: 300, bottom: 400, width: 200, height: 300, visibleRatio: 1 };
    const narrowGeom = api.computeBarGeometry(narrowRect, { position: 'auto' }, '/reels/abc/');
    assert.equal(narrowGeom.rightInset, 8, 'Narrow video keeps full usable width');

    // DOM detection of an actual bottom-right native mute button
    const wrapper = new MockElement('div');
    wrapper._rect = { left: 200, top: 40, right: 720, bottom: 700, width: 520, height: 660 };
    const video = new MockVideo();
    video._rect = { left: 200, top: 40, right: 720, bottom: 700, width: 520, height: 660 };
    video.muted = false;
    video.paused = false;
    const nativeBtn = new MockElement('button');
    nativeBtn._rect = { left: 666, top: 650, right: 702, bottom: 686, width: 36, height: 36 };
    wrapper.appendChild(video);
    wrapper.appendChild(nativeBtn);
    doc.body.appendChild(wrapper);

    const detected = api.detectNativeMuteRightInset(video, wideRect);
    assert.equal(detected, 64, 'Detects exact button left edge + 10px padding (720 - 666 + 10 = 64)');

    api.scanVideos();
    const ctrl = api.getControllers().get(video);
    assert.equal(ctrl.lastGeometry.rightInset, 64, 'Controller applies detected native mute rightInset');
    assert.equal(ctrl.lastGeometry.width, 520 - 8 - 64, 'Bar width matches left + detected right clearance');

    // Clicking the native bottom-right mute button immediately overrides auto-unmute even right after mount
    api.getAudioSession().userInteracted = true;
    api.getAudioSession().desiredMuted = false;
    doc.dispatchEvent({ type: 'pointerdown', target: nativeBtn });
    video.muted = true;
    video.dispatchEvent({ type: 'volumechange' });
    assert.equal(video.muted, true, 'Native mute button click keeps video muted');
    assert.equal(api.getAudioSession().desiredMuted, true, 'Audio session records native mute click immediately');
  });

  console.log(`\nAll ${passed} verification checks passed.\n`);
}

run().catch((err) => {
  console.error('\nVerification FAILED:', err);
  process.exit(1);
});
