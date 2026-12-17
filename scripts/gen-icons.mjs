// 앱 아이콘 생성: 주황 바탕 + 동그란 '출' 도장
// 사용: node scripts/gen-icons.mjs  (sharp 필요)
// 결과: Android 벡터/PNG 아이콘, 웹 아이콘·favicon, store-assets
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RES = path.join(ROOT, 'android/app/src/main/res');
const BG = '#C4470F';
const FG = '#FFF6EC';

// 가운데 글자 (108×108 캔버스 기준)
const GLYPHS = {
  ko: {
    width: 4.6, ty: 54.5,
    paths: ['M54 33.5v3.2', 'M45 39.5h18', 'M54 40.5L44.5 49M54 40.5L63.5 49', 'M38.5 54.5h31', 'M54 55v5.5', 'M42.5 63h23v5.6h-23v5.6h23'],
  },
  ja: {
    width: 4.6, ty: 54,
    paths: ['M54 31v43', 'M42 36v12h24V36', 'M39 56v18h30V56'],
  },
  en: {
    width: 5.8, ty: 54,
    paths: ['M44.5 73.5V34.5h9.5a10.5 10.5 0 0 1 0 21h-9.5'],
  },
};

function fgGroup(lang = 'ko', color = FG) {
  const g = GLYPHS[lang];
  return `<g transform="rotate(-8 54 54)" fill="none" stroke="${color}" stroke-linecap="round" stroke-linejoin="round">` +
    `<circle cx="54" cy="54" r="27" stroke-width="4.2"/>` +
    `<g stroke-width="${g.width}" transform="translate(54 ${g.ty}) scale(.8) translate(-54 -54)">` +
    g.paths.map(d => `<path d="${d}"/>`).join('') + `</g></g>`;
}

// shape: 'square'(꽉 찬 정사각형) | 'rounded'(둥근 사각) | 'circle' | 'none'(투명 배경)
function svg({ lang = 'ko', shape = 'square', size = 108 } = {}) {
  let bg = '';
  if (shape === 'square') bg = `<rect width="108" height="108" fill="${BG}"/>`;
  if (shape === 'rounded') bg = `<rect width="108" height="108" rx="22" fill="${BG}"/>`;
  if (shape === 'circle') bg = `<circle cx="54" cy="54" r="54" fill="${BG}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 108 108">${bg}${fgGroup(lang)}</svg>`;
}

async function png(file, opts) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // 고해상도로 그린 뒤 줄여서 선 가장자리를 매끄럽게
  const big = Math.max(opts.size * 4, 512);
  await sharp(Buffer.from(svg({ ...opts, size: big })))
    .resize(opts.size, opts.size)
    .ensureAlpha()
    .png()
    .toFile(file);
}

// ── Android 벡터 드로어블 ──
function vectorXml(color) {
  const g = GLYPHS.ko;
  const p = (data, w) =>
    `        <path\n` +
    `            android:pathData="${data}"\n` +
    `            android:strokeColor="${color}"\n` +
    `            android:strokeWidth="${w}"\n` +
    `            android:strokeLineCap="round"\n` +
    `            android:strokeLineJoin="round" />\n`;
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <!-- 동그란 '출' 도장, -8도 기울임 -->
    <group
        android:rotation="-8"
        android:pivotX="54"
        android:pivotY="54">
${p('M27,54a27,27 0,1 0,54 0a27,27 0,1 0,-54 0', '4.2')}        <!-- 글자: translate(54 54.5) scale(.8) translate(-54 -54) -->
        <group
            android:pivotX="54"
            android:pivotY="54"
            android:scaleX="0.8"
            android:scaleY="0.8"
            android:translateY="0.5">
    ${p(g.paths.join(' '), String(g.width)).replace(/\n {8}/g, '\n            ')}        </group>
    </group>
</vector>
`;
}

const backgroundXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="${BG}"
        android:pathData="M0,0h108v108h-108z" />
</vector>
`;

const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
`;

const w = (rel, text) => fs.writeFileSync(path.join(ROOT, rel), text);

w('android/app/src/main/res/drawable/ic_launcher_background.xml', backgroundXml);
w('android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml', vectorXml(FG));
w('android/app/src/main/res/drawable-v24/ic_launcher_monochrome.xml', vectorXml('#FFFFFFFF'));
w('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml', adaptiveXml);
w('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml', adaptiveXml);
w('android/app/src/main/res/values/ic_launcher_background.xml',
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BG}</color>\n</resources>`);

// ── Android PNG (API 24~25용 + 예전 전경 PNG) ──
const DENS = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [d, s] of Object.entries(DENS)) {
  await png(path.join(RES, `mipmap-${d}/ic_launcher.png`), { size: s, shape: 'rounded' });
  await png(path.join(RES, `mipmap-${d}/ic_launcher_round.png`), { size: s, shape: 'circle' });
  await png(path.join(RES, `mipmap-${d}/ic_launcher_foreground.png`), { size: s * 108 / 48, shape: 'none' });
}

// ── 웹 ──
await png(path.join(ROOT, 'assets/icons/icon-192.png'), { size: 192, shape: 'rounded' });
await png(path.join(ROOT, 'assets/icons/icon-512.png'), { size: 512, shape: 'rounded' });
await png(path.join(ROOT, 'assets/icons/icon-maskable.png'), { size: 512, shape: 'square' });
await png(path.join(ROOT, 'assets/icons/favicon-32.png'), { size: 32, shape: 'rounded' });
w('assets/icons/icon.svg', svg({ shape: 'rounded', size: 512 }) + '\n');

// ── 스토어 ──
fs.mkdirSync(path.join(ROOT, 'store-assets'), { recursive: true });
await png(path.join(ROOT, 'store-assets/icon-512.png'), { size: 512, shape: 'square' });
w('store-assets/icon.svg', svg({ lang: 'ko', size: 512 }) + '\n');
w('store-assets/icon-ja.svg', svg({ lang: 'ja', size: 512 }) + '\n');
w('store-assets/icon-en.svg', svg({ lang: 'en', size: 512 }) + '\n');

console.log('done');
