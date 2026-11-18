#!/usr/bin/env node
/**
 * Đợt 6 (T9) – JS client tải lần đầu theo route từ kết quả `next build` (Turbopack không còn in cột kích thước).
 * Cách tính: rootMainFiles (runtime) ∪ entryJSFiles của mọi layout/template/page trên đường dẫn route (client reference
 * manifest) – KHÔNG gồm chunk `next/dynamic`/`import()` tải sau. Báo cáo raw + gzip (mức 9) và so với ngân sách.
 *
 *   node scripts/route-js.mjs                  # bảng các route trong perf-budget.json
 *   node scripts/route-js.mjs --json           # JSON (CI lưu artifact)
 *   node scripts/route-js.mjs --check          # mã thoát 1 nếu route nào vượt ngân sách gzip
 *   node scripts/route-js.mjs --top=<route>    # 15 chunk lớn nhất của một route (phân tích)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NEXT = path.join(ROOT, '.next');
const budget = JSON.parse(fs.readFileSync(path.join(ROOT, 'perf-budget.json'), 'utf8'));
const args = new Map(process.argv.slice(2).map((a) => (a.includes('=') ? a.split(/=(.*)/s).slice(0, 2) : [a, 'true'])));

function readManifest(route) {
  const dir = path.join(NEXT, 'server', 'app', ...route.split('/').filter(Boolean));
  const file = `${dir}_client-reference-manifest.js`;
  if (!fs.existsSync(file)) throw new Error(`Không thấy manifest của ${route} – chạy \`pnpm build\` trước`);
  const ctx = { globalThis: {} };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctx);
  const man = ctx.__RSC_MANIFEST[route];
  const build = JSON.parse(fs.readFileSync(path.join(dir, 'build-manifest.json'), 'utf8'));
  return { man, build };
}

/** Các segment layout/template/page nằm trên đường dẫn route (khoá manifest dạng `[project]/apps/web/src/app/...`) */
function segmentKeys(man, route) {
  const appPrefix = Object.keys(man.entryJSFiles)
    .find((k) => k.includes('/src/app/'))
    ?.replace(/\/src\/app\/.*$/, '/src/app');
  const parts = route
    .replace(/\/page$/, '')
    .split('/')
    .filter(Boolean);
  const keys = [];
  for (let i = 0; i <= parts.length; i++) {
    const base = [appPrefix, ...parts.slice(0, i)].join('/');
    for (const kind of ['layout', 'template']) keys.push(`${base}/${kind}`);
  }
  keys.push(`${[appPrefix, ...parts].join('/')}/page`);
  return keys.filter((k) => k in man.entryJSFiles);
}

const sizeCache = new Map();
function chunkSize(rel) {
  if (!sizeCache.has(rel)) {
    const buf = fs.readFileSync(path.join(NEXT, rel.replace(/^\/?_next\//, '').replace(/^\//, '')));
    sizeCache.set(rel, { raw: buf.length, gzip: zlib.gzipSync(buf, { level: 9 }).length });
  }
  return sizeCache.get(rel);
}

function measure(route) {
  const { man, build } = readManifest(route);
  const files = new Set(build.rootMainFiles);
  for (const k of segmentKeys(man, route)) for (const f of man.entryJSFiles[k]) files.add(f);
  let raw = 0;
  let gzip = 0;
  const chunks = [];
  for (const f of files) {
    const s = chunkSize(f);
    raw += s.raw;
    gzip += s.gzip;
    chunks.push({ file: f, ...s });
  }
  return {
    route,
    chunks: files.size,
    rawKb: raw / 1024,
    gzipKb: gzip / 1024,
    top: chunks.sort((a, b) => b.gzip - a.gzip).slice(0, 15),
  };
}

const fmt = (n) => n.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

if (args.has('--top')) {
  const m = measure(args.get('--top'));
  for (const c of m.top)
    process.stdout.write(`${fmt(c.gzip / 1024).padStart(8)} KB gz  ${fmt(c.raw / 1024).padStart(8)} KB  ${c.file}\n`);
  process.exit(0);
}

const rows = Object.entries(budget.routes).map(([route, b]) => ({
  ...measure(route),
  label: b.label,
  budgetGzipKb: b.gzipKb,
}));
if (args.has('--json')) {
  process.stdout.write(
    `${JSON.stringify(
      rows.map((r) => ({
        route: r.route,
        label: r.label,
        chunks: r.chunks,
        rawKb: r.rawKb,
        gzipKb: r.gzipKb,
        budgetGzipKb: r.budgetGzipKb,
      })),
      null,
      2,
    )}\n`,
  );
} else {
  process.stdout.write('JS tải lần đầu theo route (raw / gzip, KB) – ngân sách gzip trong perf-budget.json\n\n');
  for (const r of rows) {
    const over = r.gzipKb > r.budgetGzipKb;
    process.stdout.write(
      `${over ? '✗' : '✓'} ${r.label.padEnd(26)} ${fmt(r.rawKb).padStart(9)} / ${fmt(r.gzipKb).padStart(7)}  (ngân sách ${fmt(r.budgetGzipKb)}, ${r.chunks} chunk)\n`,
    );
  }
}
if (args.has('--check') && rows.some((r) => r.gzipKb > r.budgetGzipKb)) process.exitCode = 1;
