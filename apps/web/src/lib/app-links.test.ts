import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as getAasa } from '@/app/.well-known/apple-app-site-association/route';
import { GET as getAssetLinks } from '@/app/.well-known/assetlinks.json/route';
import { ANDROID_PATH_PATTERNS, APP_LINK_PATTERNS, buildAppleAppSiteAssociation, buildAssetLinks, iosAppId, normalizeFingerprints } from './app-links';

const FP = 'AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89';

describe('v1.2 – R4: Universal Links / App Links (.well-known)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('iosAppId: TEAM_ID 10 ký tự + bundle (mặc định vn.allingo.app); thiếu/sai → null', () => {
    expect(iosAppId({ IOS_TEAM_ID: 'abcde12345' })).toBe('ABCDE12345.vn.allingo.app');
    expect(iosAppId({ IOS_TEAM_ID: 'ABCDE12345', IOS_BUNDLE_ID: 'vn.example.app' })).toBe('ABCDE12345.vn.example.app');
    expect(iosAppId({})).toBeNull();
    expect(iosAppId({ IOS_TEAM_ID: 'SHORT' })).toBeNull();
    expect(iosAppId({ IOS_TEAM_ID: 'ABCDE12345', IOS_BUNDLE_ID: 'bad bundle' })).toBeNull();
  });

  it('normalizeFingerprints: chấp nhận có/không dấu hai chấm, chữ thường, bỏ trùng và giá trị sai', () => {
    const plain = FP.replace(/:/g, '').toLowerCase();
    expect(normalizeFingerprints(`${FP}, ${plain} ,nope`)).toEqual([FP]);
    expect(normalizeFingerprints('')).toEqual([]);
    expect(normalizeFingerprints(undefined)).toEqual([]);
  });

  it('AASA: applinks chỉ gồm các đường dẫn app có màn tương ứng + webcredentials', () => {
    const aasa = buildAppleAppSiteAssociation({ IOS_TEAM_ID: 'ABCDE12345' }) as {
      applinks: { details: Array<{ appIDs: string[]; components: Array<{ '/': string }> }> };
      webcredentials: { apps: string[] };
    };
    expect(aasa.applinks.details[0]!.appIDs).toEqual(['ABCDE12345.vn.allingo.app']);
    const paths = aasa.applinks.details[0]!.components.map((c) => c['/']);
    expect(paths).toContain('/??/*/dashboard');
    expect(paths).toContain('/??/attempts/*/result');
    // Thận trọng: không nhận trang đăng nhập/pháp lý/cài đặt/thanh toán (app mở trình duyệt cho các trang này)
    for (const p of paths) expect(p).not.toMatch(/login|register|legal|settings|checkout|pricing|reset|verify/);
    expect(aasa.webcredentials.apps).toEqual(['ABCDE12345.vn.allingo.app']);
    expect(buildAppleAppSiteAssociation({})).toBeNull();
  });

  it('assetlinks: package mặc định, handle_all_urls + get_login_creds; thiếu vân tay → null', () => {
    expect(buildAssetLinks({ ANDROID_SHA256_CERT_FINGERPRINTS: FP })).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
        target: { namespace: 'android_app', package_name: 'vn.allingo.app', sha256_cert_fingerprints: [FP] },
      },
    ]);
    expect(buildAssetLinks({ ANDROID_PACKAGE: 'vn.allingo.app' })).toBeNull();
  });

  it('mẫu Android pathPattern tương ứng mẫu AASA (? → ., * → .*)', () => {
    expect(ANDROID_PATH_PATTERNS).toHaveLength(APP_LINK_PATTERNS.length);
    expect(ANDROID_PATH_PATTERNS[0]).toBe('/../.*/dashboard');
    expect(ANDROID_PATH_PATTERNS).toContain('/../attempts/.*/result');
  });

  it('route handler: chưa cấu hình → 404 text; có env → 200 application/json, không chuyển hướng', async () => {
    vi.stubEnv('IOS_TEAM_ID', '');
    vi.stubEnv('ANDROID_SHA256_CERT_FINGERPRINTS', '');
    expect(getAasa().status).toBe(404);
    expect(getAssetLinks().status).toBe(404);

    vi.stubEnv('IOS_TEAM_ID', 'ABCDE12345');
    vi.stubEnv('IOS_BUNDLE_ID', 'vn.allingo.app');
    vi.stubEnv('ANDROID_SHA256_CERT_FINGERPRINTS', FP);
    const a = getAasa();
    expect(a.status).toBe(200);
    expect(a.headers.get('content-type')).toBe('application/json');
    expect(((await a.json()) as { applinks: unknown }).applinks).toBeTruthy();
    const b = getAssetLinks();
    expect(b.status).toBe(200);
    expect(b.headers.get('content-type')).toBe('application/json');
    expect(((await b.json()) as Array<{ target: { package_name: string } }>)[0]!.target.package_name).toBe('vn.allingo.app');
  });
});
