import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { crc32 } from './crc32.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const CHROMIUM_DIR = path.join(DIST, 'chromium');
const FIREFOX_DIR = path.join(DIST, 'firefox');
const USERSCRIPT_DIR = path.join(DIST, 'userscript');

const COPY_ITEMS = ['icons', '_locales', 'src'];

// ---------------------------------------------------------------------------
// Minimal Pure-Node ZIP Builder (POSIX '/' paths, Deflate level 9)
// ---------------------------------------------------------------------------
function walkFiles(dir, baseDir) {
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      results.push({ full, rel });
    }
  }
  return results;
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime = ((date.getHours() & 0x1f) << 11) |
                  ((date.getMinutes() & 0x3f) << 5) |
                  (Math.floor(date.getSeconds() / 2) & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) |
                  (((date.getMonth() + 1) & 0x0f) << 5) |
                  (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function createZipBuffer(sourceDir) {
  const files = walkFiles(sourceDir, sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const now = dosDateTime(new Date());

  for (const file of files) {
    const nameBuf = Buffer.from(file.rel, 'utf8');
    const raw = fs.readFileSync(file.full);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const crc = crc32(raw);

    // Local file header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    lfh.writeUInt16LE(8, 8); // deflate
    lfh.writeUInt16LE(now.dosTime, 10);
    lfh.writeUInt16LE(now.dosDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28); // extra len

    localParts.push(lfh, nameBuf, compressed);

    // Central directory header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cdh.writeUInt16LE(8, 10); // deflate
    cdh.writeUInt16LE(now.dosTime, 12);
    cdh.writeUInt16LE(now.dosDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra len
    cdh.writeUInt16LE(0, 32); // comment len
    cdh.writeUInt16LE(0, 34); // disk start
    cdh.writeUInt16LE(0, 36); // internal attrs
    cdh.writeUInt32LE(0, 38); // external attrs
    cdh.writeUInt32LE(offset, 42); // local header offset

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compressed.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // disk num
  eocd.writeUInt16LE(0, 6); // central dir disk
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment len

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(s, d);
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
    }
  }
}

function buildExtensionDir(targetDir, manifestObj) {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });
  for (const item of COPY_ITEMS) {
    copyDirRecursive(path.join(ROOT, item), path.join(targetDir, item));
  }
  fs.writeFileSync(
    path.join(targetDir, 'manifest.json'),
    JSON.stringify(manifestObj, null, 2) + '\n',
    'utf8'
  );
}

function buildUserscript() {
  fs.rmSync(USERSCRIPT_DIR, { recursive: true, force: true });
  fs.mkdirSync(USERSCRIPT_DIR, { recursive: true });

  const css = fs.readFileSync(path.join(ROOT, 'src', 'content', 'overlay.css'), 'utf8');
  const configJs = fs.readFileSync(path.join(ROOT, 'src', 'shared', 'config.js'), 'utf8');
  const contentJs = fs.readFileSync(path.join(ROOT, 'src', 'content', 'content.js'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

  const header = [
    '// ==UserScript==',
    '// @name         InstaControl — Instagram Video Controls',
    '// @name:ar      InstaControl — متحكم فيديوهات انستغرام',
    '// @namespace    https://github.com/OTK-98/instacontrol',
    '// @homepageURL  https://github.com/OTK-98/instacontrol',
    '// @supportURL   https://github.com/OTK-98/instacontrol/issues',
    '// @license      MIT',
    `// @version      ${pkg.version}`,
    '// @description  Adds a seek bar, rewind/fast-forward buttons, playback speed, volume, PiP, fullscreen, and keyboard shortcuts to Instagram videos.',
    '// @description:ar يضيف شريط تقدم، وأزرار تقديم وترجيع، والتحكم بالسرعة والصوت، وصورة داخل صورة، وملء الشاشة، واختصارات لوحة المفاتيح لفيديوهات انستغرام.',
    '// @match        https://www.instagram.com/*',
    '// @match        https://instagram.com/*',
    '// @match        https://m.instagram.com/*',
    '// @run-at       document-idle',
    '// @grant        GM_getValue',
    '// @grant        GM_setValue',
    '// @grant        GM_registerMenuCommand',
    '// ==/UserScript==',
    ''
  ].join('\n');

  const menuSnippet = `
(function registerIGVCMenu() {
  'use strict';
  if (typeof GM_registerMenuCommand !== 'function' || !globalThis.IGVCShared) return;
  const { StorageAdapter, SKIP_OPTIONS, getStrings, resolveLanguage } = globalThis.IGVCShared;

  async function initMenu() {
    const s = await StorageAdapter.getSettings();
    const t = getStrings(s.language);
    const stateText = s.enabled ? t.stateOn : t.stateOff;
    const alwaysText = s.alwaysShow ? t.stateOn : t.stateOff;

    GM_registerMenuCommand(t.menuToggleEnabled.replace('{state}', stateText), async () => {
      const cur = await StorageAdapter.getSettings();
      await StorageAdapter.saveSettings({ enabled: !cur.enabled });
    });

    GM_registerMenuCommand(t.menuToggleAlwaysShow.replace('{state}', alwaysText), async () => {
      const cur = await StorageAdapter.getSettings();
      await StorageAdapter.saveSettings({ alwaysShow: !cur.alwaysShow });
    });

    GM_registerMenuCommand(t.menuCycleSkip.replace('{s}', String(s.skipSeconds)), async () => {
      const cur = await StorageAdapter.getSettings();
      const idx = SKIP_OPTIONS.indexOf(cur.skipSeconds);
      const next = SKIP_OPTIONS[(idx + 1) % SKIP_OPTIONS.length];
      await StorageAdapter.saveSettings({ skipSeconds: next });
    });

    GM_registerMenuCommand(t.menuToggleLang, async () => {
      const cur = await StorageAdapter.getSettings();
      const curLang = resolveLanguage(cur.language);
      await StorageAdapter.saveSettings({ language: curLang === 'ar' ? 'en' : 'ar' });
    });
  }

  initMenu();
})();
`;

  const bundle = [
    header,
    '(function igvcUserscriptBootstrap() {',
    "  'use strict';",
    `  globalThis.__IGVC_INLINE_CSS__ = ${JSON.stringify(css)};`,
    '})();',
    '',
    configJs,
    '',
    contentJs,
    '',
    menuSnippet
  ].join('\n');

  const outFile = path.join(USERSCRIPT_DIR, 'instagram-video-controls.user.js');
  fs.writeFileSync(outFile, bundle, 'utf8');
  return outFile;
}

function main() {
  fs.mkdirSync(DIST, { recursive: true });
  const baseManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

  // 1. Chromium build (clean MV3, no browser_specific_settings)
  const chromiumManifest = { ...baseManifest };
  delete chromiumManifest.browser_specific_settings;
  buildExtensionDir(CHROMIUM_DIR, chromiumManifest);

  // 2. Firefox build (MV3 with gecko metadata + data_collection_permissions)
  const firefoxManifest = {
    ...baseManifest,
    browser_specific_settings: {
      gecko: {
        id: 'instacontrol@otk-98.github.io',
        strict_min_version: '109.0',
        data_collection_permissions: {
          required: ['none']
        }
      },
      gecko_android: {
        strict_min_version: '120.0'
      }
    }
  };
  buildExtensionDir(FIREFOX_DIR, firefoxManifest);

  // 3. Userscript build (Safari / Orion / Tampermonkey / Userscripts)
  const userscriptPath = buildUserscript();

  // 4. Archives
  const chromiumZip = createZipBuffer(CHROMIUM_DIR);
  const chromiumZipPath = path.join(DIST, 'instacontrol-chromium.zip');
  fs.writeFileSync(chromiumZipPath, chromiumZip);

  const firefoxXpi = createZipBuffer(FIREFOX_DIR);
  const firefoxXpiPath = path.join(DIST, 'instacontrol-firefox.xpi');
  fs.writeFileSync(firefoxXpiPath, firefoxXpi);

  console.log('Built dist/chromium/');
  console.log('Built dist/firefox/');
  console.log(`Built ${path.relative(ROOT, userscriptPath)} (${fs.statSync(userscriptPath).size} bytes)`);
  console.log(`Built ${path.relative(ROOT, chromiumZipPath)} (${chromiumZip.length} bytes)`);
  console.log(`Built ${path.relative(ROOT, firefoxXpiPath)} (${firefoxXpi.length} bytes)`);
}

main();
