import { LedgerEntry, NewLedgerEntry } from "../../domain/LedgerEntry";

export const LEDGER_REPOSITORY = Symbol("LedgerRepository");

/** Sổ giao dịch: chỉ ghi thêm, không sửa hay xoá dòng cũ. */
export interface LedgerRepository {
  append(entry: NewLedgerEntry): Promise<void>;

  /** Tổng tiền RÚT (chỉ WITHDRAW, không tính chuyển tiền) của ví từ thời điểm `since`. */
  sumWithdrawnSince(walletId: string, since: Date): Promise<number>;

  /** Lịch sử của một ví, mới nhất đứng đầu. */
  listByWallet(walletId: string): Promise<LedgerEntry[]>;
}
