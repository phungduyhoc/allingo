'use client';

import { Languages } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@allingo/ui';
import { useRubyPref } from '@/lib/ruby-pref';

/**
 * D8 – nút bật/tắt furigana cho màn luyện nói/shadowing tiếng Nhật: cùng tuỳ chọn với màn làm bài và transcript (lib/ruby-pref –
 * thuộc tính `data-ruby` trên `<html>`, CSS ẩn `<rt>`); mở màn là áp tuỳ chọn đã lưu.
 */
export function FuriganaToggle({ testId = 'furigana-toggle' }: { testId?: string }) {
  const t = useTranslations('speechCommon');
  const [on, setOn] = useRubyPref();
  return (
    <Button type="button" variant={on ? 'secondary' : 'ghost'} size="sm" className="h-8 gap-1.5 px-2 text-xs" aria-pressed={on} onClick={() => setOn(!on)} data-testid={testId}>
      <Languages className="size-3.5" aria-hidden />
      {t('furigana')}
    </Button>
  );
}
