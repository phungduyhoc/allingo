import { buildAssetLinks, wellKnownJson } from '@/lib/app-links';

/** v1.2 – R4: Android App Links – env ANDROID_PACKAGE/ANDROID_SHA256_CERT_FINGERPRINTS đọc lúc chạy; chưa cấu hình → 404 */
export const dynamic = 'force-dynamic';

export function GET(): Response {
  return wellKnownJson(
    buildAssetLinks({ ANDROID_PACKAGE: process.env.ANDROID_PACKAGE, ANDROID_SHA256_CERT_FINGERPRINTS: process.env.ANDROID_SHA256_CERT_FINGERPRINTS }),
  );
}
