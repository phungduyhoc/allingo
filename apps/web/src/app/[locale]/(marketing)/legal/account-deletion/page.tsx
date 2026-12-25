import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Clock, ShieldCheck, Trash2, UserX } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { AccountDeletionAction } from '@/features/account/account-deletion';
import { alternatesFor } from '@/lib/seo/site';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'accountDeletion.page' });
  return { title: t('title'), description: t('intro'), alternates: alternatesFor(locale, '/legal/account-deletion') };
}

/**
 * v1.2 – R4: trang công khai "Xoá tài khoản và dữ liệu" – URL khai báo ở Google Play (Data safety → Account deletion) và App Store
 * Connect; mô tả cách yêu cầu (app, web, liên hệ), dữ liệu bị xoá/giữ ẩn danh, thời hạn 72 giờ (DELETE /me + job iam.purge).
 * Đã đăng nhập → nút xoá ngay trên trang (không cần cài lại app). Route tĩnh này đứng trước `legal/[doc]`.
 */
export default async function AccountDeletionPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'accountDeletion.page' });
  const how = t.raw('how') as string[];
  const deleted = t.raw('deleted') as string[];
  const kept = t.raw('kept') as string[];
  return (
    <article className="mx-auto max-w-3xl space-y-8 px-4 py-12 sm:px-6 sm:py-16" data-testid="account-deletion-page">
      <header className="space-y-3">
        <UserX className="size-6 text-muted-foreground" aria-hidden />
        <h1 className="text-3xl font-bold tracking-tight">{t('title')}</h1>
        <p className="leading-relaxed text-muted-foreground">{t('intro')}</p>
      </header>

      <section className="space-y-3" aria-labelledby="deletion-how">
        <h2 id="deletion-how" className="text-xl font-semibold">
          {t('howTitle')}
        </h2>
        <ol className="list-decimal space-y-2 pl-5 leading-relaxed">
          {how.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      </section>

      <section className="space-y-3" aria-labelledby="deletion-deleted">
        <h2 id="deletion-deleted" className="flex items-center gap-2 text-xl font-semibold">
          <Trash2 className="size-5 text-destructive" aria-hidden />
          {t('deletedTitle')}
        </h2>
        <ul className="list-disc space-y-2 pl-5 leading-relaxed">
          {deleted.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      </section>

      <section className="space-y-3" aria-labelledby="deletion-kept">
        <h2 id="deletion-kept" className="flex items-center gap-2 text-xl font-semibold">
          <ShieldCheck className="size-5 text-muted-foreground" aria-hidden />
          {t('keptTitle')}
        </h2>
        <ul className="list-disc space-y-2 pl-5 leading-relaxed">
          {kept.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      </section>

      <section className="space-y-3" aria-labelledby="deletion-timeline">
        <h2 id="deletion-timeline" className="flex items-center gap-2 text-xl font-semibold">
          <Clock className="size-5 text-muted-foreground" aria-hidden />
          {t('timelineTitle')}
        </h2>
        <p className="leading-relaxed">{t('timeline')}</p>
      </section>

      <section className="rounded-xl border border-border bg-card p-5" data-testid="account-deletion-action">
        <AccountDeletionAction />
      </section>

      <nav className="flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-6 text-sm">
        <Link href="/contact" className="text-primary underline-offset-4 hover:underline">
          {t('contact')}
        </Link>
        <Link href="/legal/privacy" className="text-primary underline-offset-4 hover:underline">
          {t('privacy')}
        </Link>
      </nav>
    </article>
  );
}
