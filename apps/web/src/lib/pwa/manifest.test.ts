import { describe, expect, it } from 'vitest';
import { launchTarget } from './launch-target';
import { buildManifest } from './manifest';

describe('v1.2 – R4: manifest sẵn sàng cài đặt (PWA / PWABuilder)', () => {
  it('start_url/shortcut không ghi cứng ngôn ngữ/chương trình; orientation any; display_override không có WCO', () => {
    const m = buildManifest();
    expect(m.id).toBe('/');
    expect(m.start_url).toBe('/start?source=pwa');
    expect(m.start_url).not.toMatch(/\/(vi|en)\/|toeic/);
    expect(m.orientation).toBe('any');
    expect(m.display).toBe('standalone');
    expect(m.display_override).toEqual(['standalone', 'minimal-ui']);
    expect(m.launch_handler).toEqual({ client_mode: ['navigate-existing', 'auto'] });
    for (const s of m.shortcuts ?? []) expect(s.url).toMatch(/^\/start\?to=/);
  });

  it('icon any + maskable 192/512 và ảnh chụp wide 1280×720 + narrow 720×1280', () => {
    const m = buildManifest();
    const icons = m.icons ?? [];
    for (const size of ['192x192', '512x512']) {
      expect(icons.some((i) => i.sizes === size && i.purpose === 'any')).toBe(true);
      expect(icons.some((i) => i.sizes === size && i.purpose === 'maskable')).toBe(true);
    }
    const shots = m.screenshots ?? [];
    expect(shots.filter((s) => s.form_factor === 'wide').every((s) => s.sizes === '1280x720')).toBe(true);
    expect(shots.filter((s) => s.form_factor === 'narrow').every((s) => s.sizes === '720x1280')).toBe(true);
    expect(shots.some((s) => s.form_factor === 'wide')).toBe(true);
    expect(shots.some((s) => s.form_factor === 'narrow')).toBe(true);
  });

  it('related_applications chỉ khi có env hợp lệ; prefer_related_applications luôn false', () => {
    expect(buildManifest().related_applications).toEqual([]);
    const m = buildManifest({ PLAY_STORE_APP_ID: 'vn.allingo.app', APP_STORE_URL: 'https://apps.apple.com/app/id1234567890' });
    expect(m.related_applications).toEqual([
      { platform: 'play', url: 'https://play.google.com/store/apps/details?id=vn.allingo.app', id: 'vn.allingo.app' },
      { platform: 'itunes', url: 'https://apps.apple.com/app/id1234567890' },
    ]);
    expect(m.prefer_related_applications).toBe(false);
    expect(buildManifest({ PLAY_STORE_APP_ID: 'not a package', APP_STORE_URL: 'http://evil.example' }).related_applications).toEqual([]);
  });

  it('launchTarget: phiên → trang học của chương trình đang học; chưa đăng nhập → trang chủ; `to` ngoài danh sách → dashboard', () => {
    expect(launchTarget({ active_program: 'ielts' }, null)).toBe('/ielts/dashboard');
    expect(launchTarget({ active_program: null }, 'test-sets')).toBe('/toeic/test-sets');
    expect(launchTarget({ active_program: 'hsk' }, 'notes')).toBe('/notes');
    expect(launchTarget({ active_program: 'jlpt' }, 'https://evil.example')).toBe('/jlpt/dashboard');
    expect(launchTarget({ active_program: 'xx' }, 'vocab')).toBe('/toeic/vocab');
    expect(launchTarget(null, 'dashboard')).toBe('/');
  });
});
