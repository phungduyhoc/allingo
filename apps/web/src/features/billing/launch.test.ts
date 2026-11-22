// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import type { PublicFlags } from '@/lib/flags';
import { FlagsProvider } from '@/features/flags/flags-provider';
import { SellingOnly, useLaunchAccess } from './launch';

// next-intl/navigation (Link theo locale) cần router của Next – thay bằng <a> trong test
vi.mock('@/i18n/navigation', () => ({ Link: (p: Record<string, unknown>) => React.createElement('a', p) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENDS = '2027-11-30T23:59:59+07:00';
const flagsOf = (on: boolean): PublicFlags => ({ flags: { 'ff.billing.launch_access': on }, ttlSec: 30, evaluatedAt: null, launchAccessEndsAt: on ? ENDS : null });

function Probe({ ent }: { ent?: { launch_ends_at: string | null } }) {
  const l = useLaunchAccess(ent);
  return React.createElement(
    'div',
    null,
    React.createElement('span', { id: 'active' }, String(l.active)),
    React.createElement('span', { id: 'label' }, l.endsLabel ?? ''),
    React.createElement(SellingOnly, { fallback: React.createElement('span', { id: 'free' }, 'free'), children: React.createElement('a', { id: 'buy' }, 'buy') }),
  );
}

const text = (id: string) => document.getElementById(id)?.textContent ?? null;

describe('useLaunchAccess / SellingOnly (v1.2 – R1)', () => {
  let root: Root;
  let container: HTMLElement;
  let qc: QueryClient;

  const render = async (initial: PublicFlags, locale = 'vi', ent?: { launch_ends_at: string | null }) => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      const tree = React.createElement(QueryClientProvider, { client: qc, children: React.createElement(FlagsProvider, { initial, children: React.createElement(Probe, { ent }) }) });
      root.render(React.createElement(NextIntlClientProvider, { locale, messages: { errors: { feature_disabled: 'x' } }, children: tree }));
    });
  };

  beforeEach(() => {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // FlagsProvider làm mới cờ ở nền – trả lại đúng bản đầu (không đổi trạng thái giữa test)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    qc.clear();
    vi.unstubAllGlobals();
  });

  it('năm ra mắt bật → ẩn lời mời mua, ngày theo ngôn ngữ', async () => {
    await render(flagsOf(true));
    expect(text('active')).toBe('true');
    expect(text('label')).toBe('30 tháng 11, 2027');
    expect(text('free')).toBe('free');
    expect(document.getElementById('buy')).toBeNull();
  });

  it('năm ra mắt tắt → bán hàng như cũ', async () => {
    await render(flagsOf(false), 'en');
    expect(text('active')).toBe('false');
    expect(document.getElementById('buy')).not.toBeNull();
    expect(document.getElementById('free')).toBeNull();
  });

  it('entitlements có `launch_ends_at` → mốc của người dùng (định dạng en)', async () => {
    await render(flagsOf(true), 'en', { launch_ends_at: '2027-12-31T23:59:59+07:00' });
    expect(text('label')).toBe('31 December 2027');
  });
});
