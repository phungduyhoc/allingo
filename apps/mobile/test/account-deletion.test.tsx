import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { IntlProvider } from 'use-intl';
import { messages } from '@allingo/i18n';
import { DeleteAccountButton, DeletionFailedError, deleteAccountFlow, formatDueDate } from '../src/account-deletion';

const DUE = '2026-11-25T07:05:00.000Z';

const wrap = (ui: React.ReactElement) =>
  render(
    <IntlProvider locale="vi" messages={messages.vi} timeZone="Asia/Ho_Chi_Minh">
      {ui}
    </IntlProvider>,
  );

describe('v1.2 – R4: xoá tài khoản trong app (DELETE /me)', () => {
  it('thứ tự: huỷ push (phiên còn hiệu lực) → DELETE /me → xoá phiên trên máy; 202 trả due_at', async () => {
    const calls: string[] = [];
    const r = await deleteAccountFlow({
      unregisterPush: async () => void calls.push('push'),
      requestDeletion: async () => {
        calls.push('delete');
        return { status: 202, body: { status: 'scheduled', due_at: DUE, request_id: 'r1' } };
      },
      clearSession: async () => void calls.push('clear'),
    });
    expect(calls).toEqual(['push', 'delete', 'clear']);
    expect(r).toEqual({ dueAt: DUE });
  });

  it('409 (đã có yêu cầu) → coi như đã lên lịch, lấy due_at trong details; lỗi push không chặn', async () => {
    const clear = jest.fn(async () => undefined);
    const r = await deleteAccountFlow({
      unregisterPush: async () => {
        throw new Error('offline');
      },
      requestDeletion: async () => ({ status: 409, body: { error: { code: 'conflict', details: { request_id: 'r1', due_at: DUE } } } }),
      clearSession: clear,
    });
    expect(r).toEqual({ dueAt: DUE });
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('lỗi máy chủ / mạng → ném lỗi, KHÔNG xoá phiên trên máy (thử lại được)', async () => {
    const clear = jest.fn(async () => undefined);
    await expect(
      deleteAccountFlow({ unregisterPush: async () => undefined, requestDeletion: async () => ({ status: 500, body: null }), clearSession: clear }),
    ).rejects.toBeInstanceOf(DeletionFailedError);
    await expect(
      deleteAccountFlow({
        unregisterPush: async () => undefined,
        requestDeletion: async () => {
          throw new TypeError('Network request failed');
        },
        clearSession: clear,
      }),
    ).rejects.toThrow('Network request failed');
    expect(clear).not.toHaveBeenCalled();
  });

  it('formatDueDate: giờ Việt Nam theo ngôn ngữ; ISO hỏng → null', () => {
    expect(formatDueDate(DUE, 'en')).toContain('25 November 2026');
    expect(formatDueDate(DUE, 'en')).toContain('14:05');
    expect(formatDueDate('nope', 'vi')).toBeNull();
    expect(formatDueDate(null, 'vi')).toBeNull();
  });

  it('nút "Xoá tài khoản": hộp xác nhận nêu 72 giờ, nút phá huỷ gọi onDelete; Huỷ thì không', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const onDelete = jest.fn(async () => undefined);
    await wrap(<DeleteAccountButton onDelete={onDelete} />);
    await fireEvent.press(screen.getByTestId('delete-account'));
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, body, buttons] = alert.mock.calls[0]!;
    expect(title).toBe('Xoá tài khoản?');
    expect(body).toContain('72 giờ');
    const destructive = buttons!.find((b) => b.style === 'destructive')!;
    const cancel = buttons!.find((b) => b.style === 'cancel')!;
    expect(cancel.onPress).toBeUndefined();
    expect(onDelete).not.toHaveBeenCalled();
    await act(async () => {
      destructive.onPress!();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(onDelete).toHaveBeenCalledTimes(1);
    alert.mockRestore();
  });

  it('onDelete lỗi → thông báo không gửi được yêu cầu', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await wrap(<DeleteAccountButton onDelete={async () => Promise.reject(new Error('x'))} />);
    await fireEvent.press(screen.getByTestId('delete-account'));
    await act(async () => {
      alert.mock.calls[0]![2]!.find((b) => b.style === 'destructive')!.onPress!();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(alert).toHaveBeenLastCalledWith('Xoá tài khoản?', 'Không gửi được yêu cầu xoá. Kiểm tra mạng rồi thử lại.');
    alert.mockRestore();
  });
});
