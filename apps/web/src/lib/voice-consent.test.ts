import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@allingo/api-client';
import { consentRequiredOf, registerVoiceConsentHandler, resetVoiceConsentCache, withVoiceConsent } from './voice-consent';

const consentError = () => new ApiError(403, { error: { code: 'consent_required', message: 'x', details: { consent: 'voice_processing', version: '2026-11', document: 'voice_consent' } } });

describe('Đợt 1 (S180) – voice-consent', () => {
  afterEach(() => resetVoiceConsentCache());

  it('consentRequiredOf: chỉ lỗi consent_required của voice_processing', () => {
    expect(consentRequiredOf(consentError())).toEqual({ version: '2026-11' });
    expect(consentRequiredOf(new ApiError(403, { error: { code: 'forbidden', message: 'x' } }))).toBeNull();
    expect(consentRequiredOf(new Error('x'))).toBeNull();
  });

  it('withVoiceConsent: 403 consent_required → hỏi (phiên bản từ lỗi) → đồng ý thì thử lại một lần', async () => {
    const ask = vi.fn().mockResolvedValue(true);
    const off = registerVoiceConsentHandler(ask);
    const fn = vi.fn().mockRejectedValueOnce(consentError()).mockResolvedValueOnce('ok');
    await expect(withVoiceConsent(fn)).resolves.toBe('ok');
    expect(ask).toHaveBeenCalledWith({ version: '2026-11' });
    expect(fn).toHaveBeenCalledTimes(2);
    off();
  });

  it('withVoiceConsent: từ chối → ném lại lỗi gốc; lỗi khác không hỏi', async () => {
    const ask = vi.fn().mockResolvedValue(false);
    const off = registerVoiceConsentHandler(ask);
    const err = consentError();
    await expect(withVoiceConsent(() => Promise.reject(err))).rejects.toBe(err);
    const other = new Error('boom');
    await expect(withVoiceConsent(() => Promise.reject(other))).rejects.toBe(other);
    expect(ask).toHaveBeenCalledTimes(1);
    off();
  });
});
