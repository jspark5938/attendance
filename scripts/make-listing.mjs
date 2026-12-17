// Play 스토어 등록 이미지 만들기
// 사용: node scripts/make-listing.mjs
// 입력: store-assets/listing/raw/*.png (폰 캡처에서 상태 표시줄·시스템 버튼 줄을 잘라 낸 1080×2084)
// 출력: store-assets/listing/phone-*.png (1080×1920), feature-graphic.png (1024×500)
// Windows의 Chrome(없으면 Edge)를 화면 없이 실행해 HTML을 그린다. 글꼴은 앱과 같은 Pretendard.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'store-assets/listing');
const RAW = path.join(OUT, 'raw');
const FONTS = pathToFileURL(path.join(ROOT, 'assets/fonts')).href;
const BG = '#C4470F';
const FG = '#FFF6EC';

const SHOTS = [
  ['1-home', '오늘 수업과 출석 현황을 한눈에'],
  ['2-attendance', '이름만 누르면 출석 체크 끝'],
  ['3-students', '반별 학생과 수강 기간을 깔끔하게'],
  ['4-stats-premium', '결석이 잦은 학생을 먼저 알려줘요'],
  ['5-subscription', '광고 없이, 프리미엄으로 더 편하게'],
  ['6-dark-mode', '밤에도 눈이 편한 다크 모드'],
];

const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const BROWSER = BROWSERS.find(p => fs.existsSync(p));
if (!BROWSER) throw new Error('Chrome이나 Edge를 찾지 못했습니다');

const fontFace = `
  @font-face { font-family: P; font-weight: 500; src: url('${FONTS}/Pretendard-Medium.subset.woff2'); }
  @font-face { font-family: P; font-weight: 700; src: url('${FONTS}/Pretendard-Bold.subset.woff2'); }
  html, body { margin: 0; padding: 0; overflow: hidden; }
  body { font-family: P, sans-serif; background: ${BG}; color: ${FG}; }`;

// 동그란 '출' 도장 (앱 아이콘과 같은 그림)
const STAMP = `<g transform="rotate(-8 54 54)" fill="none" stroke="${FG}" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="54" cy="54" r="27" stroke-width="4.2"/>
  <g stroke-width="4.6" transform="translate(54 54.5) scale(.8) translate(-54 -54)">
    <path d="M54 33.5v3.2"/><path d="M45 39.5h18"/><path d="M54 40.5L44.5 49M54 40.5L63.5 49"/>
    <path d="M38.5 54.5h31"/><path d="M54 55v5.5"/><path d="M42.5 63h23v5.6h-23v5.6h23"/></g></g>`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-'));

function render(html, w, h, outFile) {
  const htmlFile = path.join(tmp, 'page.html');
  const shot = path.join(tmp, 'shot.png');
  fs.writeFileSync(htmlFile, html);
  fs.rmSync(shot, { force: true });
  execFileSync(BROWSER, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--allow-file-access-from-files', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(tmp, 'profile')}`,
    `--window-size=${w},${h}`, `--screenshot=${shot}`, pathToFileURL(htmlFile).href,
  ], { stdio: 'ignore' });
  // Play 규격: 알파 없는 24비트 PNG, 정확한 크기
  return sharp(shot).resize(w, h, { fit: 'cover', position: 'top' }).flatten({ background: BG }).removeAlpha().png().toFile(outFile);
}

// ── 휴대전화 스크린샷 1080×1920 (9:16) ──
for (const [name, caption] of SHOTS) {
  const img = pathToFileURL(path.join(RAW, `${name}.png`)).href;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${fontFace}
    body { width: 1080px; height: 1920px; position: relative;
      background: radial-gradient(120% 60% at 50% 0%, #D4591F 0%, ${BG} 60%); }
    .cap { position: absolute; top: 0; left: 0; right: 0; height: 300px; display: flex;
      align-items: center; justify-content: center; text-align: center;
      font-weight: 700; font-size: 62px; letter-spacing: -1.5px; white-space: nowrap; }
    .phone { position: absolute; top: 300px; left: 140px; width: 800px; height: 1544px;
      border-radius: 44px; overflow: hidden; background: #000;
      box-shadow: 0 30px 80px rgba(60, 20, 0, .45), 0 0 0 10px rgba(255, 246, 236, .16); }
    .phone img { width: 100%; height: 100%; display: block; }
  </style></head><body>
    <div class="cap">${caption}</div>
    <div class="phone"><img src="${img}"></div>
  </body></html>`;
  await render(html, 1080, 1920, path.join(OUT, `phone-${name}.png`));
  console.log('phone', name);
}

// ── 그래픽 이미지 1024×500 ──
{
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${fontFace}
    body { width: 1024px; height: 500px; display: flex; align-items: center; justify-content: center; gap: 56px;
      background: radial-gradient(90% 120% at 20% 30%, #D4591F 0%, ${BG} 65%); }
    svg { width: 300px; height: 300px; flex: none; }
    .name { font-weight: 700; font-size: 92px; letter-spacing: -3px; line-height: 1.1; }
    .sub { font-weight: 500; font-size: 36px; letter-spacing: -.8px; margin-top: 18px; opacity: .92; }
  </style></head><body>
    <svg viewBox="12 12 84 84">${STAMP}</svg>
    <div><div class="name">간편출석부</div><div class="sub">이름만 누르면 출석 체크 끝</div></div>
  </body></html>`;
  await render(html, 1024, 500, path.join(OUT, 'feature-graphic.png'));
  console.log('feature-graphic');
}

fs.rmSync(tmp, { recursive: true, force: true });
