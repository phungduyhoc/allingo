#!/usr/bin/env node
/**
 * CORS + lifecycle cho 3 bucket Garage (scripts/garage-init.sh → service `s3setup` của compose, image api có @aws-sdk/client-s3).
 * Env: S3_SETUP_ENDPOINT (http://garage:3900 – gọi thẳng, SigV4 ký theo host này), S3_REGION, S3_ACCESS_KEY_ID/SECRET,
 * S3_BUCKET_MEDIA/RECORDINGS/INVOICES, DOMAIN. Không in secret.
 *
 * CORS: trình duyệt ở app.<DOMAIN> PUT ghi âm bằng URL ký (content-type + content-length đã ký) và GET/HEAD media/ghi âm;
 * cms.<DOMAIN> xem trước media. Lifecycle: chỉ huỷ multipart dở dang sau 1 ngày (thời hạn ghi âm 90/365 ngày do job
 * ops.retention_cleanup của ứng dụng thực hiện theo learn.recordings.expires_at).
 */
import {
  GetBucketCorsCommand,
  PutBucketCorsCommand,
  PutBucketLifecycleConfigurationCommand,
  S3Client,
} from '@aws-sdk/client-s3';

const env = process.env;
const domain = env.DOMAIN;
if (!domain) throw new Error('Thiếu DOMAIN');
const origins = [`https://app.${domain}`, `https://api.${domain}`, `https://cms.${domain}`];

const s3 = new S3Client({
  endpoint: env.S3_SETUP_ENDPOINT ?? 'http://garage:3900',
  region: env.S3_REGION ?? 'garage',
  forcePathStyle: true,
  credentials: { accessKeyId: env.S3_ACCESS_KEY_ID ?? '', secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? '' },
});

const buckets = [
  env.S3_BUCKET_MEDIA ?? 'allingo-media',
  env.S3_BUCKET_RECORDINGS ?? 'allingo-recordings',
  env.S3_BUCKET_INVOICES ?? 'allingo-invoices',
];

for (const bucket of buckets) {
  await s3.send(
    new PutBucketCorsCommand({
      Bucket: bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: origins,
            AllowedMethods: ['GET', 'HEAD', 'PUT'],
            AllowedHeaders: ['*'],
            ExposeHeaders: ['ETag', 'Content-Length', 'Content-Type'],
            MaxAgeSeconds: 3600,
          },
        ],
      },
    }),
  );
  const cors = await s3.send(new GetBucketCorsCommand({ Bucket: bucket }));
  await s3.send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket: bucket,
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
  process.stdout.write(
    `s3-setup: ${bucket} – CORS ${cors.CORSRules?.length ?? 0} luật (${origins.join(', ')}), lifecycle huỷ multipart dở dang 1 ngày\n`,
  );
}
s3.destroy();
