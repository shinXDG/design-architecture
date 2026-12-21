// Một dòng trong sổ giao dịch của ví (bảng transactions).
// Đặt tên LedgerEntry để không nhầm với "transaction" của database.

export type LedgerEntryType =
  | "DEPOSIT"
  | "WITHDRAW"
  | "TRANSFER_OUT"
  | "TRANSFER_FEE"
  | "TRANSFER_IN";

/** Dữ liệu để ghi một dòng mới. */
export interface NewLedgerEntry {
  walletId: string;
  type: LedgerEntryType;
  amount: number;
  balanceAfter: number;
  transferId?: string; // chỉ có ở hai dòng của cùng một lần chuyển tiền
}

/** Một dòng đã lưu, đọc ra cho màn lịch sử. */
export interface LedgerEntry extends NewLedgerEntry {
  createdAt: Date;
}
