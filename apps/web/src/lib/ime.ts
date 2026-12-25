/**
 * D8 – phím Enter "gửi" an toàn với bộ gõ IME (tiếng Nhật/Trung): KHÔNG gửi khi đang ghép chữ (`isComposing`; Safari báo
 * `keyCode = 229` cho chính phím Enter chốt chữ) hoặc khi giữ Shift (xuống dòng).
 */
export interface EnterKeyEventLike {
  key: string;
  shiftKey: boolean;
  nativeEvent: { isComposing?: boolean; keyCode?: number };
}

export function isSubmitEnter(e: EnterKeyEventLike): boolean {
  return e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229;
}
