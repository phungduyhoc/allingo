import type { SrsCard } from '@allingo/schemas';

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);

/** Mặt trước/sau của thẻ từ payload (vocab: headword/IPA/nghĩa/ví dụ; error/grammar: tóm tắt) – nghĩa tiếng Việt cho vi, còn lại en */
export function cardFaces(c: Pick<SrsCard, 'payload'>, locale: string): { front: string; back: string[] } {
  const p = c.payload;
  const meanings = Array.isArray(p.meanings_local)
    ? (p.meanings_local as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const meaning =
    (locale !== 'vi' ? str(p.meaning_en) : null) ??
    (meanings.length ? meanings.join('; ') : str(p.meaning_local)) ??
    str(p.meaning_en);
  const front = str(p.headword) ?? str(p.front) ?? str(p.title) ?? str(p.stem) ?? '—';
  return {
    front,
    back: [str(p.ipa_us) ?? str(p.ipa), meaning, str(p.example), str(p.back), str(p.answer)].filter(
      (x): x is string => !!x,
    ),
  };
}
