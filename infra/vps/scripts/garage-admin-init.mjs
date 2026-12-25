#!/usr/bin/env node
/**
 * Khởi tạo Garage v2 qua Admin API (HTTP) – dùng khi KHÔNG có shell để gọi CLI `garage` (image Garage là scratch), vd
 * infra/docker/compose.staging-like.yml (service garage-init, image api có sẵn Node + @aws-sdk/client-s3). VPS dùng
 * scripts/garage-init.sh (CLI qua docker exec) – hai cách cho cùng kết quả, cùng idempotent:
 *   layout một nút → nhập khoá S3 → tạo bucket + quyền RWO → website cho bucket công khai → CORS + lifecycle (S3 API).
 * Env: GARAGE_ADMIN_URL (http://garage:3903), GARAGE_ADMIN_TOKEN, GARAGE_ZONE (dc1), GARAGE_CAPACITY_GB (10),
 *      S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, GARAGE_KEY_NAME (allingo-app), GARAGE_BUCKETS (allingo-media,…),
 *      GARAGE_PUBLIC_BUCKETS (allingo-media), S3_SETUP_ENDPOINT (http://garage:3900), S3_REGION (garage), S3_CORS_ORIGINS (dấu phẩy).
 * Không in secret.
 */
import { PutBucketCorsCommand, PutBucketLifecycleConfigurationCommand, S3Client } from '@aws-sdk/client-s3';

const env = process.env;
const admin = (env.GARAGE_ADMIN_URL ?? 'http://garage:3903').replace(/\/$/, '');
const list = (v, d) =>
  (v ?? d)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
const buckets = list(env.GARAGE_BUCKETS, 'allingo-media,allingo-recordings,allingo-invoices');
const publicBuckets = list(env.GARAGE_PUBLIC_BUCKETS, 'allingo-media');
const keyName = env.GARAGE_KEY_NAME ?? 'allingo-app';
const keyId = env.S3_ACCESS_KEY_ID;
const keySecret = env.S3_SECRET_ACCESS_KEY;
if (!env.GARAGE_ADMIN_TOKEN || !keyId || !keySecret)
  throw new Error('Thiếu GARAGE_ADMIN_TOKEN / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY');

async function call(method, path, body) {
  const res = await fetch(`${admin}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.GARAGE_ADMIN_TOKEN}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : {};
}
const say = (m) => process.stdout.write(`garage-init: ${m}\n`);

// Chờ admin API (garage vừa khởi động)
for (let i = 0; ; i++) {
  try {
    await call('GET', '/v2/GetClusterHealth');
    break;
  } catch (e) {
    if (i >= 30) throw e;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// 1) Layout một nút
const status = await call('GET', '/v2/GetClusterStatus');
if (!status.layoutVersion) {
  const node = status.nodes[0];
  const capacity = Math.round(Number(env.GARAGE_CAPACITY_GB ?? 10) * 1e9);
  await call('POST', '/v2/UpdateClusterLayout', {
    roles: [{ id: node.id, zone: env.GARAGE_ZONE ?? 'dc1', capacity, tags: [] }],
  });
  await call('POST', '/v2/ApplyClusterLayout', { version: 1 });
  say(`layout: nút ${node.id.slice(0, 16)} – ${capacity} byte`);
} else say(`layout đã có (phiên bản ${status.layoutVersion})`);

// 2) Khoá S3
try {
  await call('GET', `/v2/GetKeyInfo?id=${encodeURIComponent(keyId)}`);
  say(`khoá ${keyName} đã có`);
} catch (e) {
  if (e.status !== 404 && e.status !== 400) throw e;
  await call('POST', '/v2/ImportKey', { accessKeyId: keyId, secretAccessKey: keySecret, name: keyName });
  say(`đã nhập khoá ${keyName}`);
}

// 3) Bucket + quyền + website
for (const b of buckets) {
  let info;
  try {
    info = await call('GET', `/v2/GetBucketInfo?globalAlias=${encodeURIComponent(b)}`);
    say(`bucket ${b} đã có`);
  } catch (e) {
    if (e.status !== 404 && e.status !== 400) throw e;
    info = await call('POST', '/v2/CreateBucket', { globalAlias: b });
    say(`đã tạo bucket ${b}`);
  }
  await call('POST', '/v2/AllowBucketKey', {
    bucketId: info.id,
    accessKeyId: keyId,
    permissions: { read: true, write: true, owner: true },
  });
  if (publicBuckets.includes(b)) {
    await call('POST', `/v2/UpdateBucket?id=${encodeURIComponent(info.id)}`, {
      websiteAccess: { enabled: true, indexDocument: 'index.html', errorDocument: null },
    });
    say(`${b}: bật website (đọc công khai)`);
  }
}

// 4) CORS + lifecycle qua S3 API
const origins = list(env.S3_CORS_ORIGINS, '');
const s3 = new S3Client({
  endpoint: env.S3_SETUP_ENDPOINT ?? 'http://garage:3900',
  region: env.S3_REGION ?? 'garage',
  forcePathStyle: true,
  credentials: { accessKeyId: keyId, secretAccessKey: keySecret },
});
for (const b of buckets) {
  if (origins.length) {
    await s3.send(
      new PutBucketCorsCommand({
        Bucket: b,
        CORSConfiguration: {
          CORSRules: [
            {
              AllowedOrigins: origins,
              AllowedMethods: ['GET', 'HEAD', 'PUT'],
              AllowedHeaders: ['*'],
              ExposeHeaders: ['ETag'],
              MaxAgeSeconds: 3600,
            },
          ],
        },
      }),
    );
  }
  await s3.send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket: b,
      LifecycleConfiguration: {
        Rules: [
          {
            ID: 'abort-incomplete-multipart',
            Status: 'Enabled',
            Filter: { Prefix: '' },
            AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 },
          },
        ],
      },
    }),
  );
}
s3.destroy();
say(`xong – ${buckets.length} bucket, CORS: ${origins.join(', ') || '(không)'}`);
