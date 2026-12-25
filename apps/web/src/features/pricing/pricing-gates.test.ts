import { describe, expect, it } from 'vitest';
import { messages } from '@allingo/i18n';
import { GATE_KEYS } from '@allingo/schemas/product/entitlements';

/** Bảng so sánh gói (pricing-client) in nhãn `pricing.gates.<gate>` cho mọi quyền – thêm gate mới phải thêm nhãn vi/en. */
describe('nhãn quyền gói trên bảng giá', () => {
  it('mọi GATE_KEYS có nhãn pricing.gates ở vi và en', () => {
    for (const locale of ['vi', 'en'] as const) {
      const gates = (messages[locale] as { pricing: { gates: Record<string, string> } }).pricing.gates;
      const missing = GATE_KEYS.filter((k) => !gates[k]);
      expect(missing, locale).toEqual([]);
    }
  });
});
