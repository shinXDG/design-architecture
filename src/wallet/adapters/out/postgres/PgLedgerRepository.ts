import { Pool, PoolClient } from "pg";
import {
  LedgerEntry,
  LedgerEntryType,
  NewLedgerEntry,
} from "../../../core/domain/LedgerEntry";
import { LedgerRepository } from "../../../core/ports/out/LedgerRepository";

type LedgerRow = {
  wallet_id: string;
  type: LedgerEntryType;
  amount: number;
  balance_after: number;
  transfer_id: string | null;
  created_at: Date;
};

export class PgLedgerRepository implements LedgerRepository {
  constructor(private readonly db: Pool | PoolClient) {}

  async append(e: NewLedgerEntry): Promise<void> {
    await this.db.query(
      "INSERT INTO transactions(wallet_id, type, amount, balance_after, transfer_id) VALUES ($1, $2, $3, $4, $5)",
      [e.walletId, e.type, e.amount, e.balanceAfter, e.transferId ?? null],
    );
  }

  async sumWithdrawnSince(walletId: string, since: Date): Promise<number> {
    const { rows } = await this.db.query<{ total: string }>(
      "SELECT COALESCE(sum(amount), 0) AS total FROM transactions WHERE wallet_id = $1 AND type = 'WITHDRAW' AND created_at >= $2",
      [walletId, since],
    );
    // sum() trên bigint trả về numeric, pg trả về dạng chuỗi nên phải đổi sang số
    return Number(rows[0].total);
  }

  async listByWallet(walletId: string): Promise<LedgerEntry[]> {
    const { rows } = await this.db.query<LedgerRow>(
      "SELECT wallet_id, type, amount, balance_after, transfer_id, created_at FROM transactions WHERE wallet_id = $1 ORDER BY id DESC",
      [walletId],
    );
    return rows.map((r) => ({
      walletId: r.wallet_id,
      type: r.type,
      amount: r.amount,
      balanceAfter: r.balance_after,
      transferId: r.transfer_id ?? undefined,
      createdAt: r.created_at,
    }));
  }
}
