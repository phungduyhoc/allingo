import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { parseSubtitles, youtubeIdOf } from '@allingo/schemas';
import { UserVideosService, isoDurationSec } from '../../src/modules/catalog/index.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const uniq = () => Math.random().toString(36).slice(2, 8);
const ytId = () => `d1${Math.random().toString(36).slice(2, 11).padEnd(9, 'x')}`.slice(0, 11);

const VTT = `WEBVTT

NOTE tự viết cho test

00:00:01.000 --> 00:00:03.500
<v Anna>Good morning, everyone.

00:00:04.000 --> 00:00:07.200
Today we will talk about
<i>saving energy</i> at the office.

00:00:08.000 --> 00:00:10.000
Let's get started.
`;
const SRT = `1
00:00:00,500 --> 00:00:02,000
Hello there!

2
00:00:02,500 --> 00:00:05,000
How are you today?
`;

/**
 * Đợt 1 – shadowing theo YouTube (chỉ nhúng, ADR-0016): dán link + phụ đề VTT/SRT → bộ câu nháp chỉ chủ video thấy/luyện,
 * kiểm link/độ dài/mốc, trùng youtube_id, dịch phụ đề (job segment_translate, bản dịch dùng chung, quota video_translate), xoá theo yêu cầu.
 */
describe('Đợt 1 – video YouTube + phụ đề dán (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;

  async function learner() {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `d1y-${uniq()}@example.com`, password: 'Hoc-vien#D1-qT7n', display_name: 'Learner D1', accept_terms: true })).status).toBe(201);
    return { c, userId: (await c.call('GET', '/me')).body.id as string };
  }

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    process.env.YOUTUBE_API_KEY = '';
    app = await bootTestApp();
    dbs = app.get(DbService);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('thuần: link YouTube, phụ đề VTT/SRT, độ dài ISO', () => {
    expect(youtubeIdOf('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30')).toBe('dQw4w9WgXcQ');
    expect(youtubeIdOf('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(youtubeIdOf('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(youtubeIdOf('https://vimeo.com/123')).toBeNull();
    expect(youtubeIdOf('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(parseSubtitles(VTT)).toEqual([
      { start_ms: 1000, end_ms: 3500, text: 'Good morning, everyone.' },
      { start_ms: 4000, end_ms: 7200, text: 'Today we will talk about saving energy at the office.' },
      { start_ms: 8000, end_ms: 10000, text: "Let's get started." },
    ]);
    expect(parseSubtitles(SRT).map((c) => c.text)).toEqual(['Hello there!', 'How are you today?']);
    expect(parseSubtitles('just text without timing')).toEqual([]);
    expect(isoDurationSec('PT4M13S')).toBe(253);
    expect(isoDurationSec('PT1H')).toBe(3600);
  });

  it('dán link + phụ đề → bộ câu nháp (chỉ chủ thấy/luyện), lỗi link/phụ đề/độ dài, trùng youtube_id', async () => {
    const { c } = await learner();
    const other = await learner();
    const id = ytId();
    const url = `https://www.youtube.com/watch?v=${id}`;
    const r = await c.call('POST', '/videos', { program: 'toeic', youtube_url: url, subtitles: VTT, title: 'Office talk' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ youtube_id: id, source: 'youtube', title: 'Office talk', category: 'user_link', status: 'draft', mine: true, duration_sec: 10, has_translation: false });
    expect(r.body.sentences.map((s: { text: string; start_ms: number }) => [s.start_ms, s.text])).toEqual([
      [1000, 'Good morning, everyone.'],
      [4000, 'Today we will talk about saving energy at the office.'],
      [8000, "Let's get started."],
    ]);
    const videoId = r.body.id as string;

    // Chủ video thấy trong thư viện; người khác không thấy, không mở được
    const mine = await c.call('GET', '/videos?program=toeic&limit=50');
    expect(mine.body.data[0]).toMatchObject({ id: videoId, mine: true, status: 'draft' });
    expect((await other.c.call('GET', '/videos?program=toeic&limit=50')).body.data.some((v: { id: string }) => v.id === videoId)).toBe(false);
    expect((await other.c.call('GET', `/videos/${videoId}`)).status).toBe(404);

    // Cùng link: bản nháp của mình → thay phụ đề; người khác → 409 video_in_review
    const again = await c.call('POST', '/videos', { program: 'toeic', youtube_url: `https://youtu.be/${id}`, subtitles: SRT });
    expect(again.status).toBe(201);
    expect(again.body.id).toBe(videoId);
    expect(again.body.sentences).toHaveLength(2);
    const clash = await other.c.call('POST', '/videos', { program: 'toeic', youtube_url: url, subtitles: VTT });
    expect(clash.status).toBe(409);
    expect(clash.body.error.details.reason).toBe('video_in_review');

    // Lỗi đầu vào
    expect((await c.call('POST', '/videos', { program: 'toeic', youtube_url: 'https://vimeo.com/1234', subtitles: VTT })).body.error.details.reason).toBe('invalid_youtube_url');
    expect((await c.call('POST', '/videos', { program: 'toeic', youtube_url: `https://youtu.be/${ytId()}`, subtitles: 'no timing here at all' })).body.error.details.reason).toBe('subtitles_invalid');
    const long = await c.call('POST', '/videos', { program: 'toeic', youtube_url: `https://youtu.be/${ytId()}`, subtitles: 'WEBVTT\n\n00:10:30.000 --> 00:10:35.000\nToo late\n' });
    expect(long.status).toBe(422);
    expect(long.body.error.details.reason).toBe('video_too_long');
  });

  it('dịch phụ đề: job segment_translate ghi bản dịch dùng chung; đã dịch → done (không tiêu lượt); xoá theo yêu cầu', async () => {
    const { c, userId } = await learner();
    const r = await c.call('POST', '/videos', { program: 'toeic', youtube_url: `https://youtu.be/${ytId()}`, subtitles: VTT });
    const videoId = r.body.id as string;
    const t = await c.call('POST', `/videos/${videoId}/translate`);
    expect(t.status).toBe(202);
    expect(t.body).toMatchObject({ video_id: videoId, locale: 'vi', status: 'queued' });
    let detail = r;
    for (let i = 0; i < 50; i++) {
      detail = await c.call('GET', `/videos/${videoId}`);
      if (detail.body.has_translation) break;
      await new Promise((res) => setTimeout(res, 100));
    }
    expect(detail.body.has_translation).toBe(true);
    expect(detail.body.sentences.every((s: { translation: string | null }) => !!s.translation)).toBe(true);
    const rows = await dbs.db.select().from(schema.catalogVideoSentences).where(eq(schema.catalogVideoSentences.videoId, videoId));
    expect(rows.every((s) => !!(s.translations as Record<string, string>).vi)).toBe(true);
    expect((await c.call('POST', `/videos/${videoId}/translate`)).body).toMatchObject({ status: 'done', job_id: null });

    expect(await app.get(UserVideosService).purgeUser(userId)).toBe(1);
    expect(await dbs.db.select().from(schema.catalogVideos).where(eq(schema.catalogVideos.id, videoId))).toHaveLength(0);
  });
});
