import { buildAppleAppSiteAssociation, wellKnownJson } from '@/lib/app-links';

/** v1.2 – R4: Universal Links iOS – env IOS_TEAM_ID/IOS_BUNDLE_ID đọc lúc chạy; chưa cấu hình → 404 (lib/app-links.ts) */
export const dynamic = 'force-dynamic';

export function GET(): Response {
  return wellKnownJson(buildAppleAppSiteAssociation({ IOS_TEAM_ID: process.env.IOS_TEAM_ID, IOS_BUNDLE_ID: process.env.IOS_BUNDLE_ID }));
}
