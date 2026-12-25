import type { ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Badge, cn } from '@allingo/ui';
import { intlLocaleOf } from '@/lib/intl-locale';
import { HSK_CONTENT_LEVELS, HSKK_CONTENT_LEVELS, JLPT_CONTENT_LEVELS, hskFormat, ieltsBandScale, ieltsFormatRows, jlptFormatRows, jlptSectionFloors, type LandingProgram, type PointsFormatRow } from './program-landing-data';

/**
 * v1.2 – R1 (ADR-0055): phần tĩnh (server, không JS) của trang giới thiệu IELTS/JLPT/HSK – thẻ định dạng đề ở cột phải hero (cùng
 * kiểu `ToeicFormatCard`) và tuyên bố không liên kết của từng kỳ thi (luôn hiện, không phụ thuộc CMS – như `EtsDisclaimer`).
 * Con số lấy từ registry/quy tắc quy đổi (program-landing-data.ts); cấp chưa có đề không gắn nhãn "Có đề trên Allingo".
 */

const listOf = (locale: string, items: readonly string[]) => new Intl.ListFormat(intlLocaleOf(locale), { type: 'conjunction' }).format(items);

function FormatCardShell({ title, note, testId, children }: { title: string; note: string; testId: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-[0_20px_60px_-30px_rgba(11,31,75,0.45)] sm:p-6" data-testid={testId}>
      <h2 className="text-sm font-semibold text-muted-foreground">{title}</h2>
      {children}
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{note}</p>
    </div>
  );
}

function AvailableBadge({ label, level }: { label: string; level: string }) {
  return (
    <Badge variant="success" data-testid="format-available" data-level={level}>
      {label}
    </Badge>
  );
}

/** Bảng cấp độ chấm theo điểm (JLPT, HSK): cấp + nhãn "Có đề" · các phần tính điểm · điểm đỗ/tổng */
function PointsTable({ rows, head, levelLabel, sectionLabel, passLabel, available, extra }: { rows: PointsFormatRow[]; head: [string, string]; levelLabel: (level: string) => string; sectionLabel: (key: string) => string; passLabel: (r: PointsFormatRow) => string; available: string; extra?: ReactNode }) {
  return (
    <table className="mt-3 w-full text-sm">
      <thead className="sr-only">
        <tr>
          <th>{head[0]}</th>
          <th>{head[1]}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {rows.map((r) => (
          <tr key={r.level} data-level={r.level} data-available={r.available ? 'true' : 'false'}>
            <td className="py-2">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{levelLabel(r.level)}</span>
                {r.available ? <AvailableBadge label={available} level={r.level} /> : null}
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{r.sections.map(sectionLabel).join(' · ')}</span>
            </td>
            <td className="tabular py-2 text-right align-top font-semibold whitespace-nowrap">{passLabel(r)}</td>
          </tr>
        ))}
        {extra}
      </tbody>
    </table>
  );
}

/** IELTS Academic thi trên máy tính: 4 kỹ năng – số phần, số câu, thời lượng */
export async function IeltsFormatCard({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: 'marketing.ieltsFormat' });
  const band = ieltsBandScale();
  return (
    <FormatCardShell title={t('title')} note={t('note', band)} testId="format-card-ielts">
      <table className="mt-4 w-full text-sm">
        <thead className="sr-only">
          <tr>
            <th>{t('skill')}</th>
            <th>{t('structure')}</th>
            <th>{t('time')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {ieltsFormatRows().map((r) => (
            <tr key={r.skill} data-skill={r.skill}>
              <td className="py-2 font-semibold">{t(`skills.${r.skill}`)}</td>
              <td className="py-2 text-muted-foreground">{[t(`parts.${r.skill}`, { count: r.parts }), ...(r.questions !== null ? [t('questions', { count: r.questions })] : [])].join(' · ')}</td>
              <td className="tabular py-2 text-right font-semibold whitespace-nowrap">{r.minutesMax !== null ? t('minutesRange', { min: r.minutes, max: r.minutesMax }) : r.approx ? t('minutesApprox', { count: r.minutes }) : t('minutes', { count: r.minutes })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </FormatCardShell>
  );
}

/** JLPT N5–N1: phần tính điểm, điểm đỗ/180; nhãn "Có đề" chỉ ở cấp Allingo đã có đề đầy đủ */
export async function JlptFormatCard({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: 'marketing.jlptFormat' });
  return (
    <FormatCardShell title={t('title')} note={t('note', { ...jlptSectionFloors(), levels: listOf(locale, JLPT_CONTENT_LEVELS) })} testId="format-card-jlpt">
      <PointsTable rows={jlptFormatRows()} head={[t('level'), t('pass')]} levelLabel={(l) => l} sectionLabel={(k) => t(`sections.${k}`)} passLabel={(r) => t('passOf', { pass: r.pass, total: r.total })} available={t('available')} />
    </FormatCardShell>
  );
}

/** HSK 1–6 (chuẩn 2.0) + 7–9 (chưa quy đổi) và HSKK Sơ cấp/Trung cấp */
export async function HskFormatCard({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: 'marketing.hskFormat' });
  const f = hskFormat();
  const hskkName = (level: string) => t(`hskkLevels.${level}`);
  const levelLabel = (level: string) => t('levelName', { level: level.replace('-', '–') });
  return (
    <FormatCardShell title={t('title')} note={t('note', { levels: listOf(locale, HSK_CONTENT_LEVELS), hskk: listOf(locale, HSKK_CONTENT_LEVELS.map(hskkName)) })} testId="format-card-hsk">
      <h3 className="mt-4 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t('hskTitle')}</h3>
      <PointsTable
        rows={f.levels}
        head={[t('level'), t('pass')]}
        levelLabel={levelLabel}
        sectionLabel={(k) => t(`sections.${k}`)}
        passLabel={(r) => t('passOf', { pass: r.pass, total: r.total })}
        available={t('available')}
        extra={f.unscored.map((level) => (
          <tr key={level} data-level={level} data-available="false">
            <td className="py-2">
              <span className="font-semibold">{levelLabel(level)}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{t('unscoredDesc')}</span>
            </td>
            <td className="py-2 text-right align-top text-xs text-muted-foreground">{t('unscored')}</td>
          </tr>
        ))}
      />
      <h3 className="mt-5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t('hskkTitle')}</h3>
      <table className="mt-3 w-full text-sm">
        <thead className="sr-only">
          <tr>
            <th>{t('level')}</th>
            <th>{t('pass')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {f.hskk.map((r) => (
            <tr key={r.level} data-level={r.level} data-available={r.available ? 'true' : 'false'}>
              <td className="py-2">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{hskkName(r.level)}</span>
                  {r.available ? <AvailableBadge label={t('available')} level={r.level} /> : null}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{r.sections.map((s) => t(`hskkSections.${s}`)).join(' · ')}</span>
              </td>
              <td className="tabular py-2 text-right align-top font-semibold whitespace-nowrap">{t('passOf', { pass: r.pass, total: r.max })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </FormatCardShell>
  );
}

/** Thẻ định dạng theo chương trình */
export function ProgramFormatCard({ program, locale }: { program: LandingProgram; locale: string }) {
  if (program === 'ielts') return <IeltsFormatCard locale={locale} />;
  if (program === 'jlpt') return <JlptFormatCard locale={locale} />;
  return <HskFormatCard locale={locale} />;
}

/**
 * Tuyên bố không liên kết của kỳ thi (yêu cầu pháp lý, như ETS ở trang TOEIC): IELTS – British Council, IDP, Cambridge University
 * Press & Assessment; JLPT – Japan Foundation, JEES; HSK/HSKK – CTI/CLEC. Allingo độc lập, nội dung luyện tập tự biên soạn.
 */
export async function ProgramDisclaimer({ locale, program, className }: { locale: string; program: LandingProgram; className?: string }) {
  const t = await getTranslations({ locale, namespace: 'marketing.programDisclaimer' });
  return (
    <aside className={cn('mx-auto max-w-6xl px-4 sm:px-6', className)} aria-label={t('title')} data-testid="program-disclaimer" data-program={program}>
      <div className="flex gap-3 rounded-xl border border-accent/60 bg-accent/10 p-4 text-sm leading-relaxed">
        <ShieldAlert className="mt-0.5 size-5 shrink-0 text-accent-foreground dark:text-accent" aria-hidden />
        <p>
          <span className="font-semibold">{t('title')}. </span>
          {t(program)}
        </p>
      </div>
    </aside>
  );
}
