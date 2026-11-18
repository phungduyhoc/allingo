import { createHash } from 'node:crypto';
import { addDays, minuteOfDay } from '@allingo/planner';
import type { CalendarEventInput } from './google-calendar.client.js';

/** Giờ bắt đầu mặc định khi lộ trình chưa đặt giờ nhắc học */
export const DEFAULT_STUDY_TIME = '19:00';
export const MIN_EVENT_MINUTES = 15;
export const MAX_EVENT_MINUTES = 240;

export interface CalendarTaskInput {
  title: string;
  est_minutes: number;
  /** learn.plan_task_status: pending | done | skipped | expired */
  status: string;
}

export interface CalendarDayInput {
  program: string;
  date: string;
  tasks: CalendarTaskInput[];
}

export interface CalendarDayContext {
  timeZone: string;
  /** HH:MM – giờ nhắc học của lộ trình (null → 19:00) */
  startTime: string | null;
  locale: string;
  /** Gốc web công khai – liên kết "Hôm nay" */
  webUrl: string;
}

/** Chuỗi hiển thị trong sự kiện (vi/en; ngôn ngữ khác → en – CLAUDE.md §5.11, như mẫu thông báo) */
const TEXT = {
  vi: {
    summary: (p: string, n: number, m: number) => `Allingo · ${p} – ${n} nhiệm vụ (${m} phút)`,
    summaryDone: (p: string, n: number) => `✓ Allingo · ${p} – đã xong ${n} nhiệm vụ`,
    minutes: (m: number) => `${m} phút`,
    open: 'Mở Allingo',
    footer: 'Sự kiện do Allingo tạo từ lộ trình học của bạn và tự cập nhật khi lộ trình thay đổi.',
  },
  en: {
    summary: (p: string, n: number, m: number) => `Allingo · ${p} – ${n} ${n === 1 ? 'task' : 'tasks'} (${m} min)`,
    summaryDone: (p: string, n: number) => `✓ Allingo · ${p} – ${n} ${n === 1 ? 'task' : 'tasks'} done`,
    minutes: (m: number) => `${m} min`,
    open: 'Open Allingo',
    footer: 'Created by Allingo from your study plan; updated automatically when the plan changes.',
  },
} as const;

function textFor(locale: string) {
  return locale === 'vi' ? TEXT.vi : TEXT.en;
}

/** Id sự kiện xác định theo (chương trình, ngày): base32hex hợp lệ (chữ a–v + số), vd `allingoielts20261118` */
export function eventIdFor(program: string, date: string): string {
  return `allingo${program.toLowerCase().replace(/[^0-9a-v]/g, '')}${date.replace(/-/g, '')}`;
}

/** Ngày (YYYY-MM-DD) của một id sự kiện do eventIdFor tạo; không đọc được → null */
export function eventDateOf(eventId: string): string | null {
  const m = /(\d{4})(\d{2})(\d{2})$/.exec(eventId);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function hhmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

/**
 * Một ngày có nhiệm vụ của lộ trình → một sự kiện: bắt đầu theo giờ nhắc học (múi giờ người học), dài = tổng phút ước tính
 * (15–240). Nhiệm vụ bỏ qua/hết hạn không tính; không còn nhiệm vụ nào → null (xoá sự kiện). Tất cả đã xong → tiêu đề "✓".
 */
export function buildDayEvent(day: CalendarDayInput, ctx: CalendarDayContext): CalendarEventInput | null {
  const tasks = day.tasks.filter((t) => t.status === 'pending' || t.status === 'done');
  if (!tasks.length) return null;
  const tx = textFor(ctx.locale);
  const program = day.program.toUpperCase();
  const pending = tasks.filter((t) => t.status === 'pending');
  const total = tasks.reduce((a, t) => a + Math.max(0, t.est_minutes || 0), 0);
  const minutes = Math.min(
    MAX_EVENT_MINUTES,
    Math.max(
      MIN_EVENT_MINUTES,
      pending.length ? pending.reduce((a, t) => a + Math.max(0, t.est_minutes || 0), 0) : total,
    ),
  );
  const start = /^\d{2}:\d{2}$/.test(ctx.startTime ?? '') ? ctx.startTime! : DEFAULT_STUDY_TIME;
  const startMin = minuteOfDay(start);
  const endAbs = startMin + minutes;
  const endDate = endAbs >= 1440 ? addDays(day.date, 1) : day.date;
  // Không gắn locale – middleware next-intl chuyển tới ngôn ngữ của trình duyệt/cookie
  const url = `${ctx.webUrl.replace(/\/$/, '')}/${day.program.toLowerCase()}/today`;
  const lines = tasks.map(
    (t) => `${t.status === 'done' ? '✓' : '•'} ${t.title} (${tx.minutes(Math.max(0, t.est_minutes || 0))})`,
  );
  return {
    id: eventIdFor(day.program, day.date),
    summary: pending.length ? tx.summary(program, pending.length, minutes) : tx.summaryDone(program, tasks.length),
    description: [...lines, '', `${tx.open}: ${url}`, '', tx.footer].join('\n'),
    start: { dateTime: `${day.date}T${start}:00`, timeZone: ctx.timeZone },
    end: { dateTime: `${endDate}T${hhmm(endAbs % 1440)}:00`, timeZone: ctx.timeZone },
    source: { title: 'Allingo', url },
  };
}

/** Băm nội dung sự kiện – chỉ gọi Google khi nội dung đổi */
export function eventHash(ev: CalendarEventInput): string {
  return createHash('sha256')
    .update(JSON.stringify([ev.summary, ev.description, ev.start, ev.end]))
    .digest('base64url')
    .slice(0, 22);
}

export interface SyncPlan {
  upserts: CalendarEventInput[];
  deletes: string[];
  /** Trạng thái giữ nguyên (sự kiện không đổi + sự kiện quá khứ bỏ khỏi sổ theo dõi) */
  unchanged: Record<string, string>;
}

/**
 * Chênh lệch giữa sổ sự kiện đã đồng bộ (`prev`: id → hash) và tập mong muốn trong cửa sổ [today, today + n):
 * đổi nội dung/mới → upsert; có trong sổ, từ hôm nay trở đi mà không còn mong muốn → xoá; sự kiện ngày đã qua → giữ ở Google
 * (lịch sử học) và bỏ khỏi sổ.
 */
export function planSync(prev: Record<string, string>, desired: CalendarEventInput[], today: string): SyncPlan {
  const want = new Map(desired.map((e) => [e.id, e]));
  const upserts: CalendarEventInput[] = [];
  const unchanged: Record<string, string> = {};
  for (const ev of desired) {
    const h = eventHash(ev);
    if (prev[ev.id] === h) unchanged[ev.id] = h;
    else upserts.push(ev);
  }
  const deletes: string[] = [];
  for (const id of Object.keys(prev)) {
    if (want.has(id)) continue;
    const date = eventDateOf(id);
    if (date && date < today) continue;
    deletes.push(id);
  }
  return { upserts, deletes, unchanged };
}
