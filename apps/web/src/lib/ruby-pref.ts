'use client';

import * as React from 'react';

/**
 * Đợt 4 – tuỳ chọn hiện/ẩn chú âm (furigana/pinyin) của người học: lưu localStorage (theo trình duyệt), áp bằng thuộc tính
 * `data-ruby` trên `<html>` để CSS ẩn `<rt>` mà không dựng lại nội dung đề. Mặc định hiện. Mọi truy cập storage bọc try/catch.
 */
export const RUBY_PREF_KEY = 'allingo.ruby';

const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return window.localStorage.getItem(RUBY_PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

function apply(on: boolean) {
  if (typeof document !== 'undefined') document.documentElement.dataset.ruby = on ? 'on' : 'off';
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Áp tuỳ chọn đã lưu lên `<html>` (gọi một lần khi màn có chú âm mở) */
export function applyStoredRubyPref(): void {
  if (typeof window !== 'undefined') apply(read());
}

export function setRubyPref(on: boolean): void {
  apply(on);
  try {
    window.localStorage.setItem(RUBY_PREF_KEY, on ? 'on' : 'off');
  } catch {
    /* chế độ riêng tư / bị chặn – chỉ áp cho phiên hiện tại */
  }
  for (const l of listeners) l();
}

export function useRubyPref(): [boolean, (on: boolean) => void] {
  const on = React.useSyncExternalStore(subscribe, read, () => true);
  React.useEffect(() => apply(on), [on]);
  return [on, setRubyPref];
}
