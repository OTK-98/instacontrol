# InstaControl — متحكم فيديوهات انستغرام

[![CI & Release](https://github.com/OTK-98/instacontrol/actions/workflows/ci.yml/badge.svg)](https://github.com/OTK-98/instacontrol/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-e1306c.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-4f5bd5.svg)](manifest.json)

إضافة متصفح مفتوحة المصدر (وملف Userscript) تحل مشكلة عدم القدرة على تقديم أو ترجيع والتحكم في فيديوهات **انستغرام** (المنشورات، الريلز، القصص، والرسائل) على **جميع المتصفحات**.

[English Guide](#english-guide) · [أحدث الإصدارات (Releases)](https://github.com/OTK-98/instacontrol/releases/latest) · [الإبلاغ عن مشكلة](https://github.com/OTK-98/instacontrol/issues)

---

## المميزات

- **شريط تقدم (Seek Bar) تفاعلي** مع معاينة الوقت عند تمرير المؤشر وسحب سلس دون تقطع الصوت.
- **أزرار تقديم وترجيع سريعة** (`-5ث` / `+5ث` افتراضياً، وقابلة للتعديل إلى `3` أو `5` أو `10` أو `15` ثانية).
- **التحكم في سرعة التشغيل** (`0.25x` حتى `2x`).
- **التحكم في الصوت** مع زر كتم وشريط تمرير وتذكّر مستوى الصوت المفضّل.
- **صورة داخل صورة (PiP)** و**ملء الشاشة (Fullscreen)** مع إخفاء الشريط المخصص وإظهار عناصر التحكم الأصلية تلقائياً أثناء ملء الشاشة.
- **دعم ذكي للقصص والنوافذ المنبثقة (Stories & Modals)**:
  - يرفع الشريط تلقائياً في القصص حتى لا يغطي مربع الرد.
  - يخفي أشرطة الفيديوهات الخلفية تلقائياً عند فتح فيديو داخل نافذة منبثقة أو عند تحريك السلايدر (Carousel).
- **عزل كامل باستخدام Shadow DOM** دون أي تعديل على عناصر انستغرام الداخلية، مما يمنع تكسّر الموقع أو فقدان التحكم عند التنقل.
- **دعم كامل للعربية (RTL) والإنجليزية (LTR)** مع إمكانية التبديل السريع من نافذة الإعدادات.
- **بدون أي تبعيات خارجية** وبصلاحية واحدة فقط (`storage`).

---

## التثبيت على جميع المتصفحات

### 1. Google Chrome / Microsoft Edge / Brave / Opera / Vivaldi (المتصفحات المبنية على Chromium)
يمكنك التثبيت فوراً **بدون الحاجة إلى Node.js** بإحدى الطريقتين:
- تحميل `instacontrol-chromium.zip` من [صفحة الإصدارات (Releases)](https://github.com/OTK-98/instacontrol/releases/latest) وفك ضغطه، أو
- تحميل/استنساخ المستودع واستخدام المجلد الرئيسي مباشرةً (`manifest.json` جاهز للاستخدام).

ثم اتبع الخطوات التالية:
1. افتح صفحة الإضافات في متصفحك:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
   - Opera: `opera://extensions`
   - Vivaldi: `vivaldi://extensions`
2. فعّل **وضع المطوّر (Developer Mode)**.
3. اضغط **تحميل إضافة غير مضغوطة (Load unpacked)**.
4. اختر مجلد الإضافة (أو `dist/chromium` إذا قمت بالبناء محلياً).

### 2. Mozilla Firefox (سطح المكتب و Android)
- **للتثبيت المؤقت (فوري):**
  1. افتح `about:debugging#/runtime/this-firefox`.
  2. اضغط **Load Temporary Add-on...**.
  3. اختر `dist/firefox/manifest.json` (بعد البناء) أو ملف `instacontrol-firefox.xpi` من [الإصدارات](https://github.com/OTK-98/instacontrol/releases/latest).

### 3. Safari (macOS و iOS) وجميع المتصفحات الأخرى (عبر Userscript)
1. ثبّت إضافة **Userscripts** أو **Tampermonkey** على Safari أو Orion أو غيرهما.
2. حمّل `instagram-video-controls.user.js` من [صفحة الإصدارات](https://github.com/OTK-98/instacontrol/releases/latest) (أو `dist/userscript/instagram-video-controls.user.js` بعد البناء) وقم بتثبيته.
3. يمكنك التحكم بالإعدادات (تفعيل/تعطيل، الإظهار الدائم، مقدار القفز، تبديل اللغة) من قائمة إضافة الـ Userscript.
- *(اختياري على macOS مع Xcode)*: يمكنك تحويل مجلد `dist/chromium` إلى إضافة Safari أصلية باستخدام:
  ```bash
  xcrun safari-web-extension-converter dist/chromium
  ```

---

## اختصارات لوحة المفاتيح

| الاختصار | الوظيفة |
| --- | --- |
| `←` / `→` | ترجيع / تقديم بمقدار القفز المحدد |
| `J` / `L` | ترجيع / تقديم سريع (ضعف المقدار، بحد أدنى 10 ثوانٍ) |
| `K` أو `Space` | تشغيل / إيقاف مؤقت |
| `M` | كتم / تشغيل الصوت |
| `F` | ملء الشاشة |
| `<` / `>` (`Shift+,` / `Shift+.`) | تقليل / زيادة سرعة التشغيل |
| `0` – `9` | الانتقال إلى 0%–90% من الفيديو |

*(تتوقف الاختصارات تلقائياً عند الكتابة داخل حقول البحث أو التعليقات أو الرسائل.)*

---

## بنية المشروع

```text
├── manifest.json            # بيان الإضافة (Manifest V3) جاهز للتحميل المباشر
├── _locales/                # الترجمات (ar / en)
├── icons/                   # أيقونات PNG (16 / 32 / 48 / 128)
├── src/
│   ├── shared/config.js     # الإعدادات المشتركة والترجمة ومحوّل التخزين
│   ├── content/content.js   # شريط التحكم المعزول داخل Shadow DOM والاختصارات
│   ├── content/overlay.css  # تنسيقات شريط التحكم
│   └── popup/               # واجهة الإعدادات (RTL/LTR)
├── scripts/
│   ├── crc32.mjs            # أداة CRC32 مشتركة لبناء PNG و ZIP
│   ├── generate-icons.mjs   # توليد الأيقونات برمجياً بدون تبعيات
│   └── build.mjs            # بناء حزم Chromium و Firefox و Userscript
├── tests/verify.mjs         # فحوصات الصياغة والأمان والمحاكاة السلوكية
└── .github/workflows/ci.yml # بناء واختبار وإصدار تلقائي على GitHub
```

## البناء والاختبار (للمطورين)

يتطلب المشروع فقط Node.js (بدون `npm install`):

```bash
npm run all
```

أو بشكل منفصل:
- `npm run generate-icons` — إنشاء أيقونات PNG (16/32/48/128)
- `npm run build` — بناء `dist/chromium` و `dist/firefox` و Userscript وملفات `.zip` / `.xpi`
- `npm test` — تشغيل جميع الفحوصات واختبارات المحاكاة السلوكية

---

## English Guide

**InstaControl** is a zero-dependency, open-source, cross-browser extension (and Userscript) that adds a seek bar, rewind/fast-forward buttons, playback speed control, volume slider, Picture-in-Picture, fullscreen controls, and keyboard shortcuts to Instagram videos (Feed, Reels, Stories, and DMs).

### Installation

- **Chrome / Edge / Brave / Opera / Vivaldi**: Download `instacontrol-chromium.zip` from [Releases](https://github.com/OTK-98/instacontrol/releases/latest) (or clone/download the repo — no Node.js required), open `chrome://extensions` (or your browser's extensions page), enable **Developer Mode**, click **Load unpacked**, and select the extracted folder (or repo root).
- **Firefox**: Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and choose `dist/firefox/manifest.json` or `instacontrol-firefox.xpi` from [Releases](https://github.com/OTK-98/instacontrol/releases/latest).
- **Safari (macOS/iOS) & other browsers**: Install `instagram-video-controls.user.js` from [Releases](https://github.com/OTK-98/instacontrol/releases/latest) via **Userscripts** or **Tampermonkey**, or convert `dist/chromium` on macOS with `xcrun safari-web-extension-converter dist/chromium`.

### Build & Verify

```bash
npm run all
```

## الترخيص / License

مرخّص بموجب رخصة [MIT](LICENSE) — يمكنك استخدامه وتعديله ومشاركته بحرية.
