import { Controller, Get, Inject, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { policiesSchema, type PolicyDocument } from '@allingo/schemas';
import { ENV, type Env } from '../../../config/env.js';
import { Public } from '../../../shared/auth/auth.guard.js';
import { ApiZod } from '../../../shared/http/zod.js';

/** Ghi chú kèm văn bản khi đang ở trạng thái bản nháp (SPEC-ISSUES S131 – chờ luật sư rà soát) */
const DRAFT_NOTE = 'Bản nháp – nội dung chờ luật sư rà soát (SPEC-ISSUES S131).';

/**
 * Danh mục văn bản pháp lý có phiên bản (S12): terms/privacy theo POLICY_VERSION (đã ghi đồng ý khi đăng ký), chính sách hoàn
 * tiền (`refund_policy` – loại đồng ý mới), đồng ý xử lý giọng nói (`voice_consent` → loại `voice_processing`).
 * Nội dung hiển thị nằm ở web (`web_path`); API chỉ phục vụ phiên bản + trạng thái.
 * v1.2 – R1 (ADR-0055): trạng thái theo env `LEGAL_DOCS_STATUS` – `published` (mặc định bản 1.0: bản chính thức, không ghi chú) |
 * `draft_pending_legal_review` (web hiện nhãn bản nháp + ghi chú). Thiếu env (test gọi trực tiếp) → `published`.
 */
export function policyCatalog(env: Pick<Env, 'POLICY_VERSION' | 'REFUND_POLICY_VERSION' | 'VOICE_CONSENT_VERSION'> & Partial<Pick<Env, 'LEGAL_DOCS_STATUS'>>) {
  const status = env.LEGAL_DOCS_STATUS ?? 'published';
  const note = status === 'draft_pending_legal_review' ? DRAFT_NOTE : null;
  const row = (type: PolicyDocument, version: string, consent: string | null, requires: boolean, vi: string, en: string, path: string) => ({
    type,
    version,
    effective_date: effectiveDate(version),
    consent_type: consent,
    requires_consent: requires,
    status,
    title: { vi, en },
    web_path: path,
    note,
  });
  return [
    row('terms', env.POLICY_VERSION, 'terms', true, 'Điều khoản sử dụng', 'Terms of Service', '/legal/terms'),
    row('privacy', env.POLICY_VERSION, 'privacy', true, 'Chính sách quyền riêng tư', 'Privacy Policy', '/legal/privacy'),
    row('refund_policy', env.REFUND_POLICY_VERSION, 'refund_policy', false, 'Chính sách hoàn tiền', 'Refund Policy', '/legal/refund'),
    row('voice_consent', env.VOICE_CONSENT_VERSION, 'voice_processing', true, 'Đồng ý xử lý dữ liệu giọng nói', 'Voice Data Processing Consent', '/legal/voice-consent'),
  ];
}

/** "2026-11" → "2026-11-01"; "2026-11-15" giữ nguyên */
function effectiveDate(version: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(version)) return version;
  if (/^\d{4}-\d{2}$/.test(version)) return `${version}-01`;
  return version;
}

@ApiTags('Me')
@Controller('legal')
export class LegalController {
  constructor(@Inject(ENV) private readonly env: Env) {}

  @Public()
  @Get('policies')
  @ApiZod({ responses: { 200: policiesSchema } })
  list(@Res({ passthrough: true }) reply: FastifyReply) {
    void reply.header('cache-control', 'public, max-age=300');
    return { data: policyCatalog(this.env) };
  }
}
