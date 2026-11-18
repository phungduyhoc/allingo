// ⚠️ Sinh tự động bởi scripts/gen-ai.ts từ docs/spec/allingo-prompts.yaml (realtime_tutor). Không sửa tay.
import { z } from "zod"

export const realtimeTutorOutputSchema = z.object({}).catchall(z.any()).describe("Không dùng – phiên realtime trả âm thanh, không có structured output")
export type RealtimeTutorOutput = z.infer<typeof realtimeTutorOutputSchema>

