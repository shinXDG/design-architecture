import { Pool } from "pg";
import {
  TransactionalRepositories,
  UnitOfWork,
} from "../../../core/ports/out/UnitOfWork";
import { PgLedgerRepository } from "./PgLedgerRepository";
import { PgWalletRepository } from "./PgWalletRepository";
import { PgOutboxRepository } from "./PgOutboxRepository";

/** Mỗi lần run: lấy một client riêng, BEGIN, gắn repository vào client đó, COMMIT hoặc ROLLBACK. */
export class PgUnitOfWork implements UnitOfWork {
  constructor(private readonly pool: Pool) {}

  async run<T>(
    work: (repos: TransactionalRepositories) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work({
        wallets: new PgWalletRepository(client),
        ledger: new PgLedgerRepository(client),
        outbox: new PgOutboxRepository(client),
      });
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e; // ném lại lỗi gốc: lỗi domain giữ nguyên, lỗi lạ thành 500
    } finally {
      client.release();
    }
  }
}
