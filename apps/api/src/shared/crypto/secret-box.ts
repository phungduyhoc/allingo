import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/** Độ dài tag AES-256-GCM cố định 16 byte (128 bit) */
const GCM_TAG_BYTES = 16;

/**
 * Mã hoá bí mật lưu DB bằng AES-256-GCM (khoá 32 byte dẫn xuất sha256 từ chuỗi cấu hình). Định dạng `v1.<iv>.<tag>.<ct>`
 * (base64url) – dùng cho secret TOTP (S12) và token OAuth của tích hợp bên ngoài (Đợt 5). Không bao giờ log bản rõ.
 */
export class SecretBox {
  private readonly key: Buffer;

  constructor(keyMaterial: string) {
    this.key = createHash('sha256').update(keyMaterial).digest();
  }

  encrypt(plaintext: Buffer | string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv, { authTagLength: GCM_TAG_BYTES });
    const ct = Buffer.concat([c.update(typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : plaintext), c.final()]);
    return `v1.${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${ct.toString('base64url')}`;
  }

  decrypt(enc: string): Buffer {
    const [v, iv, tag, ct] = enc.split('.');
    if (v !== 'v1' || !iv || !tag || !ct) throw new Error('invalid secret envelope');
    const tagBuf = Buffer.from(tag, 'base64url');
    // Chỉ nhận tag đủ 16 byte – tag ngắn hơn làm yếu xác thực GCM (Semgrep gcm-no-tag-length)
    if (tagBuf.length !== GCM_TAG_BYTES) throw new Error('invalid secret envelope');
    const d = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url'), { authTagLength: GCM_TAG_BYTES });
    d.setAuthTag(tagBuf);
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]);
  }

  decryptText(enc: string): string {
    return this.decrypt(enc).toString('utf8');
  }
}
