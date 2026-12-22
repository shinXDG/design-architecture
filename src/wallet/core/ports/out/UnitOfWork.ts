import { LedgerRepository } from "./LedgerRepository";
import { OutboxRepository } from "./OutboxRepository";
import { WalletRepository } from "./WalletRepository";

export const UNIT_OF_WORK = Symbol("UnitOfWork");

/** Các repository dùng chung một transaction, chỉ có trong lúc chạy unit of work. */
export interface TransactionalRepositories {
  wallets: WalletRepository;
  ledger: LedgerRepository;
  outbox: OutboxRepository;
}

/**
 * Chạy `work` theo kiểu "tất cả hoặc không gì cả".
 * - `work` chạy xong thì mọi thay đổi được lưu.
 * - `work` ném lỗi thì mọi thay đổi bị huỷ và lỗi được ném lại nguyên vẹn.
 * Core điều khiển transaction qua interface này nên không cần biết BEGIN/COMMIT hay pg.
 * Adapter postgres cài bằng một client riêng: BEGIN, tạo repository gắn với client đó, COMMIT/ROLLBACK.
 */
export interface UnitOfWork {
  run<T>(work: (repos: TransactionalRepositories) => Promise<T>): Promise<T>;
}
