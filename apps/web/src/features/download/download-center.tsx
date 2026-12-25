'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, CircleCheck, Copy, Download, ExternalLink, Info, Monitor, Package, Smartphone, TabletSmartphone, type LucideIcon } from 'lucide-react';
import { Badge, Button, buttonVariants, cn, Skeleton } from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { useFlags } from '@/features/flags/flags-provider';
import { installStore, isStandalone } from '@/features/pwa/install-state';
import { copyText } from '@/lib/clipboard';
import { useClientValue } from '@/lib/use-mounted';
import { apkHref, fetchDownloadManifest, formatPublishedDate, formatSizeMb, releaseNotesFor, type AndroidRelease } from './manifest';
import {
  desktopGuides,
  detectBrowser,
  detectPlatform,
  isDesktopPlatform,
  navigatorHints,
  recommendedSection,
  sectionOrder,
  type DownloadBrowser,
  type DownloadPlatform,
  type DownloadSection,
} from './platform';

/** Bật fetch giả cho `/downloads/*` khi NEXT_PUBLIC_API_MOCK=1 (hằng số build-time – mã mock bị loại ở production) */
const USE_MOCK = process.env.NEXT_PUBLIC_API_MOCK === '1';
export const DOWNLOAD_MANIFEST_QUERY_KEY = ['downloads', 'manifest'] as const;

async function loadManifest(signal: AbortSignal) {
  const f = USE_MOCK ? (await import('@/mock/downloads')).mockDownloadsFetch : undefined;
  return fetchDownloadManifest({ fetch: f, signal });
}

interface PwaState {
  /** Có `beforeinstallprompt` (Chrome/Edge đủ tiêu chí cài) */
  canPrompt: boolean;
  /** Đang chạy như app đã cài (display-mode standalone) */
  standalone: boolean;
  /** Vừa cài xong trong phiên này (`appinstalled` / người dùng chấp nhận hộp thoại) */
  installed: boolean;
  install: () => void;
}

/**
 * v1.2 – R4: nội dung trang "Tải ứng dụng" – ba khối (máy tính · Android · iPhone/iPad), khối hợp với thiết bị lên đầu và được đánh
 * dấu. Máy tính/Android: nút "Cài ứng dụng" dùng `beforeinstallprompt` đã bắt sẵn (install-state) khi trình duyệt cho phép, không
 * thì hướng dẫn từng bước. Android: Google Play (URL từ GET /flags → `app_min_version.android_store_url`) + APK trực tiếp
 * (`/downloads/manifest.json`, chưa phát hành → ẩn) + cài từ trình duyệt. iPhone/iPad: App Store (`ios_store_url`) hoặc Safari
 * "Thêm vào MH chính". Năm ra mắt (ADR-0055): không có gì để mua.
 */
export function DownloadCenter({ initialPlatform, initialBrowser }: { initialPlatform: DownloadPlatform; initialBrowser: DownloadBrowser }) {
  const t = useTranslations('download');
  // Server đoán từ header; client đoán lại (iPadOS báo UA Mac, UA-CH) – useSyncExternalStore: không lệch hydrate
  const platform = useClientValue(() => detectPlatform(navigatorHints()), initialPlatform);
  const browser = useClientValue(() => detectBrowser(navigator.userAgent), initialBrowser);
  const standalone = useClientValue(isStandalone, false);
  const prompt = React.useSyncExternalStore(installStore.subscribe, installStore.getSnapshot, installStore.getServerSnapshot);
  const appInstalled = React.useSyncExternalStore(installStore.subscribe, installStore.isInstalled, () => false);
  const [accepted, setAccepted] = React.useState(false);
  const pwa: PwaState = {
    canPrompt: !!prompt,
    standalone,
    installed: appInstalled || accepted,
    install: () => {
      void installStore.prompt().then((outcome) => {
        if (outcome === 'accepted') setAccepted(true);
      });
    },
  };

  const recommended = recommendedSection(platform);
  const sections: Record<DownloadSection, React.ReactNode> = {
    desktop: <DesktopSection platform={platform} browser={browser} pwa={pwa} recommended={recommended === 'desktop'} />,
    android: <AndroidSection platform={platform} pwa={pwa} recommended={recommended === 'android'} />,
    ios: <IosSection recommended={recommended === 'ios'} />,
  };

  return (
    <div className="space-y-6" data-testid="download-center" data-platform={platform}>
      {standalone ? (
        <div role="status" className="flex flex-wrap items-start gap-3 rounded-xl border border-success/40 bg-success/10 p-4" data-testid="download-standalone">
          <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">{t('standalone.title')}</p>
            <p className="text-sm text-muted-foreground">{t('standalone.desc')}</p>
          </div>
          <Link href="/start" className={buttonVariants({ variant: 'navy', size: 'sm' })}>
            {t('standalone.cta')}
          </Link>
        </div>
      ) : null}
      <p className="text-sm text-muted-foreground" data-testid="download-detected">
        {platform === 'other' ? t('detectedUnknown') : t('detected', { platform: t(`platform.${platform}`) })}
      </p>
      {sectionOrder(platform).map((s) => (
        <React.Fragment key={s}>{sections[s]}</React.Fragment>
      ))}
    </div>
  );
}

function SectionCard({ id, icon: Icon, recommended, children }: { id: DownloadSection; icon: LucideIcon; recommended: boolean; children: React.ReactNode }) {
  const t = useTranslations('download');
  return (
    <section
      id={id}
      aria-labelledby={`download-${id}-title`}
      data-testid={`download-${id}`}
      data-recommended={recommended ? 'true' : 'false'}
      className={cn('scroll-mt-20 rounded-2xl border bg-card p-5 sm:p-6', recommended ? 'border-primary shadow-md ring-2 ring-primary/15' : 'border-border')}
    >
      <div className="flex flex-wrap items-start gap-3">
        <Icon className="mt-1 size-6 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id={`download-${id}-title`} className="text-xl font-bold tracking-tight">
            {t(`${id}.title`)}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t(`${id}.desc`)}</p>
        </div>
        {recommended ? (
          <Badge variant="success" data-testid="download-recommended">
            {t('recommended')}
          </Badge>
        ) : null}
      </div>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

/** Danh sách bước từ mảng i18n (`t.raw`) – sai dạng → rỗng */
function Steps({ steps, className }: { steps: unknown; className?: string }) {
  const list = Array.isArray(steps) ? steps.filter((s): s is string => typeof s === 'string') : [];
  return (
    <ol className={cn('list-decimal space-y-1.5 pl-5 text-sm leading-relaxed', className)}>
      {list.map((s, i) => (
        <li key={i}>{s}</li>
      ))}
    </ol>
  );
}

/**
 * Trạng thái cài PWA ở khối của thiết bị đang dùng (`forDevice`): đang chạy như app / vừa cài xong / nút "Cài ứng dụng" (khi trình
 * duyệt cho phép). Khối của thiết bị khác không hiện gì (vd đang ở điện thoại thì khối máy tính không báo "đã cài").
 */
function PwaInstall({ pwa, forDevice, testId }: { pwa: PwaState; forDevice: boolean; testId: string }) {
  const t = useTranslations('download');
  if (!forDevice) return null;
  if (pwa.standalone || pwa.installed) {
    return (
      <p role="status" className="flex items-start gap-2 text-sm font-medium text-success" data-testid={`${testId}-done`}>
        <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        {pwa.standalone ? t('pwa.installedHere') : t('pwa.installed')}
      </p>
    );
  }
  if (!pwa.canPrompt) return null;
  return (
    <Button variant="navy" size="lg" onClick={pwa.install} data-testid={testId}>
      <Download aria-hidden />
      {t('pwa.install')}
    </Button>
  );
}

function StoreLink({ href, label, testId }: { href: string; label: string; testId: string }) {
  const t = useTranslations('download');
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: 'navy', size: 'lg' })} data-testid={testId}>
      {label}
      <ExternalLink aria-hidden />
      <span className="sr-only">{t('newTab')}</span>
    </a>
  );
}

function DesktopSection({ platform, browser, pwa, recommended }: { platform: DownloadPlatform; browser: DownloadBrowser; pwa: PwaState; recommended: boolean }) {
  const t = useTranslations('download');
  // Nút cài chỉ ở khối của thiết bị đang dùng (Android có nút riêng; iOS không có beforeinstallprompt); thiết bị không rõ → ở đây
  const forDevice = platform !== 'android' && platform !== 'ios';
  const onDesktop = isDesktopPlatform(platform);
  return (
    <SectionCard id="desktop" icon={Monitor} recommended={recommended}>
      <PwaInstall pwa={pwa} forDevice={forDevice} testId="download-install-desktop" />
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t('desktop.autoUpdate')}
      </p>
      {onDesktop && browser === 'firefox' ? (
        <p className="rounded-lg border border-accent/60 bg-accent/10 p-3 text-sm" data-testid="download-firefox-note">
          {t('desktop.firefox')}
        </p>
      ) : null}
      <div className="space-y-3">
        <h3 className="font-semibold">{forDevice && pwa.canPrompt && !pwa.installed && !pwa.standalone ? t('desktop.manualAltTitle') : t('desktop.manualTitle')}</h3>
        <ul className="grid gap-3 md:grid-cols-3" data-testid="download-desktop-guides">
          {desktopGuides(platform, browser).map((g) => {
            const current = onDesktop && browser === g;
            return (
              <li key={g} className={cn('rounded-xl border p-4', current ? 'border-primary/50 bg-primary/5' : 'border-border bg-background')} data-testid={`download-guide-${g}`}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-semibold">{t(`desktop.${g}.name`)}</h4>
                  {current ? <Badge variant="outline">{t('desktop.yourBrowser')}</Badge> : null}
                </div>
                <Steps steps={t.raw(`desktop.${g}.steps`)} />
              </li>
            );
          })}
        </ul>
      </div>
    </SectionCard>
  );
}

function AndroidSection({ platform, pwa, recommended }: { platform: DownloadPlatform; pwa: PwaState; recommended: boolean }) {
  const t = useTranslations('download');
  const storeUrl = useFlags()?.storeUrls?.android ?? null;
  const manifest = useQuery({
    queryKey: DOWNLOAD_MANIFEST_QUERY_KEY,
    queryFn: ({ signal }) => loadManifest(signal),
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    // Không có APK là trạng thái bình thường – không toast
    meta: { inlineErrors: true },
  });
  const apk = manifest.data?.android ?? null;
  return (
    <SectionCard id="android" icon={Smartphone} recommended={recommended}>
      {storeUrl ? (
        <div>
          <StoreLink href={storeUrl} label={t('android.play')} testId="download-play" />
        </div>
      ) : null}
      {manifest.isPending ? (
        <div aria-busy="true" data-testid="download-apk-loading">
          <span className="sr-only">{t('android.loading')}</span>
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
      ) : apk ? (
        <ApkCard apk={apk} />
      ) : !storeUrl ? (
        <p className="text-sm text-muted-foreground" data-testid="download-android-native-none">
          {t('android.noNative')}
        </p>
      ) : null}
      <div className="space-y-2 rounded-xl border border-border bg-background p-4" data-testid="download-android-pwa">
        <h3 className="font-semibold">{t('android.browserTitle')}</h3>
        <p className="text-sm text-muted-foreground">{t('android.browserDesc')}</p>
        <PwaInstall pwa={pwa} forDevice={platform === 'android'} testId="download-install-android" />
        <Steps steps={t.raw('android.browserSteps')} />
      </div>
    </SectionCard>
  );
}

function ApkCard({ apk }: { apk: AndroidRelease }) {
  const t = useTranslations('download');
  const locale = useLocale();
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);
  const copy = async () => {
    if (await copyText(apk.sha256)) {
      setCopied(true);
      toast.success(t('android.copied'));
    } else toast.error(t('android.copyFailed'));
  };
  const notes = releaseNotesFor(apk.notes, locale);
  const row = 'flex flex-wrap gap-x-3';
  return (
    <div className="space-y-4 rounded-xl border border-border bg-background p-4" data-testid="download-apk">
      <h3 className="flex items-center gap-2 font-semibold">
        <Package className="size-5 text-primary" aria-hidden />
        {t('android.apkTitle')}
      </h3>
      <dl className="grid gap-1.5 text-sm sm:grid-cols-3">
        <div className={row}>
          <dt className="text-muted-foreground">{t('android.version')}</dt>
          <dd className="font-medium" data-testid="download-apk-version">
            {apk.version}
          </dd>
        </div>
        <div className={row}>
          <dt className="text-muted-foreground">{t('android.size')}</dt>
          <dd className="font-medium" data-testid="download-apk-size">
            {formatSizeMb(apk.size, locale)}
          </dd>
        </div>
        <div className={row}>
          <dt className="text-muted-foreground">{t('android.published')}</dt>
          <dd className="font-medium" data-testid="download-apk-date">
            <time dateTime={apk.published_at}>{formatPublishedDate(apk.published_at, locale)}</time>
          </dd>
        </div>
      </dl>
      {notes ? (
        <p className="text-sm" data-testid="download-apk-notes">
          <span className="font-medium">{t('android.notes')}</span> {notes}
        </p>
      ) : null}
      <a href={apkHref(apk.file)} download={apk.file} className={buttonVariants({ variant: 'navy', size: 'lg' })} data-testid="download-apk-link">
        <Download aria-hidden />
        {t('android.apkDownload')}
      </a>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">{t('android.sha256')}</p>
        <div className="flex items-start gap-2">
          <code className="min-w-0 flex-1 rounded-md bg-muted px-2 py-1.5 font-mono text-xs break-all" data-testid="download-apk-sha">
            {apk.sha256}
          </code>
          <Button variant="outline" size="icon-sm" onClick={() => void copy()} aria-label={t('android.copy')} data-testid="download-apk-copy">
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t('android.verifyNote')}</p>
      </div>
      <div className="space-y-2">
        <h4 className="text-sm font-semibold">{t('android.guideTitle')}</h4>
        <Steps steps={t.raw('android.guide')} />
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {t('android.apkUpdateNote')}
        </p>
      </div>
    </div>
  );
}

function IosSection({ recommended }: { recommended: boolean }) {
  const t = useTranslations('download');
  const storeUrl = useFlags()?.storeUrls?.ios ?? null;
  return (
    <SectionCard id="ios" icon={TabletSmartphone} recommended={recommended}>
      {storeUrl ? (
        <div>
          <StoreLink href={storeUrl} label={t('ios.appStore')} testId="download-appstore" />
        </div>
      ) : null}
      <div className="space-y-2 rounded-xl border border-border bg-background p-4" data-testid="download-ios-pwa">
        <h3 className="font-semibold">{t('ios.pwaTitle')}</h3>
        <p className="text-sm text-muted-foreground">{t('ios.pwaDesc')}</p>
        <Steps steps={t.raw('ios.steps')} />
      </div>
    </SectionCard>
  );
}
