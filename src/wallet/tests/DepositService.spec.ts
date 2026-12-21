import { InMemoryUnitOfWork } from "../adapters/out/in-memory/InMemoryUnitOfWork";
import { InvalidAmount, WalletNotFound } from "../core/domain/error";
import { Wallet } from "../core/domain/Wallet";
import { DepositService } from "../core/services/DepositService";

describe("DepositService", () => {
  let uow: InMemoryUnitOfWork;
  let service: DepositService;

  beforeEach(() => {
    uow = new InMemoryUnitOfWork();
    service = new DepositService(uow);
    uow.seed(new Wallet("w-1", "An", 1_000));
  });

  it("cộng số dư, lưu ví và trả về ví sau khi nạp", async () => {
    const wallet = await service.deposit({ walletId: "w-1", amount: 500 });

    expect(wallet.balance).toBe(1_500);
    expect(uow.wallets.get("w-1")?.balance).toBe(1_500);
  });

  it("ghi một dòng DEPOSIT với số dư sau khi nạp", async () => {
    await service.deposit({ walletId: "w-1", amount: 500 });

    expect(uow.entries).toEqual([
      expect.objectContaining({
        walletId: "w-1",
        type: "DEPOSIT",
        amount: 500,
        balanceAfter: 1_500,
      }),
    ]);
  });

  it("ví không tồn tại thì báo WalletNotFound, không ghi gì", async () => {
    await expect(
      service.deposit({ walletId: "khong-co", amount: 500 }),
    ).rejects.toThrow(WalletNotFound);
    expect(uow.entries).toHaveLength(0);
  });

  it("số tiền sai thì báo InvalidAmount, số dư giữ nguyên", async () => {
    await expect(
      service.deposit({ walletId: "w-1", amount: 1.5 }),
    ).rejects.toThrow(InvalidAmount);
    expect(uow.wallets.get("w-1")?.balance).toBe(1_000);
    expect(uow.entries).toHaveLength(0);
  });

  it("số tiền sai được báo trước, kể cả khi ví không tồn tại (giống Chặng 0)", async () => {
    await expect(
      service.deposit({ walletId: "khong-co", amount: 0 }),
    ).rejects.toThrow(InvalidAmount);
  });

  it("ghi sổ lỗi thì số dư cũng không đổi (tất cả hoặc không gì cả)", async () => {
    uow.ledgerRepo.append = async () => {
      throw new Error("DB lỗi");
    };

    await expect(
      service.deposit({ walletId: "w-1", amount: 500 }),
    ).rejects.toThrow("DB lỗi");
    expect(uow.wallets.get("w-1")?.balance).toBe(1_000);
  });
});
