import { describe, expect, it } from 'vitest';
import { assignmentInputSchema, classReportCsv, maskEmail, organizationPatchSchema, orgStaffInviteSchema, type ClassReport } from './b2b';

const ID = '3f2b8c1e-1d2a-4b3c-8d4e-123456789abc';

describe('Đợt 3 – B2B schema & hàm thuần', () => {
  it('maskEmail chỉ giữ ký tự đầu + tên miền', () => {
    expect(maskEmail('nguyen.van.a@school.example')).toBe('n***@school.example');
    expect(maskEmail('x@y.vn')).toBe('x***@y.vn');
  });

  it('bài giao: ref_type phải khớp task_type; hạn có múi giờ', () => {
    expect(assignmentInputSchema.safeParse({ title: 'Part 5', task_type: 'part_drill', ref_type: 'test_set', ref_id: ID }).success).toBe(true);
    expect(assignmentInputSchema.safeParse({ title: 'Viết', task_type: 'writing', ref_type: 'question', ref_id: ID, due_at: '2026-11-24T23:59:00+07:00' }).success).toBe(true);
    expect(assignmentInputSchema.safeParse({ title: 'Sai', task_type: 'lesson', ref_type: 'test_set', ref_id: ID }).success).toBe(false);
    expect(assignmentInputSchema.safeParse({ title: 'Sai hạn', task_type: 'lesson', ref_type: 'lesson', ref_id: ID, due_at: '2026-11-24' }).success).toBe(false);
  });

  it('mời nhân sự: email chuẩn hoá, vai trò chỉ teacher/org_admin; sửa tổ chức phải có ít nhất một trường', () => {
    expect(orgStaffInviteSchema.safeParse({ emails: ['a@b.vn'], role: 'learner' }).success).toBe(false);
    expect(orgStaffInviteSchema.safeParse({ emails: ['khong-phai-email'], role: 'teacher' }).success).toBe(false);
    expect(organizationPatchSchema.safeParse({}).success).toBe(false);
  });

  it('CSV báo cáo lớp: BOM UTF-8, CRLF, bọc giá trị có dấu phẩy/ngoặc kép, null → rỗng', () => {
    const r: ClassReport = {
      class: { id: ID, name: 'TOEIC sáng', program: 'toeic' },
      from: '2026-11-01',
      to: '2026-11-17',
      summary: { learners: 2, assignments: 3, avg_completion: 50, avg_scaled: 640, active_learners: 1 },
      learners: [
        { user_id: ID, display_name: 'Lê "Bé", An', assignments_done: 3, assignments_total: 3, completion_rate: 100, latest_scaled: 640, attempts: 4, study_minutes: 95, last_active_at: '2026-11-16T10:00:00.000Z' },
        { user_id: ID, display_name: null, assignments_done: 0, assignments_total: 3, completion_rate: 0, latest_scaled: null, attempts: 0, study_minutes: 0, last_active_at: null },
      ],
    };
    const csv = classReportCsv(r);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe('user_id,display_name,assignments_done,assignments_total,completion_rate,latest_scaled,attempts,study_minutes,last_active_at');
    expect(lines[1]).toBe(`${ID},"Lê ""Bé"", An",3,3,100,640,4,95,2026-11-16T10:00:00.000Z`);
    expect(lines[2]).toBe(`${ID},,0,3,0,,0,0,`);
    expect(lines[3]).toBe('');
    expect(csv).not.toContain('@');
  });
});
