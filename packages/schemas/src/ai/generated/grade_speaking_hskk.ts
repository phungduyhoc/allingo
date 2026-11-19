// ⚠️ Sinh tự động bởi scripts/gen-ai.ts từ docs/spec/allingo-prompts.yaml (grade_speaking_hskk). Không sửa tay.
import { z } from "zod"

export const gradeSpeakingHskkOutputSchema = z.object({ "question_type": z.enum(["hskk_repeat","hskk_listen_answer","hskk_answer_question","hskk_describe_picture"]), "score": z.number().int().gte(0).lte(10), "max_score": z.union([z.literal(4), z.literal(10)]), "dimension_notes": z.record(z.string(), z.string().max(200)).describe("completeness, relevance, organisation, grammar, vocabulary, pronunciation_tones, fluency (chỉ các chiều áp dụng)"), "rationale": z.string().max(800), "errors": z.array(z.object({ "quote": z.string().max(120), "occurrence": z.number().int().gte(1), "type": z.string(), "correction": z.string().max(200), "explanation": z.string().max(240).optional() })).max(10), "improved_response": z.string().max(1000), "improved_response_pinyin": z.string().max(2400), "confidence": z.enum(["low","normal","high"]) }).strict()
export type GradeSpeakingHskkOutput = z.infer<typeof gradeSpeakingHskkOutputSchema>

