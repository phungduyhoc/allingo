import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SubmissionPage } from '@/features/writing/submission-page';
import { PageIntl } from '@/components/page-intl';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'writing' });
  return { title: t('result.title') };
}

/** C4 – kết quả chấm một bài Writing (chờ chấm → band/tiêu chí, lỗi, tự sửa, bài mẫu) */
export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/submissions/[id]">
      <SubmissionPage id={id} />
    </PageIntl>
  );
}
