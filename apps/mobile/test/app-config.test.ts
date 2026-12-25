import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ExpoConfig } from 'expo/config';
import appJson from '../app.json';
import { ANDROID_LINK_PATH_PATTERNS, buildExpoConfig, IOS_PRIVACY_MANIFESTS } from '../app.config';
import { appPathForLink } from '../src/deep-link';
import { ANDROID_PATH_PATTERNS, APP_LINK_PATTERNS } from '../src/link-patterns';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0', extra: {} } } }));
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-notifications', () => ({ setNotificationHandler: jest.fn() }));

const BASE = appJson.expo as unknown as ExpoConfig;
const ROOT = resolve(__dirname, '..');

describe('v1.2 – R4: cấu hình Expo (app.config.ts) – sẵn sàng cửa hàng, không ghi cứng miền', () => {
  it('không có env → URL dev, không associated domains/intent filter, không projectId', () => {
    const c = buildExpoConfig(BASE, {}, () => false);
    expect(c.extra).toMatchObject({ apiUrl: 'http://10.0.2.2:4000/v1', webUrl: 'http://10.0.2.2:3000', appVariant: 'production' });
    expect((c.extra as { eas?: { projectId?: string } }).eas?.projectId).toBeUndefined();
    expect(c.ios?.associatedDomains).toBeUndefined();
    expect(c.android?.intentFilters).toBeUndefined();
    expect(c.owner).toBeUndefined();
  });

  it('DOMAIN → api./app. của miền; associated domains + intent filter autoVerify; EAS projectId/owner từ env', () => {
    const c = buildExpoConfig(BASE, { DOMAIN: 'example.vn', EAS_PROJECT_ID: 'proj-1', EXPO_OWNER: 'owner1' }, () => false);
    expect(c.extra).toMatchObject({ apiUrl: 'https://api.example.vn/v1', webUrl: 'https://app.example.vn', eas: { projectId: 'proj-1' } });
    expect(c.owner).toBe('owner1');
    expect(c.ios?.associatedDomains).toEqual(['applinks:app.example.vn', 'webcredentials:app.example.vn']);
    const filter = c.android!.intentFilters![0]!;
    expect(filter).toMatchObject({ action: 'VIEW', autoVerify: true, category: ['BROWSABLE', 'DEFAULT'] });
    expect(filter.data).toEqual(ANDROID_LINK_PATH_PATTERNS.map((pathPattern) => ({ scheme: 'https', host: 'app.example.vn', pathPattern })));
  });

  it('EXPO_PUBLIC_* ghi đè URL; APP_LINK_HOST ghi đè host liên kết; GOOGLE_SERVICES_JSON chỉ khi tệp tồn tại', () => {
    const env = { DOMAIN: 'example.vn', EXPO_PUBLIC_API_URL: 'https://staging-api.example.vn/v1/', APP_LINK_HOST: 'web.example.vn', GOOGLE_SERVICES_JSON: '/tmp/gs.json' };
    const c = buildExpoConfig(BASE, env, (p) => p === '/tmp/gs.json');
    expect((c.extra as { apiUrl: string }).apiUrl).toBe('https://staging-api.example.vn/v1');
    expect(c.ios?.associatedDomains).toEqual(['applinks:web.example.vn', 'webcredentials:web.example.vn']);
    expect(c.android?.googleServicesFile).toBe('/tmp/gs.json');
    expect(buildExpoConfig(BASE, env, () => false).android?.googleServicesFile).toBeUndefined();
  });

  it('iOS chỉ iPhone, không mã hoá ngoài HTTPS, privacy manifest không tracking; biến thể development có hậu tố .dev', () => {
    const c = buildExpoConfig(BASE, {}, () => false);
    expect(c.ios).toMatchObject({ bundleIdentifier: 'vn.allingo.app', supportsTablet: false, config: { usesNonExemptEncryption: false } });
    expect(c.ios?.privacyManifests).toEqual(IOS_PRIVACY_MANIFESTS);
    expect(IOS_PRIVACY_MANIFESTS.NSPrivacyTracking).toBe(false);
    expect(IOS_PRIVACY_MANIFESTS.NSPrivacyAccessedAPITypes.map((a) => a.NSPrivacyAccessedAPIType)).toContain('NSPrivacyAccessedAPICategoryUserDefaults');
    const dev = buildExpoConfig(BASE, { APP_VARIANT: 'development' }, () => false);
    expect(dev.name).toBe('Allingo Dev');
    expect(dev.ios?.bundleIdentifier).toBe('vn.allingo.app.dev');
    expect(dev.android?.package).toBe('vn.allingo.app.dev');
  });

  it('app.json: icon/adaptive icon/splash/thông báo trỏ tới tệp có thật trong assets/', () => {
    const files = [
      BASE.icon,
      BASE.android?.adaptiveIcon?.foregroundImage,
      BASE.android?.adaptiveIcon?.backgroundImage,
      BASE.android?.adaptiveIcon?.monochromeImage,
    ];
    const plugins = (BASE.plugins ?? []) as Array<string | [string, Record<string, unknown>]>;
    const opt = (name: string) => (plugins.find((p) => Array.isArray(p) && p[0] === name) as [string, Record<string, unknown>] | undefined)?.[1];
    files.push(opt('expo-splash-screen')?.image as string, opt('expo-notifications')?.icon as string);
    for (const f of files) {
      expect(f).toMatch(/^\.\/assets\/.+\.png$/);
      expect(existsSync(resolve(ROOT, f!))).toBe(true);
    }
  });

  it('mẫu liên kết của app.config.ts = src/link-patterns.ts; mọi mẫu có màn tương ứng (không rơi về mặc định)', () => {
    expect(ANDROID_LINK_PATH_PATTERNS).toEqual(ANDROID_PATH_PATTERNS);
    const sample = (p: string) => `https://app.example.vn${p.replace('??', 'vi').replace('/*/', '/toeic/').replace('/attempts/toeic/', '/attempts/00000000-0000-4000-8000-000000000001/')}`;
    const routes = APP_LINK_PATTERNS.map((p) => appPathForLink(sample(p)));
    expect(routes).toEqual(['/', '/', '/', '/practice', '/practice', '/review', '/speaking', '/result/00000000-0000-4000-8000-000000000001', '/result/00000000-0000-4000-8000-000000000001']);
  });
});
