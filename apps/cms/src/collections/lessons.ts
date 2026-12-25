import type { CollectionConfig } from 'payload';
import { isAdmin, isLoggedIn } from '../lib/access';
import { PROGRAM_OPTIONS } from '../lib/reference';

/** Bài học (đơn giản cho Sprint 0) – đồng bộ sang catalog.lessons ở Sprint 1 */
export const Lessons: CollectionConfig = {
  slug: 'lessons',
  labels: { singular: { vi: 'Bài học', en: 'Lesson' }, plural: { vi: 'Bài học', en: 'Lessons' } },
  admin: { useAsTitle: 'code', group: { vi: 'Nội dung', en: 'Content' }, defaultColumns: ['code', 'program', 'kind', 'status', 'updatedAt'] },
  access: { read: isLoggedIn, create: isLoggedIn, update: isLoggedIn, delete: isAdmin },
  fields: [
    {
      type: 'row',
      fields: [
        { name: 'code', type: 'text', required: true, unique: true, label: { vi: 'Mã bài', en: 'Code' } },
        { name: 'program', type: 'select', required: true, defaultValue: 'toeic', options: [...PROGRAM_OPTIONS], label: { vi: 'Chương trình', en: 'Program' } },
        {
          name: 'kind',
          type: 'select',
          required: true,
          defaultValue: 'lesson',
          options: [
            { label: { vi: 'Bài học', en: 'Lesson' }, value: 'lesson' },
            { label: { vi: 'Ngữ pháp', en: 'Grammar' }, value: 'grammar' },
            { label: { vi: 'Phát âm', en: 'Pronunciation' }, value: 'pronunciation' },
            { label: { vi: 'Chiến lược', en: 'Strategy' }, value: 'strategy' },
          ],
          label: { vi: 'Loại', en: 'Kind' },
        },
      ],
    },
    {
      name: 'title',
      type: 'group',
      label: { vi: 'Tiêu đề', en: 'Title' },
      fields: [
        { name: 'vi', type: 'text', required: true, label: 'Tiếng Việt' },
        { name: 'en', type: 'text', label: 'English' },
      ],
    },
    {
      name: 'summary',
      type: 'group',
      label: { vi: 'Tóm tắt', en: 'Summary' },
      fields: [
        { name: 'vi', type: 'textarea', label: 'Tiếng Việt' },
        { name: 'en', type: 'textarea', label: 'English' },
      ],
    },
    {
      type: 'row',
      fields: [
        { name: 'estMinutes', type: 'number', min: 1, defaultValue: 10, label: { vi: 'Thời lượng ước tính (phút)', en: 'Estimated minutes' } },
        { name: 'isFree', type: 'checkbox', defaultValue: false, label: { vi: 'Miễn phí', en: 'Free' } },
      ],
    },
    {
      name: 'steps',
      type: 'array',
      label: { vi: 'Các bước', en: 'Steps' },
      fields: [
        {
          name: 'type',
          type: 'select',
          required: true,
          defaultValue: 'teach',
          // Đợt 1: loại bước theo spec (Lesson.steps[].step_type); `text` giữ cho dữ liệu cũ – API hiển thị là teach
          options: [
            { label: { vi: 'Giảng (markdown {vi,en})', en: 'Teach' }, value: 'teach' },
            { label: { vi: 'Kiểm tra nhanh ({question} tự chấm)', en: 'Check' }, value: 'check' },
            { label: { vi: 'Luyện tập ({question_keys})', en: 'Practice' }, value: 'practice' },
            { label: { vi: 'Luyện nhanh ({question_keys})', en: 'Drill' }, value: 'drill' },
            { label: { vi: 'Bài viết/nói chấm AI', en: 'AI grade' }, value: 'ai_grade' },
            { label: { vi: 'Văn bản (cũ – như Giảng)', en: 'Text (legacy)' }, value: 'text' },
          ],
        },
        {
          name: 'content',
          type: 'json',
          required: true,
          label: { vi: 'Nội dung bước (JSON)', en: 'Step content (JSON)' },
          admin: { description: { vi: 'Giảng: {vi, en} markdown. Kiểm tra: {question: <câu mcq/điền từ có answer_key + explanation>}. Luyện tập: {question_keys: [...]}.', en: 'Teach: {vi, en} markdown. Check: {question: <auto-gradable question with answer_key + explanation>}. Practice: {question_keys: [...]}.' } },
        },
      ],
    },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'draft',
      options: [
        { label: { vi: 'Nháp', en: 'Draft' }, value: 'draft' },
        { label: { vi: 'Đã phát hành', en: 'Published' }, value: 'published' },
        { label: { vi: 'Ngừng dùng', en: 'Retired' }, value: 'retired' },
      ],
      label: { vi: 'Trạng thái', en: 'Status' },
      admin: { position: 'sidebar' },
    },
  ],
};
