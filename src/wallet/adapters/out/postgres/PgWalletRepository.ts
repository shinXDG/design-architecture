import { Pool, PoolClient } from "pg";
import { Wallet } from "../../../core/domain/Wallet";
import { WalletRepository } from "../../../core/ports/out/WalletRepository";

type WalletRow = { id: string; owner: string; balance: number };
const toWallet = (r: WalletRow) => new Wallet(r.id, r.owner, r.balance);

/**
 * Nhận Pool (đọc ngoài transaction) hoặc PoolClient (trong PgUnitOfWork).
 * bigint đã được đổi sang number ở db.module.ts.
 */
export class PgWalletRepository implements WalletRepository {
  constructor(private readonly db: Pool | PoolClient) {}

  async create(owner: string, email: string | null): Promise<Wallet> {
    const { rows } = await this.db.query<WalletRow>(
      "INSERT INTO wallets(owner, email) VALUES ($1, $2) RETURNING id, owner, balance",
      [owner, email],
    );
    return toWallet(rows[0]);
  }

  async findById(id: string): Promise<Wallet | null> {
    const { rows } = await this.db.query<WalletRow>(
      "SELECT id, owner, balance FROM wallets WHERE id = $1",
      [id],
    );
    return rows[0] ? toWallet(rows[0]) : null;
  }

  async findByIdsForUpdate(ids: string[]): Promise<Wallet[]> {
    // ORDER BY id: luôn khoá theo cùng một thứ tự để không deadlock
    const { rows } = await this.db.query<WalletRow>(
      "SELECT id, owner, balance FROM wallets WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE",
      [ids],
    );
    return rows.map(toWallet);
  }

  async findEmails(ids: string[]): Promise<Map<string, string>> {
    const { rows } = await this.db.query<{ id: string; email: string }>(
      "SELECT id, email FROM wallets WHERE id = ANY($1::uuid[]) AND email IS NOT NULL",
      [ids],
    );
    return new Map(rows.map((r) => [r.id, r.email]));
  }

  async save(wallet: Wallet): Promise<void> {
    await this.db.query("UPDATE wallets SET balance = $1 WHERE id = $2", [
      wallet.balance,
      wallet.id,
    ]);
  }
}
