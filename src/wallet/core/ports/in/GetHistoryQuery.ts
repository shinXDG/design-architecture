import { LedgerEntry } from "../../domain/LedgerEntry";

export const GET_HISTORY_QUERY = Symbol("GetHistoryQuery");

/** Lịch sử giao dịch của một ví, mới nhất đứng đầu. Ví không tồn tại thì báo WalletNotFound. */
export interface GetHistoryQuery {
  history(walletId: string): Promise<LedgerEntry[]>;
}
