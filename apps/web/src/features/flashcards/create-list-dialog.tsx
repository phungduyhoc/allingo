'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ApiError } from '@allingo/api-client';
import { parseHeadwords } from '@allingo/schemas/api/learning-s10';
import {
  Alert,
  AlertDescription,
  Button,
  buttonVariants,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
} from '@allingo/ui';
import { useRouter } from '@/i18n/navigation';
import { UpgradeCta } from '@/features/billing/launch';
import { useProgram, useProgramHref } from '@/features/program/program-context';
import { useCreateVocabList } from './queries';

/** Lỗi hạn mức của POST /vocab/lists → thông điệp i18n (null = lỗi khác) */
function limitError(err: unknown): { key: 'limitReached' | 'tooManyWords'; limit: number; upgrade: boolean } | null {
  if (!(err instanceof ApiError) || !err.details) return null;
  const d = err.details as { reason?: string; limit?: number; max_words?: number; upgrade?: boolean };
  if (d.reason === 'custom_list_limit') return { key: 'limitReached', limit: d.limit ?? 0, upgrade: !!d.upgrade };
  if (d.reason === 'too_many_words') return { key: 'tooManyWords', limit: d.max_words ?? 0, upgrade: false };
  return null;
}

/**
 * Đợt 1 – "Tạo bộ từ của tôi": tên bộ + dán danh sách từ (mỗi dòng / dấu phẩy một mục – `parseHeadwords` dùng chung server), đếm
 * số từ trước khi gửi; hạn mức theo gói do SERVER quyết định (403 custom_list_limit → gợi ý nâng cấp, 400 too_many_words).
 */
export function CreateVocabListDialog() {
  const t = useTranslations('vocab');
  const program = useProgram();
  const href = useProgramHref();
  const router = useRouter();
  const create = useCreateVocabList(program);
  const [open, setOpen] = React.useState(false);
  const [title, setTitle] = React.useState('');
  const [text, setText] = React.useState('');
  const words = React.useMemo(() => parseHeadwords(text), [text]);
  const err = create.error ? limitError(create.error) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    create.mutate(
      { program, title: title.trim(), headwords: words },
      {
        onSuccess: (list) => {
          toast.success(t('created', { count: list.counts.total }));
          setOpen(false);
          setTitle('');
          setText('');
          router.push(href(`vocab/${list.id}`));
        },
        onError: (e2) => {
          if (!limitError(e2)) toast.error(t('createFailed'));
        },
      },
    );
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        onClick={() => setOpen(true)}
        data-testid="vocab-create-open"
      >
        <Plus aria-hidden />
        {t('createList')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) create.reset();
        }}
      >
        <DialogContent>
          <form onSubmit={submit} className="space-y-4" data-testid="vocab-create-form">
            <DialogHeader>
              <DialogTitle>{t('createTitle')}</DialogTitle>
              <DialogDescription>{t('createDesc')}</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="vocab-create-title">{t('listNameLabel')}</Label>
              <Input
                id="vocab-create-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                required
                data-testid="vocab-create-title"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="vocab-create-words">{t('pasteLabel')}</Label>
              <Textarea
                id="vocab-create-words"
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={8}
                placeholder={t('wordsPlaceholder')}
                data-testid="vocab-create-words"
              />
              <p
                className="tabular text-xs text-muted-foreground"
                data-testid="vocab-create-count"
                data-count={words.length}
              >
                {t('wordsCount', { count: words.length })}
              </p>
            </div>
            {err ? (
              <Alert variant="destructive" data-testid="vocab-create-error">
                <AlertDescription className="space-y-2">
                  <span className="block">{t(err.key, { limit: err.limit })}</span>
                  {err.upgrade ? (
                    <UpgradeCta className={buttonVariants({ variant: 'gold', size: 'sm' })} testId="vocab-create-upgrade">
                      {t('lockedCta')}
                    </UpgradeCta>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                type="submit"
                variant="navy"
                disabled={!title.trim() || create.isPending}
                data-testid="vocab-create-submit"
              >
                {create.isPending ? t('creating') : t('create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
