/* eslint-disable no-console -- seed CLI in cảnh báo ra stdout như các seed demo khác */
import { and, eq, isNotNull } from 'drizzle-orm';
import type { Db } from '../../src/client.js';
import { billingPlans, billingSubscriptions, learnAssignments } from '../../drizzle/schema/index.js';

/**
 * Đợt 3 – B2B demo: tổ chức "Trung tâm Ngoại ngữ ABC (demo)" có 30 seat (gói `b2b_seat`, 365 ngày) và 2 bài giao cho lớp
 * "TOEIC 650+ Khoá 1" (đề mini Part 5 + bài học Part 5). Idempotent: chỉ thêm khi chưa có.
 * Không cấp quyền theo seat cho learner_free@allingo.dev (thành viên lớp trong seed) – tài khoản này giữ đúng gói Free để các
 * kiểm thử hạn mức Free không đổi (A341); học viên mời qua API mới được quyền Pro theo seat.
 */
export async function seedB2bDemo(db: Db, ctx: { orgId: string; classId: string; teacherId: string; part5SetId: string; lessonId: string }): Promise<void> {
  const [plan] = await db.select({ id: billingPlans.id }).from(billingPlans).where(eq(billingPlans.code, 'b2b_seat')).limit(1);
  if (plan) {
    const [sub] = await db
      .select({ id: billingSubscriptions.id })
      .from(billingSubscriptions)
      .where(and(eq(billingSubscriptions.orgId, ctx.orgId), eq(billingSubscriptions.planId, plan.id), isNotNull(billingSubscriptions.seats)))
      .limit(1);
    if (!sub) {
      await db.insert(billingSubscriptions).values({ orgId: ctx.orgId, userId: null, planId: plan.id, programCode: null, status: 'active', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 365 * 86_400_000), seats: 30 });
    }
  } else {
    console.warn('[seed:demo] thiếu gói b2b_seat – chạy `pnpm db:seed --set core` trước để có seat demo');
  }
  const existing = await db.select({ id: learnAssignments.id }).from(learnAssignments).where(eq(learnAssignments.classId, ctx.classId)).limit(1);
  if (existing.length) return;
  const due = new Date(Date.now() + 7 * 86_400_000);
  await db.insert(learnAssignments).values([
    { orgId: ctx.orgId, classId: ctx.classId, createdBy: ctx.teacherId, title: 'Luyện Part 5 – tuần 1', taskType: 'part_drill', refType: 'test_set', refId: ctx.part5SetId, dueAt: due },
    { orgId: ctx.orgId, classId: ctx.classId, createdBy: ctx.teacherId, title: 'Ôn ngữ pháp Part 5', taskType: 'lesson', refType: 'lesson', refId: ctx.lessonId, dueAt: null },
  ]);
}
