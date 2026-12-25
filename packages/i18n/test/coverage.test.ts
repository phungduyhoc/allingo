import { describe, expect, it } from 'vitest';
import { DRAFT_LOCALES, LOCALES, STAFF_ONLY_NAMESPACES, isDraftLocale, mergeMessages, messages, rawMessages, viOrEn } from '../src/index.js';

type Tree = Record<string, unknown>;

function leaves(d: unknown, p = '', out = new Map<string, unknown>()): Map<string, unknown> {
  if (Array.isArray(d)) out.set(p, d.length);
  else if (d && typeof d === 'object') for (const [k, v] of Object.entries(d)) leaves(v, p ? `${p}.${k}` : k, out);
  else out.set(p, d);
  return out;
}

/**
 * Phân tích ICU tối giản (đủ cho kiểm thử): trả tên biến + nhãn nhánh `biến.nhãn`. Phân biệt `{name}` là biến với nội dung nhánh
 * (`day {day}`, `=1 {week}`) bằng cách theo dõi lồng nhau; hỗ trợ thoát `'{'` / `''`.
 */
function icuShape(s: string): { args: Set<string>; branches: Set<string> } {
  const args = new Set<string>();
  const branches = new Set<string>();
  let i = 0;
  const ws = () => {
    while (i < s.length && /\s/.test(s[i]!)) i++;
  };
  const message = (nested: boolean): void => {
    while (i < s.length) {
      const c = s[i]!;
      if (c === "'") {
        if (s[i + 1] === "'") i += 2;
        else if (s[i + 1] === '{' || s[i + 1] === '}') {
          const end = s.indexOf("'", i + 1);
          i = end < 0 ? s.length : end + 1;
        } else i++;
      } else if (c === '{') {
        i++;
        argument();
      } else if (c === '}' && nested) return;
      else i++;
    }
  };
  const argument = (): void => {
    ws();
    const start = i;
    while (i < s.length && /[\w]/.test(s[i]!)) i++;
    const name = s.slice(start, i);
    args.add(name);
    ws();
    if (s[i] === '}') {
      i++;
      return;
    }
    i++; // ','
    ws();
    const ts = i;
    while (i < s.length && /\w/.test(s[i]!)) i++;
    const type = s.slice(ts, i);
    if (type !== 'plural' && type !== 'select' && type !== 'selectordinal') {
      let depth = 1;
      while (i < s.length && depth > 0) {
        if (s[i] === '{') depth++;
        else if (s[i] === '}') depth--;
        i++;
      }
      return;
    }
    ws();
    if (s[i] === ',') i++;
    for (;;) {
      ws();
      if (i >= s.length || s[i] === '}') {
        i++;
        return;
      }
      const ks = i;
      while (i < s.length && !/[\s{]/.test(s[i]!)) i++;
      const key = s.slice(ks, i);
      ws();
      if (key.startsWith('offset:')) continue;
      branches.add(`${name}.${key}`);
      i++; // '{'
      message(true);
      i++; // '}'
    }
  };
  message(false);
  return { args, branches };
}

/** Đợt 5 – độ phủ bản dịch nháp ja/ko/th (kiểm ICU đầy đủ bằng parser formatjs chạy khi gộp bản dịch) */
describe('@allingo/i18n – 5 ngôn ngữ giao diện', () => {
  const vi = leaves(rawMessages.vi);
  const en = leaves(rawMessages.en);

  it('vi và en cùng tập khoá', () => {
    expect([...vi.keys()].filter((k) => !en.has(k))).toEqual([]);
    expect([...en.keys()].filter((k) => !vi.has(k))).toEqual([]);
  });

  for (const loc of DRAFT_LOCALES) {
    it(`${loc}: dịch đủ mọi khoá dành cho người học (trừ nhánh nhân viên), không chuỗi rỗng, giữ biến ICU`, () => {
      const tr = leaves(rawMessages[loc]);
      const staff = (k: string) => (STAFF_ONLY_NAMESPACES as readonly string[]).includes(k.split('.')[0]!);
      const missing = [...en.keys()].filter((k) => !staff(k) && !tr.has(k));
      expect(missing).toEqual([]);
      expect([...tr.keys()].filter((k) => !en.has(k))).toEqual([]);
      for (const [k, v] of tr) {
        const src = en.get(k);
        if (typeof src === 'number') expect(v, k).toBe(src);
        if (typeof src !== 'string') continue;
        // chuỗi nguồn rỗng (vd hậu tố giá của gói credit) được phép rỗng
        expect(typeof v === 'string' && (v.trim().length > 0 || src.trim().length === 0), k).toBe(true);
        // cùng biến và cùng nhánh plural/select như bản en
        const a = icuShape(src);
        const b = icuShape(v as string);
        expect([...b.args].sort(), `${loc} ${k} biến`).toEqual([...a.args].sort());
        expect([...b.branches].sort(), `${loc} ${k} nhánh`).toEqual([...a.branches].sort());
      }
    });

    it(`${loc}: thông điệp đã gộp đủ khoá như vi (thiếu → en → vi), nhánh nhân viên dùng en`, () => {
      const merged = leaves(messages[loc]);
      expect([...vi.keys()].filter((k) => !merged.has(k))).toEqual([]);
      expect((messages[loc] as unknown as Tree).admin).toEqual(rawMessages.en.admin);
    });
  }

  it('mergeMessages: lớp sau đè theo lá, mảng thay nguyên khối; tiện ích locale', () => {
    expect(mergeMessages({ a: { b: '1', c: '2' }, l: ['x', 'y'] }, { a: { c: '3' }, l: ['z'] })).toEqual({ a: { b: '1', c: '3' }, l: ['z'] });
    expect(LOCALES).toEqual(['vi', 'en', 'ja', 'ko', 'th']);
    expect(isDraftLocale('ja')).toBe(true);
    expect(isDraftLocale('en')).toBe(false);
    expect(viOrEn('th')).toBe('en');
    expect(viOrEn('vi')).toBe('vi');
  });
});
