/**
 * Bộ icon thương hiệu cho PWA (apps/web/public) và app Expo (apps/mobile/assets) – một nguồn duy nhất: logo "A" navy/vàng của
 * public/icons/icon.svg (khung 512, chữ A vàng + gạch trắng). Vẽ SVG lên canvas của Chromium (Playwright – đã có trong
 * devDependencies, như scripts/build-og.mjs) rồi tự mã hoá PNG bằng node:zlib để kiểm soát kênh alpha: icon cửa hàng/iOS là RGB
 * KHÔNG alpha (App Store từ chối icon có alpha), icon "any"/foreground/thông báo là RGBA nền trong suốt.
 *
 *   node scripts/build-icons.mjs            # ghi đè PNG/ICO (commit kết quả; chỉ chạy lại khi đổi thiết kế logo)
 *   E2E_CHROME_CHANNEL=chrome node scripts/build-icons.mjs   # dùng Google Chrome cài sẵn thay Chromium của Playwright
 *
 * Vùng an toàn: maskable (W3C) – vòng tròn bán kính 40 % cạnh; Android adaptive icon – vòng tròn đường kính 66/108 cạnh. Chữ A
 * (kể cả đầu nét tròn) nằm trong bán kính ≈ 0,404 cạnh ở tỉ lệ 1 → maskable dùng 0,78, adaptive 0,66 (bán kính ≈ 0,27).
 */
/* global Image, document -- mã trong page.evaluate chạy ở Chromium */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const WEB_PUBLIC = resolve(here, '../public');
const MOBILE_ASSETS = resolve(here, '../../mobile/assets');

const NAVY = '#0B1F4B';
const GOLD = '#E6B325';
const WHITE = '#FFFFFF';

/** Chữ A (nét vàng) + gạch ngang (trắng) trong khung 512, phóng/thu quanh tâm */
function glyph(scale, { a = GOLD, bar = WHITE } = {}) {
  return (
    `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">` +
    `<path d="M128 384 L256 128 L384 384" fill="none" stroke="${a}" stroke-width="52" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M184 296 H328" stroke="${bar}" stroke-width="38" stroke-linecap="round"/></g>`
  );
}

/** Các kiểu nền: rounded = icon.svg gốc (góc trong suốt), full = tràn viền navy (iOS/maskable tự bo góc), none = trong suốt */
const ART = {
  rounded: () => `<rect width="512" height="512" rx="112" fill="${NAVY}"/>${glyph(1)}`,
  full: (scale) => `<rect width="512" height="512" fill="${NAVY}"/>${glyph(scale)}`,
  solid: () => `<rect width="512" height="512" fill="${NAVY}"/>`,
  foreground: (scale) => glyph(scale),
  mono: (scale) => glyph(scale, { a: WHITE, bar: WHITE }),
};

const svg = (size, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">${body}</svg>`;

/** Danh sách tệp sinh: [đường dẫn, cạnh px, thân SVG, opaque (RGB không alpha)] */
const OUTPUTS = [
  // PWA – manifest (any + maskable), iOS apple-touch-icon 180 (đặc, iOS tự bo góc), favicon PNG
  [`${WEB_PUBLIC}/icons/icon-192.png`, 192, ART.rounded(), false],
  [`${WEB_PUBLIC}/icons/icon-512.png`, 512, ART.rounded(), false],
  [`${WEB_PUBLIC}/icons/icon-192-maskable.png`, 192, ART.full(0.78), true],
  [`${WEB_PUBLIC}/icons/icon-512-maskable.png`, 512, ART.full(0.78), true],
  [`${WEB_PUBLIC}/icons/apple-touch-icon.png`, 180, ART.full(0.9), true],
  [`${WEB_PUBLIC}/icons/favicon-32.png`, 32, ART.rounded(), false],
  // Expo – icon cửa hàng 1024 (không alpha), adaptive icon Android (foreground/background/monochrome – Android 13), splash, thông báo
  [`${MOBILE_ASSETS}/icon.png`, 1024, ART.full(0.9), true],
  [`${MOBILE_ASSETS}/adaptive-icon-foreground.png`, 1024, ART.foreground(0.66), false],
  [`${MOBILE_ASSETS}/adaptive-icon-background.png`, 1024, ART.solid(), true],
  [`${MOBILE_ASSETS}/adaptive-icon-monochrome.png`, 1024, ART.mono(0.66), false],
  [`${MOBILE_ASSETS}/splash-icon.png`, 1024, ART.rounded(), false],
  // Android: icon thanh trạng thái trắng trên nền trong suốt (hệ thống tô màu `color`), 96 px = xxxhdpi 24 dp
  [`${MOBILE_ASSETS}/notification-icon.png`, 96, ART.mono(1.5), false],
];
/** favicon.ico (16/32/48 – PNG nhúng) ở gốc public: trình duyệt luôn thử /favicon.ico */
const FAVICON_SIZES = [16, 32, 48];

// ----------------------------------------------------------------------------- PNG (RGB/RGBA 8 bit, không xen kẽ)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};
/** Mã hoá PNG; mỗi hàng chọn bộ lọc có tổng |byte| nhỏ nhất (heuristic chuẩn của libpng) */
function encodePng(rgba, size, opaque) {
  const ch = opaque ? 3 : 4;
  const stride = size * ch;
  const rows = [];
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(stride);
    for (let x = 0; x < size; x++) for (let c = 0; c < ch; c++) row[x * ch + c] = rgba[(y * size + x) * 4 + c];
    let best = null;
    let bestScore = Infinity;
    for (let f = 0; f < 5; f++) {
      const out = Buffer.alloc(stride + 1);
      out[0] = f;
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= ch ? row[i - ch] : 0;
        const b = prev[i];
        const c = i >= ch ? prev[i - ch] : 0;
        const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c);
        const v = (row[i] - pred) & 0xff;
        out[i + 1] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score;
        best = out;
      }
    }
    rows.push(best);
    prev = row;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = opaque ? 2 : 6; // 2 = RGB, 6 = RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** ICO chứa PNG (Windows Vista+ và mọi trình duyệt hiện hành) */
function encodeIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, png } of pngs) {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e.writeUInt16LE(1, 4); // planes
    e.writeUInt16LE(32, 6); // bit/pixel
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.png)]);
}

// ----------------------------------------------------------------------------- vẽ trong Chromium
const browser = await chromium.launch({ channel: process.env.E2E_CHROME_CHANNEL || undefined });
try {
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><body></body></html>');
  /** SVG → RGBA (canvas 2D, không làm mờ: SVG vector vẽ thẳng ở cạnh đích) */
  const rasterize = async (size, body) => {
    const b64 = await page.evaluate(
      async ({ size, markup }) => {
        const img = new Image();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        let bin = '';
        for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
        return btoa(bin);
      },
      { size, markup: svg(size, body) },
    );
    return Buffer.from(b64, 'base64');
  };

  for (const [file, size, body, opaque] of OUTPUTS) {
    const png = encodePng(await rasterize(size, body), size, opaque);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, png);
    console.log(`${opaque ? 'RGB ' : 'RGBA'} ${String(size).padStart(4)} px  ${(png.length / 1024).toFixed(1).padStart(6)} KB  ${file}`);
  }
  const icoParts = [];
  for (const size of FAVICON_SIZES) icoParts.push({ size, png: encodePng(await rasterize(size, ART.rounded()), size, false) });
  const ico = encodeIco(icoParts);
  writeFileSync(`${WEB_PUBLIC}/favicon.ico`, ico);
  console.log(`ICO  ${FAVICON_SIZES.join('/')} px  ${(ico.length / 1024).toFixed(1).padStart(6)} KB  ${WEB_PUBLIC}/favicon.ico`);
} finally {
  await browser.close();
}
