import { sql } from 'drizzle-orm';
import type { Db } from '@allingo/db';
import type { QuestionSearchDoc } from './question-doc.js';
import { likeEscape, PG_RANK_TIERS, pgRegexEscape } from './ranking.js';
import type { QuestionSearchFilter, SearchHit, SearchProvider } from './search-provider.js';

/** Hằng số bậc điểm nhúng thẳng (không phải tham số – tránh `$n` kiểu unknown trong CASE cộng với real) */
const tier = (k: keyof typeof PG_RANK_TIERS) => sql.raw(PG_RANK_TIERS[k].toFixed(1));

/**
 * Tìm kiếm bằng PostgreSQL trực tiếp trên catalog (bản hiện hành của câu đã phát hành): ILIKE + pg_trgm word_similarity.
 * Không cần chỉ mục riêng nên upsert/remove là no-op. Dùng ở dev/test và làm dự phòng khi Meilisearch không sẵn sàng.
 */
export class PgSearchProvider implements SearchProvider {
  readonly name = 'pg' as const;
  constructor(private readonly db: Db) {}

  healthy(): Promise<boolean> {
    return Promise.resolve(true);
  }
  upsertQuestions(_docs: QuestionSearchDoc[]): Promise<void> {
    return Promise.resolve();
  }
  removeQuestions(_ids: string[]): Promise<void> {
    return Promise.resolve();
  }
  resetQuestions(): Promise<void> {
    return Promise.resolve();
  }

  /**
   * Đợt 6 (S140): xếp theo bậc (PG_RANK_TIERS) + độ giống trigram, cùng điểm → câu phát hành mới hơn trước.
   * Trước đây mọi câu chứa chuỗi đều điểm 1 rồi xếp theo id (ngẫu nhiên) → "train" đứng trước "rain" khi tìm "rain".
   */
  async searchQuestions(q: string, filter: QuestionSearchFilter, limit: number): Promise<SearchHit[]> {
    const query = q.trim();
    const like = `%${likeEscape(query)}%`;
    const word = `\\m${pgRegexEscape(query)}\\M`;
    const rows = await this.db.execute<{ id: string; score: number }>(sql`
      with c as (
        select q.id,
               coalesce(v.content ->> 'stem', '') as stem,
               -- Chỉ chữ của lựa chọn (chuỗi hoặc {text}) – không khớp nhầm khoá JSON ("id", "label"…)
               coalesce((select string_agg(coalesce(o ->> 'text', o #>> '{}'), ' ')
                         from jsonb_array_elements(case when jsonb_typeof(v.content -> 'options') = 'array' then v.content -> 'options' else '[]'::jsonb end) o), '') as options,
               coalesce(p.body, '') as passage,
               coalesce(nullif(v.metadata ->> 'published_at', '')::timestamptz, q.updated_at) as published_at
        from catalog.questions q
        join catalog.question_versions v on v.id = q.current_version_id
        join catalog.sections s on s.id = q.section_id
        left join catalog.topics t on t.id = q.topic_id
        left join catalog.passages p on p.id = q.passage_id
        where q.status = 'published'
          and q.program_code = ${filter.program}
          ${filter.section_code ? sql`and s.code = ${filter.section_code}` : sql``}
          ${filter.question_type ? sql`and q.question_type_code = ${filter.question_type}` : sql``}
          ${filter.topic ? sql`and t.code = ${filter.topic}` : sql``}
      )
      select id,
             (case when stem ~* ${word} then ${tier('stemWord')}
                   when stem ilike ${like} then ${tier('stemSubstring')}
                   when options ilike ${like} then ${tier('options')}
                   when passage ilike ${like} then ${tier('passage')}
                   else 0 end) + word_similarity(${query}, stem) as score,
             published_at
      from c
      where stem ilike ${like} or options ilike ${like} or passage ilike ${like} or ${query} <% stem
      order by score desc, published_at desc nulls last, id
      limit ${limit}`);
    return rows.map((r) => ({ id: r.id, score: Number(r.score) }));
  }
}
