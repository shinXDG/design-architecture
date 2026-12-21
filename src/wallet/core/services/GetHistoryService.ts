import { WalletNotFound } from "../domain/error";
import { LedgerEntry } from "../domain/LedgerEntry";
import { GetHistoryQuery } from "../ports/in/GetHistoryQuery";
import { LedgerRepository } from "../ports/out/LedgerRepository";
import { WalletRepository } from "../ports/out/WalletRepository";

/**
 * Chỉ đọc nên không đi qua Wallet và không cần unit of work:
 * không có quy tắc nghiệp vụ nào để domain kiểm tra (câu hỏi thiết kế số 3).
 */
export class GetHistoryService implements GetHistoryQuery {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly ledger: LedgerRepository,
  ) {}

  async history(walletId: string): Promise<LedgerEntry[]> {
    // Phân biệt "ví không tồn tại" (404) với "ví chưa có giao dịch" ([])
    if (!(await this.wallets.findById(walletId))) throw new WalletNotFound();
    return this.ledger.listByWallet(walletId);
  }
}
