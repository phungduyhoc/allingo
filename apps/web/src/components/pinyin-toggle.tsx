'use client';

import { Languages } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@allingo/ui';
import { useRubyPref } from '@/lib/ruby-pref';

/**
 * D8 – nút bật/tắt pinyin cho đề HSKK (câu hỏi 回答问题, bài mẫu, câu đã nghe): cùng tuỳ chọn "hiện chú âm" với furigana (lib/ruby-pref
 * – lưu theo trình duyệt, mặc định hiện). Thành phần hiển thị pinyin đọc `useRubyPref()` để ẩn/hiện.
 */
export function PinyinToggle({ testId = 'pinyin-toggle' }: { testId?: string }) {
  const t = useTranslations('speechCommon');
  const [on, setOn] = useRubyPref();
  return (
    <Button type="button" variant={on ? 'secondary' : 'ghost'} size="sm" className="h-8 gap-1.5 px-2 text-xs" aria-pressed={on} onClick={() => setOn(!on)} data-testid={testId}>
      <Languages className="size-3.5" aria-hidden />
      {t('pinyin')}
    </Button>
  );
}

/** Dòng pinyin dưới chữ Hán (ẩn khi người học tắt chú âm) */
export function PinyinLine({ text, className, testId }: { text: string | null | undefined; className?: string; testId?: string }) {
  const [on] = useRubyPref();
  if (!text || !on) return null;
  return (
    <span lang="zh-Latn-pinyin" className={className ?? 'block text-sm text-muted-foreground'} data-testid={testId}>
      {text}
    </span>
  );
}
