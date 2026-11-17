'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { isIeltsWsSection } from '@allingo/schemas/api/ielts-ws';
import { queryKeys } from '@/lib/queries';
import { startSwStep, switchSkill } from '@/lib/toeic-sw-api';
import type { Attempt } from '@/lib/types';
import { AttemptRunner, type AttemptPhase } from '@/features/attempt/attempt-page';
import type { DraftSaver } from '@/features/attempt/use-draft-saver';
import { SwExamRunner } from '@/features/toeic-sw/sw-exam-page';

type AutoSkill = 'listening' | 'reading';

/** Kỹ năng tự chấm theo thứ tự đề (Listening → Reading) */
function autoSkillsOf(attempt: Attempt): AutoSkill[] {
  const out: AutoSkill[] = [];
  for (const s of attempt.sections) {
    if (isIeltsWsSection(s.section_code)) continue;
    const sk = s.skill === 'listening' || s.skill === 'reading' ? s.skill : null;
    if (sk && !out.includes(sk)) out.push(sk);
  }
  return out;
}

/** Attempt chỉ gồm một kỹ năng (câu, section, nháp) – hạn = hạn của kỹ năng đó (một đồng hồ, hết giờ = kết thúc phần) */
function phaseAttempt(attempt: Attempt, skill: AutoSkill): Attempt {
  const sections = attempt.sections.filter((s) => s.skill === skill && !isIeltsWsSection(s.section_code));
  const codes = new Set(sections.map((s) => s.section_code));
  const questions = attempt.questions.filter((q) => codes.has(q.section_code));
  const ids = new Set(questions.map((q) => q.question_id));
  const ends = sections.map((s) => s.ends_at).find((e): e is string => !!e) ?? attempt.expires_at;
  // Reading: không mang audio các part Listening (đã khoá) vào màn làm bài
  const examFormat = attempt.exam_format && skill !== 'listening' ? { ...attempt.exam_format, listening_parts: [] } : attempt.exam_format;
  return { ...attempt, sections, questions, draft_answers: attempt.draft_answers.filter((a) => ids.has(a.question_id)), expires_at: ends, sw_format: null, exam_format: examFormat };
}

/**
 * Đợt 2 – đề IELTS đầy đủ 4 kỹ năng ở Exam Mode như thi trên máy: Listening rồi Reading (runner thường – một kỹ năng mỗi màn, hết giờ
 * hoặc "Kết thúc …" = sang phần kế, không quay lại), rồi Writing → Speaking theo bước (SwExamRunner, `sw_format.kind = ielts_ws`).
 * Phần hiện tại suy từ trạng thái server (kỹ năng đã khoá, bước đầu đã bắt đầu) – tải lại trang giữa chừng vẫn đúng phần.
 */
export function IeltsFullRunner({ attempt, saver, closed, serverLocked }: { attempt: Attempt; saver: DraftSaver; closed: boolean; serverLocked: readonly string[] }) {
  const t = useTranslations('toeicSw');
  const qc = useQueryClient();
  const fmt = attempt.sw_format!;
  const skills = autoSkillsOf(attempt);
  const stepsStarted = !!fmt.steps[0]?.started_at;
  const current = stepsStarted ? null : (skills.find((sk) => attempt.sections.some((s) => s.skill === sk && !s.locked && !serverLocked.includes(s.section_code))) ?? null);
  const next = current ? (skills[skills.indexOf(current) + 1] ?? null) : null;
  const phaseData = React.useMemo(() => (current ? phaseAttempt(attempt, current) : null), [attempt, current]);

  const phase = React.useMemo<AttemptPhase | null>(() => {
    if (!current) return null;
    const onFinish = async () => {
      const nextCode = next ? attempt.sections.find((s) => s.skill === next)?.section_code : null;
      if (nextCode) await switchSkill(attempt.id, nextCode);
      else await startSwStep(attempt.id, fmt.steps[0]!.key);
      await qc.invalidateQueries({ queryKey: queryKeys.attempt(attempt.id), exact: true });
    };
    return {
      onFinish,
      submitLabel: t(`ielts.finish.${current}`),
      dialog: { title: t(`ielts.finishTitle.${current}`), desc: t(`ielts.finishDesc.${current}`), confirm: t(`ielts.finishConfirm.${current}`), working: t('ielts.finishing'), timeUpDesc: t(`ielts.timeUpDesc.${current}`) },
    };
  }, [attempt.id, attempt.sections, current, fmt.steps, next, qc, t]);

  if (!current || !phaseData || !phase) return <SwExamRunner attempt={attempt} />;
  return (
    <div data-testid="ielts-full-phase" data-skill={current} className="contents">
      <AttemptRunner key={current} attempt={phaseData} saver={saver} closed={closed} serverLocked={serverLocked} phase={phase} />
    </div>
  );
}
