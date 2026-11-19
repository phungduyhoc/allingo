/**
 * Bảng ánh xạ TÍNH NĂNG → entitlement / quota / credit (Sprint 7, CLAUDE.md §5.7) – nguồn duy nhất dùng chung API và web.
 *
 * - API: `FeatureGateService` (apps/api/src/modules/billing) đọc bảng này cho MỌI endpoint tiêu quota/credit; không còn
 *   hard-code feature_code rải rác trong module nghiệp vụ.
 * - Web: đọc cùng bảng (qua `@allingo/schemas`, gói này được bundle vào đó) + `GET /me/entitlements` để hiển thị khoá/mở,
 *   nhưng SERVER quyết định.
 * - Bảng này KHÔNG chứa số lượng (giới hạn nằm ở `billing.quotas`, giá ở `billing.prices`, credit/tác vụ ở
 *   `ai.model_routes.credits_cost`) – chỉ nói "tính năng X cần quyền gì, tiêu quota nào, tính credit theo tác vụ AI nào".
 *
 * Tệp thuần TypeScript, không import gói khác (được `@allingo/schemas` bundle → không kéo dependency ESLint của
 * `@allingo/config` vào image production). Mã feature phải trùng `FEATURE_CODES` của `@allingo/schemas/product`
 * (test `packages/schemas/test/entitlements.test.ts` kiểm tra).
 */

/** feature_code dùng trong billing.entitlements / billing.quotas / billing.plans.features */
export type GateFeatureCode =
  | 'full_test'
  | 'mini_test'
  | 'part_drill'
  | 'ai_explain'
  | 'ai_tutor'
  | 'ai_tutor_thread_turns'
  | 'ai_diagnose'
  | 'grade_writing'
  | 'grade_speaking'
  | 'dictionary_ai'
  | 'shadowing'
  | 'study_plan'
  | 'srs_new_cards'
  | 'streak_freeze'
  | 'phrasing_fix'
  | 'video_translate'
  | 'voice_minutes';

/** Mã tác vụ AI tính credit (ai.prompt_templates.code / ai.model_routes.task_code) */
export type GateCreditTask =
  | 'explain_mcq'
  | 'tutor_chat'
  | 'diagnose_rl'
  | 'segment_translate'
  | 'grade_writing_ielts'
  | 'grade_writing_toeic'
  | 'grade_writing_hsk'
  | 'grade_speaking_ielts'
  | 'grade_speaking_toeic'
  | 'grade_speaking_jlpt'
  | 'grade_speaking_hskk'
  | 'plan_adjust'
  | 'upgrade_phrasing';

export interface FeatureGate {
  /** Quyền phải có (Free lấy từ `plans.features` của gói `free`, Pro từ `billing.v_active_entitlements`); null = ai cũng dùng được */
  readonly entitlement: GateFeatureCode | null;
  /** Quota tiêu mỗi lần dùng (`billing.quotas` theo plan_kind; không có dòng = không giới hạn); null = không tiêu quota */
  readonly quota: GateFeatureCode | null;
  /** Quota theo phạm vi tài nguyên (đếm ở bảng nghiệp vụ, không ở Redis) – vd lượt/thread gia sư (A72) */
  readonly scopedQuota?: GateFeatureCode;
  /** Tác vụ AI tính credit (AiGateway trừ trong cùng transaction với ai_tasks) */
  readonly creditTask?: GateCreditTask;
  /** Nội dung đánh dấu miễn phí (`catalog.test_sets.is_free`) bỏ qua kiểm tra quyền – VẪN tiêu quota */
  readonly freeContentBypassesEntitlement?: boolean;
  /** Endpoint áp dụng (tài liệu – test ma trận kiểm tra mọi gate đều có ít nhất một endpoint) */
  readonly endpoints: readonly string[];
  /** Mô tả ngắn (tiếng Việt, tài liệu kỹ thuật – không hiển thị cho người dùng cuối) */
  readonly note: string;
}

export const FEATURE_GATES = {
  full_test: {
    entitlement: 'full_test',
    quota: 'full_test',
    freeContentBypassesEntitlement: true,
    endpoints: ['POST /attempts (test_sets.kind = full)', 'GET /programs/{program}/test-sets (locked)'],
    note: 'Đề thi thử đầy đủ – Free 2 đề/tháng (seed), Pro không giới hạn',
  },
  mini_test: {
    entitlement: 'mini_test',
    quota: 'mini_test',
    freeContentBypassesEntitlement: true,
    endpoints: ['POST /attempts (test_sets.kind = mini | diagnostic | topic_pack)', 'GET /programs/{program}/test-sets (locked)'],
    note: 'Đề mini / chẩn đoán – Free 3/ngày',
  },
  part_drill: {
    entitlement: 'part_drill',
    quota: 'part_drill',
    freeContentBypassesEntitlement: true,
    endpoints: ['POST /attempts (section_id | test_sets.kind = part_drill)', 'GET /practice/questions'],
    note: 'Luyện theo Part / drill – Free 5/ngày',
  },
  ai_explain: {
    entitlement: 'ai_explain',
    quota: 'ai_explain',
    creditTask: 'explain_mcq',
    endpoints: ['POST /ai/explain'],
    note: 'Giải thích AI từng câu – quota ngày + credit (cache hit không tính)',
  },
  ai_tutor: {
    entitlement: 'ai_tutor',
    quota: 'ai_tutor',
    scopedQuota: 'ai_tutor_thread_turns',
    creditTask: 'tutor_chat',
    endpoints: ['POST /ai/threads/{threadId}/messages'],
    note: 'Gia sư AI – quota ngày + lượt/thread + credit',
  },
  ai_diagnose: {
    entitlement: 'ai_diagnose',
    quota: 'ai_diagnose',
    creditTask: 'diagnose_rl',
    endpoints: ['POST /attempts/{attemptId}/diagnosis'],
    note: 'Chẩn đoán AI sau bài – chỉ Pro',
  },
  dictionary_ai: {
    entitlement: 'dictionary_ai',
    quota: 'dictionary_ai',
    creditTask: 'segment_translate',
    endpoints: ['GET /dictionary/lookup (ai=auto|always, cần dịch AI)'],
    note: 'Dịch AI khi từ điển không có – Free 30/ngày',
  },
  srs_new_cards: {
    entitlement: null,
    quota: 'srs_new_cards',
    endpoints: ['GET /me/srs/due (giới hạn thẻ mới/ngày trong phiên)', 'POST /me/srs/review (lần ôn đầu của thẻ new tiêu 1 lượt)'],
    note: 'Thẻ mới được HỌC mỗi ngày – Free 10/ngày, Pro 30/ngày (không cần quyền riêng). S10: thêm thẻ / thêm cả bộ không tiêu quota (A153)',
  },
  grade_writing: {
    entitlement: 'grade_writing',
    quota: 'grade_writing',
    creditTask: 'grade_writing_ielts',
    endpoints: ['POST /submissions (kind = writing)', 'POST /submissions/{submissionId}/redo'],
    note: 'Chấm Writing AI (C4) – chỉ Pro; credit theo tác vụ: grade_writing_ielts (route) hoặc grade_writing_toeic (40/8 câu = 5 mỗi câu – WRITING_TASKS.credits), trừ khi chấm xong',
  },
  phrasing_fix: {
    entitlement: 'grade_writing',
    quota: 'phrasing_fix',
    creditTask: 'upgrade_phrasing',
    endpoints: ['POST /grading-results/{resultId}/phrasing-fixes'],
    note: 'Upgrade your phrasing (C4) – người học tự sửa lỗi trong bài đã chấm; cần quyền chấm Writing, quota ngày (Pro 50) + credit upgrade_phrasing',
  },
  grade_speaking: {
    entitlement: 'grade_speaking',
    quota: 'grade_speaking',
    creditTask: 'grade_speaking_ielts',
    endpoints: ['POST /submissions (kind = speaking)', 'POST /submissions/{submissionId}/redo (speaking)'],
    note: 'Chấm Speaking AI (C5) – chỉ Pro; STT + đánh giá phát âm (SpeechProvider) rồi grade_speaking_ielts (route) hoặc grade_speaking_toeic (80/11 câu = 7 mỗi câu – SPEAKING_TASKS.credits); D8: luyện nói JLPT grade_speaking_jlpt (đọc to 3, còn lại 5 – SPEAKING_TASKS.credits, quyền/quota grade_speaking theo chương trình jlpt, thêm cờ ff.grading.speaking_cjk); D8: HSKK grade_speaking_hskk (nhắc lại/nghe trả lời 2, trả lời câu hỏi/nhìn tranh 7 – luyện lẻ và đề đầy đủ HSKK theo bước, quyền grade_speaking của hsk, cờ ff.grading.speaking_cjk), trừ khi chấm xong',
  },
  shadowing: {
    entitlement: 'shadowing',
    quota: 'shadowing',
    endpoints: ['POST /shadowing/score', 'POST /pronunciation/score'],
    note: 'Shadowing & chấm phát âm theo từ/âm vị (C6) – chỉ Pro; không dùng AI sinh văn bản nên không tính credit (chi phí Azure Speech)',
  },
  study_plan: {
    entitlement: 'study_plan',
    quota: null,
    endpoints: ['POST /me/plan', 'POST /me/plan/regenerate', 'GET /me/plan (Free: chỉ tuần hiện tại)', 'POST /me/plan/checkin'],
    note: 'Lộ trình thích ứng (S9) – Free & Pro; Free chỉ xem tuần hiện tại, full test 1 lần/4 tuần (Pro 2 tuần)',
  },
  plan_adjust: {
    entitlement: 'study_plan',
    quota: null,
    creditTask: 'plan_adjust',
    endpoints: ['POST /me/plan/adjust (câu lệnh tự nhiên)'],
    note: 'Chỉnh lịch bằng ngôn ngữ tự nhiên (AI plan_adjust) – tính credit; điều chỉnh sau check-in tuần là tác vụ hệ thống, không tính credit (A137)',
  },
  streak_freeze: {
    entitlement: 'streak_freeze',
    quota: null,
    endpoints: ['learning: tự dùng "đóng băng" khi lỡ 1 ngày (attempt.graded / hoạt động học) – GET /me/stats.streak.freeze_available'],
    note: 'Đóng băng chuỗi ngày học – chỉ Pro, tối đa 1 lần / 7 ngày (A139)',
  },
  video_translate: {
    entitlement: null,
    quota: 'video_translate',
    creditTask: 'segment_translate',
    endpoints: ['POST /videos/{videoId}/translate'],
    note: 'Đợt 1 – dịch phụ đề video shadowing YouTube (bản dịch lưu theo câu, dùng chung) – Free 3/ngày, Pro 30/ngày; video đã có bản dịch ngôn ngữ đó không tiêu lượt',
  },
  voice_realtime: {
    entitlement: null,
    quota: 'voice_minutes',
    endpoints: ['POST /ai/realtime/token', 'POST /ai/realtime/sessions/{sessionId}/end', 'POST /webhooks/livekit'],
    note: 'Đợt 5 – hội thoại giọng nói thời gian thực: cấp token cần còn ≥ 1 phút; phút tiêu khi phiên kết thúc (làm tròn lên, ≤ max_seconds) – Free 5/tháng, Pro 60/tháng (A371)',
  },
  notes: {
    entitlement: null,
    quota: null,
    endpoints: ['POST /notes', 'PUT /notes', 'PATCH /notes/{noteId}'],
    note: 'Ghi chú – không chặn theo gói (A86, SPEC-ISSUES S60)',
  },
} as const satisfies Record<string, FeatureGate>;

export type GateKey = keyof typeof FEATURE_GATES;
export const GATE_KEYS = Object.keys(FEATURE_GATES) as GateKey[];

/** Gate theo loại đề (`catalog.test_sets.kind`) – dùng chung POST /attempts và cờ `locked` của danh sách đề */
export function gateForTestSetKind(kind: string): 'full_test' | 'mini_test' | 'part_drill' {
  if (kind === 'full') return 'full_test';
  if (kind === 'part_drill') return 'part_drill';
  return 'mini_test';
}

/** Kết quả đánh giá gate (thuần – test ma trận plan × feature) */
export type GateDecision =
  | { allowed: true; reason: 'ok' }
  | { allowed: false; reason: 'upgrade_required'; status: 403; code: 'forbidden' }
  | { allowed: false; reason: 'quota_exceeded'; status: 429; code: 'quota_exceeded' };

/**
 * Quyết định cho phép/không (không có tác dụng phụ):
 *  1) cần entitlement mà không có (trừ nội dung miễn phí khi gate cho phép) → 403 `forbidden` `{feature, upgrade: true}`
 *  2) quota có giới hạn và `used + amount > limit` → 429 `quota_exceeded` `{quota: QuotaExceededDetails}`
 * Thiếu credit (402 `insufficient_credits`) do AiGateway quyết định khi trừ credit.
 */
export function evaluateGate(
  gate: FeatureGate,
  input: { features: ReadonlySet<string>; quota?: { limit: number | null; used: number } | null; amount?: number; contentIsFree?: boolean },
): GateDecision {
  const bypass = !!input.contentIsFree && !!gate.freeContentBypassesEntitlement;
  if (gate.entitlement && !bypass && !input.features.has(gate.entitlement)) return { allowed: false, reason: 'upgrade_required', status: 403, code: 'forbidden' };
  const q = input.quota;
  if (gate.quota && q && q.limit !== null && q.used + (input.amount ?? 1) > q.limit) return { allowed: false, reason: 'quota_exceeded', status: 429, code: 'quota_exceeded' };
  return { allowed: true, reason: 'ok' };
}

/**
 * Hợp đồng lỗi gating cho client (envelope `{ error: { code, message, details } }`):
 *  - 403 `forbidden` + `details = { feature, program, gate, upgrade: true }` → hiện CTA nâng cấp
 *  - 429 `quota_exceeded` + `details.quota = { feature, period, limit, used, remaining: 0, resets_at }` → "hết lượt, reset lúc…"
 *  - 402 `insufficient_credits` + `details = { required, balance }` → mua gói credit
 */
export const GATING_ERROR_CONTRACT = {
  upgrade_required: { status: 403, code: 'forbidden' },
  quota_exceeded: { status: 429, code: 'quota_exceeded' },
  insufficient_credits: { status: 402, code: 'insufficient_credits' },
} as const;
