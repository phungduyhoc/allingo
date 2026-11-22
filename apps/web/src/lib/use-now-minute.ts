'use client';

import * as React from 'react';

const subscribeMinute = (cb: () => void) => {
  const id = window.setInterval(cb, 30_000);
  return () => window.clearInterval(id);
};
const nowMinute = () => Math.floor(Date.now() / 60_000) * 60_000;

/** Thời điểm hiện tại làm tròn phút (không gọi Date.now() trong render; server/lần vẽ đầu trả 0) */
export function useNowMinute(): number {
  return React.useSyncExternalStore(subscribeMinute, nowMinute, () => 0);
}
