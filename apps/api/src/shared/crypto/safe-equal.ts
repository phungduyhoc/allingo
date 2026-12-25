import { timingSafeEqual } from 'node:crypto';

/** So sánh hai chuỗi với thời gian không phụ thuộc vị trí ký tự khác nhau (hash, chữ ký, token) */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}
