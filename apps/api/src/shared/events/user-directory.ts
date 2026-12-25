import { Injectable } from '@nestjs/common';

/** Thông tin liên hệ tối thiểu của người dùng (không ghi log) */
export interface UserContact {
  id: string;
  displayName: string;
  email: string | null;
  locale: string;
  isGuest: boolean;
  status: string;
  createdAt: Date;
}

export type UserContactResolver = (userId: string) => Promise<UserContact | null>;
export type UserContactsResolver = (userIds: string[]) => Promise<UserContact[]>;
/** v1.2 – R1: id đã xác minh (OTP email/điện thoại hoặc OAuth có email – UsersService.isVerified) trong danh sách */
export type VerifiedUsersResolver = (userIds: string[]) => Promise<Set<string>>;

/**
 * Danh bạ người dùng đảo phụ thuộc (S8, cùng mẫu PersonalDataRegistry/ExamModeService): iam đăng ký resolver lúc khởi động để
 * module tầng 1 khác (billing – thông tin người mua mặc định trên hoá đơn) đọc tên/email mà không import iam (iam đã import
 * billing) và không truy vấn bảng iam.users.
 */
@Injectable()
export class UserDirectory {
  private resolver: UserContactResolver | null = null;
  private bulk: UserContactsResolver | null = null;
  private verified: VerifiedUsersResolver | null = null;

  register(resolver: UserContactResolver, bulk?: UserContactsResolver, verified?: VerifiedUsersResolver): void {
    this.resolver = resolver;
    this.bulk = bulk ?? null;
    this.verified = verified ?? null;
  }

  /** v1.2 – R1: tập id đã xác minh; chưa đăng ký resolver (ngữ cảnh không có iam) → rỗng (coi như chưa xác minh) */
  async verifiedIds(userIds: string[]): Promise<Set<string>> {
    if (!userIds.length || !this.verified) return new Set();
    return this.verified(userIds);
  }

  async contact(userId: string): Promise<UserContact | null> {
    return this.resolver ? this.resolver(userId) : null;
  }

  /** Nhiều người dùng một lần (job theo lô) */
  async contacts(userIds: string[]): Promise<UserContact[]> {
    if (!userIds.length) return [];
    if (this.bulk) return this.bulk(userIds);
    const out = await Promise.all(userIds.map((id) => this.contact(id)));
    return out.filter((c): c is UserContact => !!c);
  }
}
