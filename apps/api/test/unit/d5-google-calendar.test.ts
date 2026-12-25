import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildDayEvent,
  eventDateOf,
  eventHash,
  eventIdFor,
  planSync,
} from '../../src/modules/growth/calendar/calendar-events.js';
import {
  CalendarMissingError,
  HttpGoogleCalendarClient,
  MemoryGoogleCalendarClient,
  OAuthExchangeError,
  TokenRevokedError,
  calendarModeOf,
} from '../../src/modules/growth/calendar/google-calendar.client.js';
import { SecretBox } from '../../src/shared/crypto/secret-box.js';

const CTX = { timeZone: 'Asia/Ho_Chi_Minh', startTime: '19:00', locale: 'vi', webUrl: 'https://allingo.test' };

describe('Đợt 5 – dựng sự kiện lịch theo ngày', () => {
  it('id sự kiện xác định, base32hex hợp lệ (0-9a-v, 5–1024 ký tự), đọc lại được ngày', () => {
    for (const p of ['toeic', 'ielts', 'jlpt', 'hsk']) {
      const id = eventIdFor(p, '2026-11-18');
      expect(id).toMatch(/^[0-9a-v]{5,1024}$/);
      expect(eventDateOf(id)).toBe('2026-11-18');
    }
    expect(eventIdFor('ielts', '2026-11-18')).toBe('allingoielts20261118');
  });

  it('một ngày → một sự kiện: giờ nhắc học, dài = tổng phút việc còn lại, mô tả liệt kê nhiệm vụ + liên kết', () => {
    const ev = buildDayEvent(
      {
        program: 'ielts',
        date: '2026-11-18',
        tasks: [
          { title: 'Reading – Matching headings', est_minutes: 20, status: 'pending' },
          { title: 'Ôn từ vựng', est_minutes: 10, status: 'done' },
          { title: 'Bỏ qua', est_minutes: 30, status: 'skipped' },
        ],
      },
      CTX,
    )!;
    expect(ev.summary).toBe('Allingo · IELTS – 1 nhiệm vụ (20 phút)');
    expect(ev.start).toEqual({ dateTime: '2026-11-18T19:00:00', timeZone: 'Asia/Ho_Chi_Minh' });
    expect(ev.end).toEqual({ dateTime: '2026-11-18T19:20:00', timeZone: 'Asia/Ho_Chi_Minh' });
    expect(ev.description).toContain('• Reading – Matching headings (20 phút)');
    expect(ev.description).toContain('✓ Ôn từ vựng (10 phút)');
    expect(ev.description).not.toContain('Bỏ qua');
    expect(ev.description).toContain('https://allingo.test/ielts/today');
  });

  it('tất cả đã xong → tiêu đề ✓; chỉ còn bỏ qua/hết hạn → không có sự kiện; tiếng Anh cho locale khác vi', () => {
    expect(
      buildDayEvent(
        { program: 'toeic', date: '2026-11-18', tasks: [{ title: 'A', est_minutes: 15, status: 'done' }] },
        CTX,
      )!.summary,
    ).toBe('✓ Allingo · TOEIC – đã xong 1 nhiệm vụ');
    expect(
      buildDayEvent(
        { program: 'toeic', date: '2026-11-18', tasks: [{ title: 'A', est_minutes: 15, status: 'expired' }] },
        CTX,
      ),
    ).toBeNull();
    expect(
      buildDayEvent(
        {
          program: 'toeic',
          date: '2026-11-18',
          tasks: [
            { title: 'A', est_minutes: 30, status: 'pending' },
            { title: 'B', est_minutes: 15, status: 'pending' },
          ],
        },
        { ...CTX, locale: 'ja' },
      )!.summary,
    ).toBe('Allingo · TOEIC – 2 tasks (45 min)');
  });

  it('thời lượng kẹp 15–240 phút, giờ mặc định 19:00, qua nửa đêm sang ngày sau', () => {
    const short = buildDayEvent(
      { program: 'hsk', date: '2026-11-18', tasks: [{ title: 'A', est_minutes: 5, status: 'pending' }] },
      { ...CTX, startTime: null },
    )!;
    expect(short.start.dateTime).toBe('2026-11-18T19:00:00');
    expect(short.end.dateTime).toBe('2026-11-18T19:15:00');
    const late = buildDayEvent(
      { program: 'hsk', date: '2026-11-30', tasks: [{ title: 'A', est_minutes: 500, status: 'pending' }] },
      { ...CTX, startTime: '23:00' },
    )!;
    expect(late.end.dateTime).toBe('2026-12-01T03:00:00');
  });

  it('chênh lệch: mới/đổi → upsert, không đổi → bỏ qua, ngày tới không còn → xoá, ngày đã qua → giữ ở Google, bỏ khỏi sổ', () => {
    const a = buildDayEvent(
      { program: 'ielts', date: '2026-11-18', tasks: [{ title: 'A', est_minutes: 20, status: 'pending' }] },
      CTX,
    )!;
    const b = buildDayEvent(
      { program: 'ielts', date: '2026-11-19', tasks: [{ title: 'B', est_minutes: 20, status: 'pending' }] },
      CTX,
    )!;
    const b2 = { ...b, summary: `${b.summary} *` };
    const prev = {
      [a.id]: eventHash(a),
      [b.id]: eventHash(b),
      [eventIdFor('ielts', '2026-11-20')]: 'x',
      [eventIdFor('ielts', '2026-11-17')]: 'y',
    };
    const plan = planSync(prev, [a, b2], '2026-11-18');
    expect(plan.upserts.map((e) => e.id)).toEqual([b.id]);
    expect(plan.unchanged).toEqual({ [a.id]: eventHash(a) });
    expect(plan.deletes).toEqual([eventIdFor('ielts', '2026-11-20')]);
  });
});

describe('Đợt 5 – SecretBox (AES-256-GCM)', () => {
  it('mã hoá/giải mã, IV ngẫu nhiên, sai khoá hoặc sửa bản mã → lỗi', () => {
    const box = new SecretBox('k1');
    const a = box.encrypt('refresh-token-123');
    expect(a).toMatch(/^v1\./);
    expect(a).not.toContain('refresh-token');
    expect(box.encrypt('refresh-token-123')).not.toBe(a);
    expect(box.decryptText(a)).toBe('refresh-token-123');
    expect(() => new SecretBox('k2').decrypt(a)).toThrow();
    const parts = a.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => box.decrypt(parts.join('.'))).toThrow();
  });
});

describe('Đợt 5 – chế độ tích hợp Google Calendar', () => {
  const base = { GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined } as const;
  it('auto: đủ client id + secret → google; thiếu → mock (dev/test) hoặc tắt (production)', () => {
    expect(calendarModeOf({ ...base, GOOGLE_CALENDAR_MODE: 'auto', APP_ENV: 'development' })).toBe('mock');
    expect(calendarModeOf({ ...base, GOOGLE_CALENDAR_MODE: 'auto', APP_ENV: 'production' })).toBe('off');
    expect(
      calendarModeOf({
        GOOGLE_CLIENT_ID: 'id',
        GOOGLE_CLIENT_SECRET: 's',
        GOOGLE_CALENDAR_MODE: 'auto',
        APP_ENV: 'production',
      }),
    ).toBe('google');
    expect(calendarModeOf({ ...base, GOOGLE_CALENDAR_MODE: 'mock', APP_ENV: 'production' })).toBe('off');
    expect(calendarModeOf({ ...base, GOOGLE_CALENDAR_MODE: 'google', APP_ENV: 'development' })).toBe('off');
    expect(
      calendarModeOf({
        GOOGLE_CLIENT_ID: 'id',
        GOOGLE_CLIENT_SECRET: 's',
        GOOGLE_CALENDAR_MODE: 'off',
        APP_ENV: 'development',
      }),
    ).toBe('off');
  });

  it('giả lập: code mock_* đổi được token, thiếu scope/refresh token theo code, thu hồi → refresh lỗi', async () => {
    const g = new MemoryGoogleCalendarClient('scope.x');
    const t = await g.exchangeCode('mock_1');
    expect(t.scope).toContain('scope.x');
    expect(t.refreshToken).toBeTruthy();
    expect((await g.exchangeCode('mock_no_scope')).scope).not.toContain('scope.x');
    expect((await g.exchangeCode('mock_no_refresh')).refreshToken).toBeNull();
    await expect(g.exchangeCode('bad')).rejects.toBeInstanceOf(OAuthExchangeError);
    const cal = await g.createCalendar(t.accessToken, { summary: 'Allingo', description: '', timeZone: 'UTC' });
    g.calendars.delete(cal);
    await expect(
      g.upsertEvent(
        t.accessToken,
        cal,
        buildDayEvent(
          { program: 'ielts', date: '2026-11-18', tasks: [{ title: 'A', est_minutes: 20, status: 'pending' }] },
          CTX,
        )!,
      ),
    ).rejects.toBeInstanceOf(CalendarMissingError);
    g.revokeAllTokens();
    await expect(g.refresh(t.refreshToken!)).rejects.toBeInstanceOf(TokenRevokedError);
  });
});

/** Server Google giả cục bộ – kiểm client HTTP thật (form token, PUT → 404 → POST, 401 → thu hồi, xoá 404 bỏ qua) */
describe('Đợt 5 – HttpGoogleCalendarClient', () => {
  let server: Server;
  let base = '';
  const seen: Array<{ method: string; url: string; body: string; auth?: string }> = [];
  const events = new Map<string, unknown>();

  const read = (req: IncomingMessage) =>
    new Promise<string>((res) => {
      let b = '';
      req.on('data', (c: Buffer) => (b += c.toString()));
      req.on('end', () => res(b));
    });

  beforeAll(async () => {
    const handle = async (req: IncomingMessage, res: ServerResponse) => {
      const body = await read(req);
      seen.push({ method: req.method!, url: req.url!, body, auth: req.headers.authorization });
      const send = (status: number, json?: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(json === undefined ? '' : JSON.stringify(json));
      };
      if (req.url === '/token') {
        const f = new URLSearchParams(body);
        if (f.get('code') === 'bad' || f.get('refresh_token') === 'dead') return send(400, { error: 'invalid_grant' });
        return send(200, {
          access_token: 'AT',
          expires_in: 3599,
          refresh_token: f.get('grant_type') === 'authorization_code' ? 'RT' : undefined,
          scope: 'openid https://www.googleapis.com/auth/calendar.app.created',
          token_type: 'Bearer',
        });
      }
      if (req.url === '/revoke') return send(200, {});
      if (req.headers.authorization !== 'Bearer AT') return send(401, { error: { status: 'UNAUTHENTICATED' } });
      if (req.method === 'POST' && req.url === '/cal/calendars')
        return send(200, { id: 'c1@group.calendar.google.com' });
      const m = /^\/cal\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(req.url!);
      if (m) {
        const cal = decodeURIComponent(m[1]!);
        if (cal !== 'c1@group.calendar.google.com') return send(404, { error: { errors: [{ reason: 'notFound' }] } });
        if (req.method === 'PUT')
          return events.has(m[2]!)
            ? (events.set(m[2]!, JSON.parse(body)), send(200, { id: m[2] }))
            : send(404, { error: { errors: [{ reason: 'notFound' }] } });
        if (req.method === 'POST') {
          const ev = JSON.parse(body) as { id: string };
          events.set(ev.id, ev);
          return send(200, ev);
        }
        if (req.method === 'DELETE')
          return events.delete(m[2]!) ? send(204) : send(410, { error: { errors: [{ reason: 'deleted' }] } });
      }
      if (req.method === 'DELETE' && req.url?.startsWith('/cal/calendars/')) return send(204);
      return send(500, { error: { status: 'INTERNAL' } });
    };
    server = createServer((req, res) => {
      void handle(req, res);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const client = () =>
    new HttpGoogleCalendarClient({
      GOOGLE_CLIENT_ID: 'cid',
      GOOGLE_CLIENT_SECRET: 'csecret',
      GOOGLE_OAUTH_TOKEN_URL: `${base}/token`,
      GOOGLE_OAUTH_REVOKE_URL: `${base}/revoke`,
      GOOGLE_CALENDAR_API_URL: `${base}/cal`,
    });

  it('đổi code (form urlencoded có client secret + redirect_uri), refresh, invalid_grant → lỗi đúng loại', async () => {
    const g = client();
    const t = await g.exchangeCode('good', 'https://allingo.test/api/integrations/google-calendar/callback');
    expect(t).toMatchObject({ accessToken: 'AT', refreshToken: 'RT', expiresIn: 3599 });
    const form = new URLSearchParams(seen.find((s) => s.url === '/token')!.body);
    expect(form.get('client_secret')).toBe('csecret');
    expect(form.get('redirect_uri')).toBe('https://allingo.test/api/integrations/google-calendar/callback');
    expect(form.get('grant_type')).toBe('authorization_code');
    await expect(g.exchangeCode('bad', 'x')).rejects.toBeInstanceOf(OAuthExchangeError);
    expect((await g.refresh('RT')).accessToken).toBe('AT');
    await expect(g.refresh('dead')).rejects.toBeInstanceOf(TokenRevokedError);
  });

  it('upsert: PUT 404 → POST tạo với id; lần sau PUT cập nhật; lịch mất → CalendarMissingError; 401 → TokenRevokedError; xoá 410 bỏ qua', async () => {
    const g = client();
    const cal = await g.createCalendar('AT', { summary: 'Allingo', description: 'd', timeZone: 'Asia/Ho_Chi_Minh' });
    expect(cal).toBe('c1@group.calendar.google.com');
    const ev = buildDayEvent(
      { program: 'ielts', date: '2026-11-18', tasks: [{ title: 'A', est_minutes: 20, status: 'pending' }] },
      CTX,
    )!;
    await g.upsertEvent('AT', cal, ev);
    expect(events.get(ev.id)).toMatchObject({
      id: ev.id,
      status: 'confirmed',
      summary: ev.summary,
      reminders: { useDefault: false },
    });
    const before = seen.length;
    await g.upsertEvent('AT', cal, { ...ev, summary: 'changed' });
    expect(seen.slice(before).map((s) => s.method)).toEqual(['PUT']);
    expect(events.get(ev.id)).toMatchObject({ summary: 'changed' });
    await expect(g.upsertEvent('AT', 'gone@group.calendar.google.com', ev)).rejects.toBeInstanceOf(
      CalendarMissingError,
    );
    await expect(g.upsertEvent('EXPIRED', cal, ev)).rejects.toBeInstanceOf(TokenRevokedError);
    await g.deleteEvent('AT', cal, ev.id);
    await g.deleteEvent('AT', cal, ev.id);
    expect(events.has(ev.id)).toBe(false);
    await g.deleteCalendar('AT', cal);
    await g.revoke('RT');
    expect(seen.every((s) => !s.url.includes('RT'))).toBe(true);
  });
});
