import type { Metadata } from 'next';
import { Hammer } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { programDef } from '@allingo/schemas/program/registry';
import { Badge } from '@allingo/ui';
import { TryFreeButton } from '@/features/auth/try-free-button';
import { FunnelTracker } from '@/features/consent/funnel-tracker';
import { getCmsPage } from '@/lib/cms/client';
import { pickText, type CmsPage } from '@/lib/cms/types';
import type { PublicFlags } from '@/lib/flags';
import { getServerFlags } from '@/lib/flags-server';
import { formatLaunchDate, launchStateOf } from '@/lib/launch';
import { faqJsonLd } from '@/lib/seo/json-ld';
import { Blocks, faqItemsOf } from './blocks';
import { ComingSoonPage } from './coming-soon';
import { fallbackPage } from './fallback';
import { ProgramDisclaimer, ProgramFormatCard } from './program-format-cards';
import { marketingProgramOpen, programStartPath, type LandingProgram } from './program-landing-data';
import { JsonLdScript, marketingMetadata } from './seo';

/**
 * v1.2 – R1 (ADR-0055) – trang giới thiệu /ielts · /jlpt · /hsk (bản 1.0 mở cả 4 chương trình), cùng khuôn trang TOEIC: blocks CMS
 * (`pages` slug = mã chương trình) hoặc nội dung tĩnh i18n (`marketing.fallback.<mã>`), thẻ định dạng đề ở cột phải hero, FAQPage
 * JSON-LD, "Luyện thử miễn phí" vào khu học của chương trình, tuyên bố không liên kết LUÔN hiện. JLPT/HSK (`content_status = preview`)
 * gắn nhãn "Nội dung đang hoàn thiện" (registry – không gọi `GET /programs` ở trang marketing).
 * Cờ ra mắt `ff.catalog.program.<mã>` tắt RÕ (GET /flags ở server) → quay về "sắp ra mắt + đăng ký chờ" như trước bản 1.0.
 */

async function loadProgramPage(program: LandingProgram, locale: string, flags: PublicFlags | null): Promise<CmsPage> {
  const { doc } = await getCmsPage(program);
  if (doc) return doc;
  const t = await getTranslations({ locale, namespace: 'marketing.fallback' });
  const tp = await getTranslations({ locale, namespace: 'programs' });
  // Năm ra mắt theo cờ công khai (ẩn danh): đang chạy → thêm câu hỏi "miễn phí đến khi nào?" với ngày từ API (chưa biết → câu không ngày)
  const launch = launchStateOf(flags, null, Date.now());
  return fallbackPage(program, t as never, locale, { programName: tp(program), launch: launch.active ? { date: formatLaunchDate(launch.endsAt, locale) } : null });
}

/** Metadata trang chương trình – theo CMS/nội dung tĩnh; cờ ra mắt tắt → metadata "sắp ra mắt" */
export async function programLandingMetadata(program: LandingProgram, locale: string): Promise<Metadata> {
  const flags = await getServerFlags();
  const path = `/${program}`;
  if (!marketingProgramOpen(flags, program)) {
    const t = await getTranslations({ locale, namespace: 'marketing.comingSoon' });
    const name = (await getTranslations({ locale, namespace: 'programs' }))(program);
    return marketingMetadata({ locale, path, title: t('metaTitle', { program: name }), description: t('metaDescription', { program: name }) });
  }
  const page = await loadProgramPage(program, locale, flags);
  const title = pickText(page.seo?.title, locale) || pickText(page.title, locale);
  return marketingMetadata({ locale, path, title, description: pickText(page.seo?.description, locale) || undefined, absoluteTitle: /allingo/i.test(title), noindex: page.seo?.noindex === true });
}

/** Nhãn "Nội dung đang hoàn thiện" + giải thích ngắn trên tiêu đề hero (chỉ chương trình `preview`) */
async function PreviewNote({ locale, program }: { locale: string; program: LandingProgram }) {
  if (programDef(program)?.content_status !== 'preview') return null;
  const t = await getTranslations({ locale, namespace: 'programs' });
  return (
    <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground" data-testid="program-preview-note">
      <Badge variant="outline" className="gap-1" title={t('previewHint')} data-testid="program-preview-badge" data-program={program}>
        <Hammer aria-hidden />
        {t('preview')}
      </Badge>
      <span>{t('previewHint')}</span>
    </p>
  );
}

export async function ProgramLandingPage({ locale, program }: { locale: string; program: LandingProgram }) {
  const flags = await getServerFlags();
  if (!marketingProgramOpen(flags, program)) return <ComingSoonPage locale={locale} program={program} />;
  const page = await loadProgramPage(program, locale, flags);
  const faq = faqJsonLd(faqItemsOf(page.layout), locale);
  const t = await getTranslations({ locale, namespace: 'marketing.fallback' });
  return (
    <div data-testid={`program-landing-${program}`} data-content-status={programDef(program)?.content_status ?? 'stable'}>
      <JsonLdScript data={faq} />
      <FunnelTracker event="landing_view" properties={{ program }} />
      <Blocks
        blocks={page.layout}
        ctx={{
          locale,
          heroBadge: <PreviewNote locale={locale} program={program} />,
          heroActions: (
            <TryFreeButton variant="gold" size="lg" nextPath={programStartPath(program)} data-testid="program-try-free">
              {t(`${program}.tryCta`)}
            </TryFreeButton>
          ),
          heroAside: <ProgramFormatCard program={program} locale={locale} />,
        }}
      />
      <ProgramDisclaimer locale={locale} program={program} className="pb-14" />
    </div>
  );
}
