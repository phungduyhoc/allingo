import type { MetadataRoute } from 'next';
import { buildManifest } from '@/lib/pwa/manifest';

/**
 * Web App Manifest (PWA – Sprint 6; v1.2 – R4 sẵn sàng cài đặt/Microsoft Store): nội dung ở lib/pwa/manifest.ts (có test).
 * Đọc env lúc chạy (`related_applications` khi app gốc đã lên cửa hàng) → không đóng băng lúc build image.
 */
export const dynamic = 'force-dynamic';

export default function manifest(): MetadataRoute.Manifest {
  return buildManifest({ PLAY_STORE_APP_ID: process.env.PLAY_STORE_APP_ID, APP_STORE_URL: process.env.APP_STORE_URL });
}
