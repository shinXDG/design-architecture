import { LedgerEntry, NewLedgerEntry } from "../../../core/domain/LedgerEntry";
import { Wallet } from "../../../core/domain/Wallet";
import { LedgerRepository } from "../../../core/ports/out/LedgerRepository";
import {
  TransactionalRepositories,
  UnitOfWork,
} from "../../../core/ports/out/UnitOfWork";
import { WalletRepository } from "../../../core/ports/out/WalletRepository";

/**
 * Bản cài đặt trong bộ nhớ của các port out, dùng cho unit test use case (không cần DB).
 * run(): chụp lại dữ liệu trước khi chạy, work ném lỗi thì khôi phục, giống ROLLBACK.
 * Không mô phỏng khoá vì test chạy tuần tự trong một tiến trình.
 */
export class InMemoryUnitOfWork implements UnitOfWork {
  wallets = new Map<string, Wallet>();
  entries: LedgerEntry[] = [];
  private nextId = 1;

  /** `now`: giờ ghi vào createdAt của mỗi dòng, truyền đồng hồ giả vào khi test hạn mức ngày. */
  constructor(private readonly now: () => Date = () => new Date()) {}

  /** Tiện cho test: thêm sẵn một ví. */
  seed(wallet: Wallet): Wallet {
    this.wallets.set(wallet.id, wallet);
    return wallet;
  }

  async run<T>(
    work: (repos: TransactionalRepositories) => Promise<T>,
  ): Promise<T> {
    const walletsBefore = new Map(this.wallets);
    const entriesBefore = [...this.entries];
    try {
      return await work({ wallets: this.walletRepo, ledger: this.ledgerRepo });
    } catch (e) {
      this.wallets = walletsBefore;
      this.entries = entriesBefore;
      throw e;
    }
  }

  readonly walletRepo: WalletRepository = {
    create: async (owner) =>
      this.seed(new Wallet(`wallet-${this.nextId++}`, owner, 0)),
    findById: async (id) => this.wallets.get(id) ?? null,
    findByIdsForUpdate: async (ids) =>
      [...ids]
        .sort()
        .map((id) => this.wallets.get(id))
        .filter((w): w is Wallet => w !== undefined),
    save: async (wallet) => {
      this.wallets.set(wallet.id, wallet);
    },
  };

  readonly ledgerRepo: LedgerRepository = {
    append: async (entry: NewLedgerEntry) => {
      this.entries.push({ ...entry, createdAt: this.now() });
    },
    sumWithdrawnSince: async (walletId, since) =>
      this.entries
        .filter(
          (e) =>
            e.walletId === walletId &&
            e.type === "WITHDRAW" &&
            e.createdAt >= since,
        )
        .reduce((sum, e) => sum + e.amount, 0),
    listByWallet: async (walletId) =>
      this.entries.filter((e) => e.walletId === walletId).reverse(),
  };
}
