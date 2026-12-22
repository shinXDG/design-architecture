import { InMemoryUnitOfWork } from "../adapters/out/in-memory/InMemoryUnitOfWork";
import { InvalidOwner, WalletNotFound } from "../core/domain/error";
import { Wallet } from "../core/domain/Wallet";
import { CreateWalletService } from "../core/services/CreateWalletService";
import { GetHistoryService } from "../core/services/GetHistoryService";
import { GetWalletService } from "../core/services/GetWalletService";

describe("tạo ví, xem ví, lịch sử giao dịch", () => {
  let store: InMemoryUnitOfWork;

  beforeEach(() => {
    store = new InMemoryUnitOfWork();
  });

  describe("CreateWalletService", () => {
    it("tạo ví số dư 0, tên chủ ví được bỏ khoảng trắng hai đầu", async () => {
      const wallet = await new CreateWalletService(store.walletRepo).create("  Bình  ", null);

      expect(wallet.owner).toBe("Bình");
      expect(wallet.balance).toBe(0);
      expect(store.wallets.get(wallet.id)).toEqual(wallet);
    });

    it.each(["", "   "])("tên rỗng (%p) thì báo InvalidOwner, không tạo ví", async (owner) => {
      await expect(
        new CreateWalletService(store.walletRepo).create(owner, null),
      ).rejects.toThrow(InvalidOwner);
      expect(store.wallets.size).toBe(0);
    });
  });

  describe("GetWalletService", () => {
    it("trả về ví theo id", async () => {
      store.seed(new Wallet("w-1", "An", 5_000));
      const wallet = await new GetWalletService(store.walletRepo).get("w-1");
      expect(wallet).toEqual(new Wallet("w-1", "An", 5_000));
    });

    it("ví không tồn tại thì báo WalletNotFound", async () => {
      await expect(
        new GetWalletService(store.walletRepo).get("khong-co"),
      ).rejects.toThrow(WalletNotFound);
    });
  });

  describe("GetHistoryService", () => {
    const service = () => new GetHistoryService(store.walletRepo, store.ledgerRepo);

    it("ví mới có lịch sử rỗng", async () => {
      store.seed(new Wallet("w-1", "An", 0));
      expect(await service().history("w-1")).toEqual([]);
    });

    it("chỉ lấy giao dịch của ví đó, mới nhất đứng đầu", async () => {
      store.seed(new Wallet("w-1", "An", 0));
      store.seed(new Wallet("w-2", "Bình", 0));
      await store.ledgerRepo.append({ walletId: "w-1", type: "DEPOSIT", amount: 200_000, balanceAfter: 200_000 });
      await store.ledgerRepo.append({ walletId: "w-2", type: "DEPOSIT", amount: 1_000, balanceAfter: 1_000 });
      await store.ledgerRepo.append({ walletId: "w-1", type: "WITHDRAW", amount: 50_000, balanceAfter: 150_000 });

      const list = await service().history("w-1");
      expect(list.map((e) => [e.type, e.amount, e.balanceAfter])).toEqual([
        ["WITHDRAW", 50_000, 150_000],
        ["DEPOSIT", 200_000, 200_000],
      ]);
    });

    it("ví không tồn tại thì báo WalletNotFound (khác với ví chưa có giao dịch)", async () => {
      await expect(service().history("khong-co")).rejects.toThrow(WalletNotFound);
    });
  });
});
