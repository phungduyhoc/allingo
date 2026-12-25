import type { NotificationTemplateCode } from '@allingo/schemas';
import type { TemplateDef } from './templates.js';

/** Mã mẫu B2B (Đợt 3) – thuộc NOTIFICATION_TEMPLATE_CODES chung */
type B2bTemplateCode = Extract<NotificationTemplateCode, 'b2b.org_invite' | 'b2b.assignment_new' | 'b2b.quote_sent' | 'b2b.quote_paid'>;

/**
 * Đợt 3 – mẫu B2B. `b2b.org_invite`: email gửi thẳng tới địa chỉ được mời (MailerService – có thể chưa có tài khoản; token chỉ có
 * trong email/liên kết, DB lưu băm) + in-app nếu email đã có tài khoản. `b2b.assignment_new`: in-app + push cho học viên của lớp.
 */
export const B2B_TEMPLATES: Record<B2bTemplateCode, TemplateDef> = {
  'b2b.org_invite': {
    code: 'b2b.org_invite',
    category: 'system',
    channels: ['email', 'inapp'],
    transactional: true,
    quietHours: 'ignore',
    url: '/org-invites/{{token}}',
    locales: {
      vi: {
        subject: 'Lời mời tham gia {{org_name}} trên Allingo',
        html: '<h1>Bạn được mời tham gia {{org_name}}</h1><p>{{#if inviter}}{{inviter}} mời bạn{{else}}Bạn được mời{{/if}} tham gia tổ chức <strong>{{org_name}}</strong> trên Allingo{{#if class_name}}, lớp <strong>{{class_name}}</strong>{{/if}}.</p><p>Khi chấp nhận, giáo viên và quản trị viên của tổ chức sẽ xem được tiến độ học, bài được giao và điểm ước tính của bạn trong tổ chức.</p><p><a class="btn" href="{{link}}">Xem và chấp nhận lời mời</a></p><p>Lời mời có hạn tới {{date expires_at}}. Không biết tổ chức này? Bỏ qua email – lời mời sẽ tự hết hạn.</p>',
        text: 'Bạn được mời tham gia {{org_name}} trên Allingo{{#if class_name}} (lớp {{class_name}}){{/if}}.\nKhi chấp nhận, giáo viên và quản trị viên của tổ chức xem được tiến độ học, bài được giao và điểm ước tính của bạn.\nChấp nhận: {{link}}\nHạn tới {{date expires_at}}. Không biết tổ chức này? Bỏ qua email.',
        push: { title: 'Lời mời tham gia tổ chức', body: '{{org_name}} mời bạn tham gia trên Allingo.' },
        inapp: { title: 'Lời mời tham gia {{org_name}}', body: 'Mở lời mời để xem và chấp nhận.' },
      },
      en: {
        subject: 'Invitation to join {{org_name}} on Allingo',
        html: '<h1>You are invited to join {{org_name}}</h1><p>{{#if inviter}}{{inviter}} invited you{{else}}You are invited{{/if}} to join <strong>{{org_name}}</strong> on Allingo{{#if class_name}}, class <strong>{{class_name}}</strong>{{/if}}.</p><p>Once you accept, the organisation\'s teachers and admins can see your study progress, assigned work and estimated scores within the organisation.</p><p><a class="btn" href="{{link}}">View and accept</a></p><p>The invitation is valid until {{date expires_at}}. Don\'t recognise this organisation? Just ignore this email.</p>',
        text: 'You are invited to join {{org_name}} on Allingo{{#if class_name}} (class {{class_name}}){{/if}}.\nOnce you accept, the organisation\'s teachers and admins can see your progress, assigned work and estimated scores.\nAccept: {{link}}\nValid until {{date expires_at}}. Don\'t recognise this organisation? Ignore this email.',
        push: { title: 'Organisation invitation', body: '{{org_name}} invited you to join on Allingo.' },
        inapp: { title: 'Invitation to join {{org_name}}', body: 'Open the invitation to review and accept.' },
      },
    },
  },
  'b2b.assignment_new': {
    code: 'b2b.assignment_new',
    category: 'learning',
    channels: ['inapp', 'push'],
    transactional: false,
    quietHours: 'defer',
    url: '/assignments',
    locales: {
      vi: {
        subject: 'Bài mới được giao: {{title}}',
        html: '<h1>Bài mới được giao</h1><p>Lớp <strong>{{class_name}}</strong> vừa giao bài <strong>{{title}}</strong>{{#if due_at}}, hạn {{date due_at}}{{/if}}.</p><p><a class="btn" href="{{link}}">Xem bài được giao</a></p>',
        text: 'Lớp {{class_name}} vừa giao bài {{title}}{{#if due_at}}, hạn {{date due_at}}{{/if}}.\n{{link}}',
        push: { title: 'Bài mới được giao', body: '{{class_name}}: {{title}}' },
        inapp: { title: 'Bài mới: {{title}}', body: 'Lớp {{class_name}}{{#if due_at}} – hạn {{date due_at}}{{/if}}' },
      },
      en: {
        subject: 'New assignment: {{title}}',
        html: '<h1>New assignment</h1><p>Class <strong>{{class_name}}</strong> assigned <strong>{{title}}</strong>{{#if due_at}}, due {{date due_at}}{{/if}}.</p><p><a class="btn" href="{{link}}">See your assignments</a></p>',
        text: 'Class {{class_name}} assigned {{title}}{{#if due_at}}, due {{date due_at}}{{/if}}.\n{{link}}',
        push: { title: 'New assignment', body: '{{class_name}}: {{title}}' },
        inapp: { title: 'New assignment: {{title}}', body: 'Class {{class_name}}{{#if due_at}} – due {{date due_at}}{{/if}}' },
      },
    },
  },
  // Đợt 6 (S204): báo giá ghế cho quản trị tổ chức – email + in-app
  'b2b.quote_sent': {
    code: 'b2b.quote_sent',
    category: 'billing',
    channels: ['email', 'inapp'],
    transactional: true,
    quietHours: 'ignore',
    url: '/org/{{org_id}}?tab=billing&quote={{quote_id}}',
    locales: {
      vi: {
        subject: '{{#if renewal}}Báo giá gia hạn ghế{{else}}Báo giá ghế học viên{{/if}} {{number}} – {{org_name}}',
        html: '<h1>{{#if renewal}}Báo giá gia hạn ghế học viên{{else}}Báo giá ghế học viên{{/if}}</h1><p>Allingo gửi báo giá <strong>{{number}}</strong> cho <strong>{{org_name}}</strong>: tổng <strong>{{vnd total}}</strong>, hiệu lực tới {{date valid_until}}.</p>{{#if renewal}}<p>Ghế hiện tại sắp hết hạn – chấp thuận và thanh toán trước hạn để học viên không bị gián đoạn.</p>{{/if}}<p><a class="btn" href="{{link}}">Xem và chấp thuận báo giá</a></p>',
        text: 'Allingo gửi báo giá {{number}} cho {{org_name}}: tổng {{vnd total}}, hiệu lực tới {{date valid_until}}.\nXem và chấp thuận: {{link}}',
        push: { title: 'Báo giá ghế mới', body: '{{org_name}}: báo giá {{number}}.' },
        inapp: { title: '{{#if renewal}}Báo giá gia hạn ghế{{else}}Báo giá ghế mới{{/if}} {{number}}', body: 'Tổng {{vnd total}} – hiệu lực tới {{date valid_until}}.' },
      },
      en: {
        subject: '{{#if renewal}}Seat renewal quote{{else}}Learner seat quote{{/if}} {{number}} – {{org_name}}',
        html: '<h1>{{#if renewal}}Learner seat renewal quote{{else}}Learner seat quote{{/if}}</h1><p>Allingo sent quote <strong>{{number}}</strong> to <strong>{{org_name}}</strong>: total <strong>{{vnd total}}</strong>, valid until {{date valid_until}}.</p>{{#if renewal}}<p>Your current seats expire soon – accept and pay before then so learners are not interrupted.</p>{{/if}}<p><a class="btn" href="{{link}}">Review and accept the quote</a></p>',
        text: 'Allingo sent quote {{number}} to {{org_name}}: total {{vnd total}}, valid until {{date valid_until}}.\nReview and accept: {{link}}',
        push: { title: 'New seat quote', body: '{{org_name}}: quote {{number}}.' },
        inapp: { title: '{{#if renewal}}Seat renewal quote{{else}}New seat quote{{/if}} {{number}}', body: 'Total {{vnd total}} – valid until {{date valid_until}}.' },
      },
    },
  },
  'b2b.quote_paid': {
    code: 'b2b.quote_paid',
    category: 'billing',
    channels: ['email', 'inapp'],
    transactional: true,
    quietHours: 'ignore',
    url: '/org/{{org_id}}?tab=billing&quote={{quote_id}}',
    locales: {
      vi: {
        subject: 'Đã nhận thanh toán báo giá {{number}} – {{seats}} ghế hiệu lực',
        html: '<h1>Ghế học viên đã được kích hoạt</h1><p>Allingo đã nhận thanh toán cho báo giá <strong>{{number}}</strong> của <strong>{{org_name}}</strong>. <strong>{{seats}}</strong> ghế có hiệu lực tới {{date valid_to}}. Hoá đơn điện tử sẽ được gửi tới email nhận hoá đơn.</p><p><a class="btn" href="{{link}}">Quản lý học viên</a></p>',
        text: 'Allingo đã nhận thanh toán báo giá {{number}} của {{org_name}}: {{seats}} ghế hiệu lực tới {{date valid_to}}. Hoá đơn điện tử gửi tới email nhận hoá đơn.\n{{link}}',
        push: { title: 'Ghế học viên đã kích hoạt', body: '{{seats}} ghế hiệu lực tới {{date valid_to}}.' },
        inapp: { title: 'Đã nhận thanh toán {{number}}', body: '{{seats}} ghế hiệu lực tới {{date valid_to}}.' },
      },
      en: {
        subject: 'Payment received for quote {{number}} – {{seats}} seats active',
        html: '<h1>Learner seats are active</h1><p>Allingo received payment for quote <strong>{{number}}</strong> of <strong>{{org_name}}</strong>. <strong>{{seats}}</strong> seats are valid until {{date valid_to}}. The e-invoice will be sent to your invoice email.</p><p><a class="btn" href="{{link}}">Manage learners</a></p>',
        text: 'Allingo received payment for quote {{number}} of {{org_name}}: {{seats}} seats valid until {{date valid_to}}. The e-invoice will be sent to your invoice email.\n{{link}}',
        push: { title: 'Learner seats active', body: '{{seats}} seats valid until {{date valid_to}}.' },
        inapp: { title: 'Payment received for {{number}}', body: '{{seats}} seats valid until {{date valid_to}}.' },
      },
    },
  },
};
