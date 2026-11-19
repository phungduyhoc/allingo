// ⚠️ Sinh tự động bởi scripts/gen-ai.ts từ docs/spec/allingo-prompts.yaml (grade_speaking_jlpt). Không sửa tay.
import { z } from "zod"

export const gradeSpeakingJlptOutputSchema = z.object({ "question_type": z.enum(["jlpt_read_aloud","jlpt_self_intro","jlpt_situational","jlpt_retell"]), "score": z.number().int().gte(0).lte(5), "max_score": z.literal(5), "dimension_notes": z.record(z.string(), z.string().max(200)).describe("pronunciation, fluency, grammar, vocabulary, register, content (chỉ các chiều áp dụng)"), "rationale": z.string().max(800), "errors": z.array(z.object({ "quote": z.string().max(120), "occurrence": z.number().int().gte(1), "type": z.string(), "correction": z.string().max(200), "explanation": z.string().max(240).optional() })).max(10), "improved_response": z.string().max(1200), "improved_response_ruby": z.string().max(2400), "confidence": z.enum(["low","normal","high"]) }).strict()
export type GradeSpeakingJlptOutput = z.infer<typeof gradeSpeakingJlptOutputSchema>

