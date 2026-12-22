import { InsufficientFunds, InvalidAmount, InvalidEmail, InvalidOwner } from "./error";

const MAX_AMOUNT_PER_TRANSACTION = 50_000_000; // tối đa 50 triệu mỗi lần nạp/rút

/** Số tiền hợp lệ: số nguyên VND dương, tối đa 50 triệu một lần. */
export function assertValidAmount(amount: number): void {
  if (
    !Number.isInteger(amount) ||
    amount <= 0 ||
    amount > MAX_AMOUNT_PER_TRANSACTION
  )
    throw new InvalidAmount();
}

/** Tên chủ ví: bỏ khoảng trắng hai đầu, không được rỗng. Trả về tên đã chuẩn hoá. */
export function normalizeOwner(owner: string): string {
  const trimmed = owner.trim();
  if (!trimmed) throw new InvalidOwner();
  return trimmed;
}

/**
 * Dạng x@y.z: mỗi phần có ít nhất một ký tự, không chứa khoảng trắng hay thêm '@'.
 * Cố ý đơn giản: chỉ chặn lỗi gõ rõ ràng. Email có thật hay không thì chỉ gửi thử mới biết.
 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Email của ví: bỏ khoảng trắng hai đầu, phải có dạng x@y.z. Trả về email đã chuẩn hoá. */
export function normalizeEmail(email: string): string {
  const trimmed = email.trim();
  if (!EMAIL_PATTERN.test(trimmed)) throw new InvalidEmail();
  return trimmed;
}

export class Wallet {
  constructor(
    public readonly id: string,
    public readonly owner: string,
    public readonly balance: number,
  ) {}

  deposit(amount: number): Wallet {
    assertValidAmount(amount);
    return new Wallet(this.id, this.owner, this.balance + amount);
  }

  withdraw(amount: number): Wallet {
    assertValidAmount(amount);
    if (this.balance < amount) throw new InsufficientFunds();
    return new Wallet(this.id, this.owner, this.balance - amount);
  }

  /**
   * Trừ tiền chuyển đi kèm phí: người gửi chịu phí nên phải đủ cho cả amount + fee.
   * Giới hạn 50 triệu áp cho số tiền chuyển, không áp cho tổng amount + fee
   * (chuyển đúng 50 triệu vẫn hợp lệ dù tổng bị trừ là 50.050.000).
   */
  transferOut(amount: number, fee: number): Wallet {
    assertValidAmount(amount);
    if (this.balance < amount + fee) throw new InsufficientFunds();
    return new Wallet(this.id, this.owner, this.balance - amount - fee);
  }
}
