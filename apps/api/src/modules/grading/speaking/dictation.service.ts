import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { diffDictation, dictationUnitOf, programDef, unitCount, type DictationCheckInput, type DictationItem, type DictationItemsQuery, type DictationResult, type DictationUnit, type ProgramCode } from '@allingo/schemas';
import { NotFound, ValidationFailed } from '../../../shared/http/errors.js';
import { CatalogQueryService, type LoadedQuestion } from '../../catalog/index.js';

/** Độ dài hợp lý của một câu chép chính tả: tiếng Anh 3–30 từ; tiếng Nhật/Trung (D8) 4–40 chữ */
const LENGTH: Record<DictationUnit, { min: number; max: number }> = { word: { min: 3, max: 30 }, char: { min: 4, max: 40 } };

interface Segment {
  start_ms: number;
  end_ms: number;
  /** Văn bản thường */
  text: string;
  /** D8: bản chú âm `{漢字|かな}` (transcript JLPT) – chấm nhận cả chữ Hán lẫn cách đọc */
  ruby: string | null;
  speaker: string | null;
}

/** Đơn vị + số đơn vị của đoạn: có chữ Hán/kana → đếm chữ (`unitCount`), còn lại đếm từ theo khoảng trắng như C6 */
function measure(text: string): { unit: DictationUnit; count: number } {
  const unit = dictationUnitOf(text);
  return { unit, count: unit === 'char' ? unitCount(text) : text.split(/\s+/).filter(Boolean).length };
}

/**
 * C6 – chép chính tả từ audio Listening ĐÃ PHÁT HÀNH (không tạo nội dung mới): mỗi câu = một đoạn có mốc thời gian trong transcript
 * của audio (seed:media/TTS ghi mốc). Không AI, không credit/quota (luyện nghe miễn phí). Đáp án đọc lại ở server lúc chấm – client
 * chỉ gửi `item_id = <question_version_id>:<chỉ số đoạn>` và bài gõ; so khớp bằng `diffDictation` (@allingo/schemas): tiếng Anh
 * từng từ, tiếng Nhật/Trung từng chữ (D8 – nhóm chú âm của transcript nhận chữ Hán hoặc kana). Bản chú âm không trả trước khi chấm.
 */
@Injectable()
export class DictationService {
  constructor(private readonly catalog: CatalogQueryService) {}

  private listeningSections(program: string, only?: string): string[] {
    return (programDef(program)?.sections ?? []).filter((s) => s.skill === 'listening' && (!only || s.code === only)).map((s) => s.code);
  }

  /** Đoạn có mốc của audio câu hỏi (audio riêng của câu hoặc audio passage) */
  private async segmentsOf(questions: LoadedQuestion[]): Promise<Map<string, { assetId: string; segments: Segment[] }>> {
    const tr = await this.catalog.transcripts(questions);
    const out = new Map<string, { assetId: string; segments: Segment[] }>();
    for (const q of questions) {
      const t = tr.get(q.question_id);
      if (!t?.asset_id || !t.segments?.length) continue;
      const segs = t.segments
        .filter((s): s is typeof s & { start_ms: number; end_ms: number } => typeof s.start_ms === 'number' && typeof s.end_ms === 'number' && s.end_ms > s.start_ms && !!s.text)
        .map((s): Segment => ({ start_ms: s.start_ms, end_ms: s.end_ms, text: s.text, ruby: s.ruby ?? null, speaker: s.speaker ?? null }));
      if (segs.length) out.set(q.question_version_id, { assetId: t.asset_id, segments: segs });
    }
    return out;
  }

  async items(program: ProgramCode, q: DictationItemsQuery): Promise<{ data: DictationItem[] }> {
    const sections = this.listeningSections(program, q.section);
    if (!sections.length) return { data: [] };
    const bank = await this.catalog.publishedBank(program, sections);
    const loaded = [...(await this.catalog.loadByVersionIds(bank.map((b) => b.question_version_id))).values()];
    const segs = await this.segmentsOf(loaded);
    const seenAsset = new Set<string>();
    const candidates: Array<{ q: LoadedQuestion; assetId: string; index: number; seg: Segment }> = [];
    for (const qq of loaded) {
      const s = segs.get(qq.question_version_id);
      if (!s || seenAsset.has(s.assetId)) continue;
      seenAsset.add(s.assetId);
      s.segments.forEach((seg, index) => {
        const { unit, count } = measure(seg.text);
        if (count >= LENGTH[unit].min && count <= LENGTH[unit].max) candidates.push({ q: qq, assetId: s.assetId, index, seg });
      });
    }
    // Trộn ngẫu nhiên rồi lấy `limit` câu
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
    }
    const picked = candidates.slice(0, q.limit);
    const urls = await this.catalog.mediaUrls([...new Set(picked.map((p) => p.assetId))]);
    return {
      data: picked
        .filter((p) => !!urls.get(p.assetId)?.url)
        .map((p) => {
          const { unit, count } = measure(p.seg.text);
          return { id: `${p.q.question_version_id}:${p.index}`, program, section_code: p.q.section_code, audio_url: urls.get(p.assetId)!.url, expires_at: urls.get(p.assetId)!.expires_at, start_ms: p.seg.start_ms, end_ms: p.seg.end_ms, word_count: count, unit, speaker: p.seg.speaker };
        }),
    };
  }

  async check(input: DictationCheckInput): Promise<DictationResult> {
    const [versionId, idx] = input.item_id.split(':');
    const index = Number(idx);
    const q = (await this.catalog.loadByVersionIds([versionId!])).get(versionId!);
    if (!q || !this.listeningSections(q.program_code).includes(q.section_code)) throw new NotFound('dictation_item', input.item_id);
    // Chỉ câu đang phát hành (phiên bản hiện hành)
    const [current] = await this.catalog.loadPublishedByQuestionIds(q.program_code, [q.question_id]);
    if (!current || current.question_version_id !== q.question_version_id) throw new NotFound('dictation_item', input.item_id);
    const seg = (await this.segmentsOf([q])).get(q.question_version_id)?.segments[index];
    if (!seg) throw new NotFound('dictation_item', input.item_id);
    if (!input.text.trim()) throw new ValidationFailed({ reason: 'empty_text', issues: [{ path: 'text', message: 'Type what you hear' }] });
    // D8: chấm theo bản chú âm của transcript (nếu có) – nhóm {漢字|かな} nhận cả chữ Hán lẫn cách đọc; đáp án hiển thị là văn bản thường
    return { item_id: input.item_id, reference_text: seg.text, ...diffDictation(seg.ruby ?? seg.text, input.text, { unit: measure(seg.text).unit }) };
  }
}
