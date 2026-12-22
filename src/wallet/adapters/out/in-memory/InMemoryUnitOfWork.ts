import { LedgerEntry, NewLedgerEntry } from "../../../core/domain/LedgerEntry";
import { Wallet } from "../../../core/domain/Wallet";
import { LedgerRepository } from "../../../core/ports/out/LedgerRepository";
import {
  MAX_SEND_ATTEMPTS,
  NewOutboxEntry,
  OutboxEntry,
  OutboxRepository,
} from "../../../core/ports/out/OutboxRepository";
import {
  TransactionalRepositories,
  UnitOfWork,
} from "../../../core/ports/out/UnitOfWork";
import { WalletRepository } from "../../../core/ports/out/WalletRepository";

/** Một dòng outbox trong bộ nhớ: giống một dòng của bảng outbox (db/002-chang-2.sql). */
export interface InMemoryOutboxRecord extends OutboxEntry {
  status: "PENDING" | "SENT" | "FAILED";
  lastError: string | null;
}

/**
 * Bản cài đặt trong bộ nhớ của các port out, dùng cho unit test use case (không cần DB).
 * run(): chụp lại dữ liệu trước khi chạy, work ném lỗi thì khôi phục, giống ROLLBACK.
 * Không mô phỏng khoá vì test chạy tuần tự trong một tiến trình:
 * test "hai relay chạy cùng lúc" chỉ có ở e2e, với Postgres thật.
 */
export class InMemoryUnitOfWork implements UnitOfWork {
  wallets = new Map<string, Wallet>();
  entries: LedgerEntry[] = [];
  /** Email của từng ví (null = không có). Wallet không giữ email nên lưu riêng, giống cột wallets.email. */
  emails = new Map<string, string | null>();
  /** Hộp thư đi, theo thứ tự ghi. Mỗi lần đổi trạng thái thay bằng object MỚI (không sửa tại chỗ),
   *  nên chụp lại bằng một bản sao nông của mảng là đủ để khôi phục. */
  outbox: InMemoryOutboxRecord[] = [];
  private nextId = 1;
  private nextOutboxId = 1;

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
    const outboxBefore = [...this.outbox];
    try {
      return await work({
        wallets: this.walletRepo,
        ledger: this.ledgerRepo,
        outbox: this.outboxRepo,
      });
    } catch (e) {
      this.wallets = walletsBefore;
      this.entries = entriesBefore;
      this.outbox = outboxBefore;
      throw e;
    }
  }

  readonly walletRepo: WalletRepository = {
    create: async (owner, email) => {
      const wallet = this.seed(new Wallet(`wallet-${this.nextId++}`, owner, 0));
      this.emails.set(wallet.id, email);
      return wallet;
    },
    findById: async (id) => this.wallets.get(id) ?? null,
    findByIdsForUpdate: async (ids) =>
      [...ids]
        .sort()
        .map((id) => this.wallets.get(id))
        .filter((w): w is Wallet => w !== undefined),
    findEmails: async (ids) => {
      const found = new Map<string, string>();
      for (const id of ids) {
        const email = this.emails.get(id);
        if (email) found.set(id, email);
      }
      return found;
    },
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

  /** Thay dòng `id` bằng bản đã sửa. Không có dòng đó thì báo lỗi để test lộ ra id sai. */
  private updateOutbox(
    id: number,
    change: (r: InMemoryOutboxRecord) => Partial<InMemoryOutboxRecord>,
  ): void {
    const index = this.outbox.findIndex((r) => r.id === id);
    if (index < 0) throw new Error(`Không có dòng outbox id=${id}`);
    const current = this.outbox[index];
    this.outbox = this.outbox.map((r, i) =>
      i === index ? { ...current, ...change(current) } : r,
    );
  }

  readonly outboxRepo: OutboxRepository = {
    append: async (entry: NewOutboxEntry) => {
      this.outbox = [
        ...this.outbox,
        {
          ...entry,
          id: this.nextOutboxId++,
          messageId: crypto.randomUUID(), // như DEFAULT gen_random_uuid(): sinh MỘT lần lúc ghi
          attempts: 0,
          status: "PENDING",
          lastError: null,
        },
      ];
    },
    claimPending: async (limit) =>
      this.outbox
        .filter((r) => r.status === "PENDING")
        .slice(0, limit) // mảng đã theo thứ tự ghi = cũ nhất trước
        .map(({ id, messageId, to, subject, text, attempts }) => ({
          id,
          messageId,
          to,
          subject,
          text,
          attempts,
        })),
    markSent: async (id) => {
      this.updateOutbox(id, () => ({ status: "SENT" }));
    },
    markFailed: async (id, error) => {
      this.updateOutbox(id, (r) => ({
        attempts: r.attempts + 1,
        lastError: error,
        status: r.attempts + 1 >= MAX_SEND_ATTEMPTS ? "FAILED" : r.status,
      }));
    },
  };
}
