'use client';

import { Hammer } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { isProgramCode, programDef, type ProgramContentStatus } from '@allingo/schemas/program/registry';
import { Badge, cn } from '@allingo/ui';
import { usePrograms } from '@/lib/queries';

/**
 * v1.2 – R1 (ADR-0055): độ hoàn thiện nội dung của chương trình – `GET /programs[].content_status` (server), chưa tải/API cũ →
 * registry tĩnh (`programDef().content_status`, cùng nguồn với server). JLPT/HSK = `preview`: đã mở cho mọi người nhưng đề/bài học
 * còn bổ sung → nhãn "Nội dung đang hoàn thiện". Không ảnh hưởng quyền/cờ ra mắt.
 */
export function useContentStatus(program: string | null | undefined): ProgramContentStatus | null {
  const programs = usePrograms();
  if (!isProgramCode(program)) return null;
  return programs.data?.find((p) => p.code === program)?.content_status ?? programDef(program)?.content_status ?? null;
}

/** Nhãn "Nội dung đang hoàn thiện" (chỉ khi `content_status = preview`) */
export function ProgramPreviewBadge({ program, className }: { program: string | null | undefined; className?: string }) {
  const t = useTranslations('programs');
  const status = useContentStatus(program);
  if (status !== 'preview') return null;
  return (
    <Badge variant="outline" className={cn('gap-1', className)} title={t('previewHint')} data-testid="program-preview-badge" data-program={program ?? ''}>
      <Hammer aria-hidden />
      {t('preview')}
    </Badge>
  );
}
