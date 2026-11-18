import * as React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAudioPlayer } from 'expo-audio';
import { useTranslations } from 'use-intl';
import type { QuestionPublic } from '@allingo/schemas';
import { Body, Button, colors } from './ui';

interface McqOption {
  key: string;
  text?: string | null;
}

/** Nội dung câu chọn một đáp án (TOEIC Part 1–7, IELTS/JLPT/HSK mcq_single) – dạng khác mở trên web */
export function mcqOf(q: QuestionPublic): { stem: string; options: McqOption[] } | null {
  const c = q.content as { type?: string; stem?: string | null; options?: McqOption[] };
  if (c.type !== 'mcq_single' || !Array.isArray(c.options)) return null;
  return { stem: (c.stem ?? '').replace(/\{([^|}]+)\|[^}]+\}/g, '$1'), options: c.options };
}

function AudioButton({ url }: { url: string }) {
  const t = useTranslations('mobile.attempt');
  const player = useAudioPlayer({ uri: url });
  return <Button variant="outline" label={t('play')} onPress={() => player.play()} />;
}

/**
 * Một câu mcq_single: âm thanh (nếu có), đoạn văn, đề, lựa chọn (radio – đọc được bằng TalkBack/VoiceOver), phản hồi đúng/sai ở
 * chế độ luyện tập (feedback của PUT answers).
 */
export function QuestionView({
  q,
  selected,
  feedback,
  onSelect,
}: {
  q: QuestionPublic;
  selected: string | null;
  feedback: { is_correct: boolean | null; correct_answer?: unknown } | null;
  onSelect: (key: string) => void;
}) {
  const t = useTranslations('mobile.attempt');
  const mcq = mcqOf(q);
  const audio = q.media.find((m) => m.kind === 'audio');
  const passage = (q.passage as { body?: string | null } | null | undefined)?.body;
  if (!mcq) return <Body muted>{t('unsupported')}</Body>;
  const correctKey =
    feedback && typeof (feedback.correct_answer as { selected?: string } | undefined)?.selected === 'string'
      ? (feedback.correct_answer as { selected: string }).selected
      : null;
  return (
    <View style={s.wrap}>
      {audio ? <AudioButton url={audio.url} /> : null}
      {passage ? <Body muted>{passage}</Body> : null}
      {mcq.stem ? <Body style={{ fontWeight: '600' }}>{mcq.stem}</Body> : null}
      <View accessibilityRole="radiogroup" style={s.options}>
        {mcq.options.map((o) => {
          const active = selected === o.key;
          const state = feedback && active ? (feedback.is_correct ? 'ok' : 'bad') : correctKey === o.key ? 'ok' : null;
          return (
            <Pressable
              key={o.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={`${o.key}. ${o.text ?? ''}`}
              testID={`option-${o.key}`}
              onPress={() => onSelect(o.key)}
              style={[s.option, active ? s.active : null, state === 'ok' ? s.ok : state === 'bad' ? s.bad : null]}
            >
              <Text style={s.key}>{o.key}</Text>
              <Text style={s.text}>{o.text ?? ''}</Text>
            </Pressable>
          );
        })}
      </View>
      {feedback && selected ? (
        <Body style={{ color: feedback.is_correct ? colors.success : colors.danger }}>
          {feedback.is_correct ? t('correct') : t('wrong')}
        </Body>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 12 },
  options: { gap: 8 },
  option: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    backgroundColor: colors.card,
  },
  active: { borderColor: colors.navy, borderWidth: 2 },
  ok: { backgroundColor: '#ECFDF5', borderColor: colors.success },
  bad: { backgroundColor: '#FEF2F2', borderColor: colors.danger },
  key: { fontWeight: '700', color: colors.navy, width: 20 },
  text: { flex: 1, fontSize: 15, color: colors.text },
});
