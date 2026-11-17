'use client';

import { useTranslations } from 'next-intl';
import { Alert, AlertDescription, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@allingo/ui';
import { getErrorCode } from '@/lib/errors';

export function SubmitDialog({
  open,
  onOpenChange,
  unanswered,
  onConfirm,
  submitting,
  error,
  forced = false,
  labels,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  unanswered: number;
  onConfirm: () => void;
  submitting: boolean;
  error: unknown;
  /** Hết giờ: không cho huỷ, chỉ hiển thị trạng thái nộp */
  forced?: boolean;
  /** Đợt 2: nội dung thay cho "Nộp bài" khi chỉ kết thúc một phần của đề 4 kỹ năng */
  labels?: { title: string; desc: string; confirm: string; working: string; timeUpDesc: string };
}) {
  const t = useTranslations('attempt');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  return (
    <Dialog open={open} onOpenChange={onOpenChange} dismissible={!forced && !submitting}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{forced ? t('timeUpTitle') : (labels?.title ?? t('submitDialogTitle'))}</DialogTitle>
          <DialogDescription>{forced ? (labels?.timeUpDesc ?? t('timeUpDesc')) : (labels?.desc ?? t('submitDialogDesc', { count: unanswered }))}</DialogDescription>
        </DialogHeader>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{te(`codes.${getErrorCode(error)}`)}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          {!forced ? (
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              {tc('cancel')}
            </Button>
          ) : null}
          <Button variant="navy" onClick={onConfirm} disabled={submitting} data-testid="confirm-submit">
            {submitting ? (labels?.working ?? t('submitting')) : error ? tc('retry') : (labels?.confirm ?? t('submitConfirm'))}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
