'use client';

import * as React from 'react';
import { hasRuby, parseRuby } from '@allingo/schemas/question/ruby';

/**
 * Đợt 4 – văn bản nội dung có chú âm `{chữ|đọc}` (furigana / pinyin) → `<ruby>`. Không có chú âm → trả nguyên chuỗi (không đổi DOM
 * của đề TOEIC/IELTS). Ẩn chú âm theo tuỳ chọn người học bằng CSS (`html[data-ruby='off'] rt`) – không dựng lại cây.
 */
export function RubyText({ text }: { text: string | null | undefined }) {
  const segments = React.useMemo(() => (text && hasRuby(text) ? parseRuby(text) : null), [text]);
  if (!text) return null;
  if (!segments) return <>{text}</>;
  return (
    <>
      {segments.map((s, i) =>
        'base' in s ? (
          <ruby key={i} data-testid="ruby">
            {s.base}
            <rp>(</rp>
            <rt>{s.ruby}</rt>
            <rp>)</rp>
          </ruby>
        ) : (
          <React.Fragment key={i}>{s.text}</React.Fragment>
        ),
      )}
    </>
  );
}
