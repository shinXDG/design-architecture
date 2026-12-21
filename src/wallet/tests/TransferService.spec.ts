import { InMemoryUnitOfWork } from "../adapters/out/in-memory/InMemoryUnitOfWork";
import {
  InsufficientFunds,
  InvalidAmount,
  SameWallet,
  WalletNotFound,
} from "../core/domain/error";
import { Wallet } from "../core/domain/Wallet";
import { TransferService } from "../core/services/TransferService";

describe("TransferService", () => {
  let uow: InMemoryUnitOfWork;
  let service: TransferService;
  const balanceOf = (id: string) => uow.wallets.get(id)?.balance;

  beforeEach(() => {
    uow = new InMemoryUnitOfWork();
    service = new TransferService(uow);
    uow.seed(new Wallet("a", "An", 300_000));
    uow.seed(new Wallet("b", "Bình", 0));
  });

  it("ví gửi bị trừ tiền chuyển + phí, ví nhận được đủ tiền chuyển", async () => {
    const result = await service.transfer({ fromId: "a", toId: "b", amount: 120_000 });

    expect(result.amount).toBe(120_000);
    expect(result.fee).toBe(2_000); // 0,5% = 600đ, nâng lên mức tối thiểu 2.000đ
    expect(result.from.balance).toBe(178_000);
    expect(result.to.balance).toBe(120_000);
    expect(balanceOf("a")).toBe(178_000);
    expect(balanceOf("b")).toBe(120_000);
  });

  it("ghi TRANSFER_OUT, rồi TRANSFER_FEE, rồi TRANSFER_IN, dùng chung transferId", async () => {
    const { transferId } = await service.transfer({ fromId: "a", toId: "b", amount: 120_000 });

    expect(transferId).toMatch(/^[0-9a-f-]{36}$/);
    expect(uow.entries).toEqual([
      expect.objectContaining({ walletId: "a", type: "TRANSFER_OUT", amount: 120_000, balanceAfter: 180_000, transferId }),
      expect.objectContaining({ walletId: "a", type: "TRANSFER_FEE", amount: 2_000, balanceAfter: 178_000, transferId }),
      expect.objectContaining({ walletId: "b", type: "TRANSFER_IN", amount: 120_000, balanceAfter: 120_000, transferId }),
    ]);
  });

  it("phí theo 0,5% khi trên mức tối thiểu", async () => {
    uow.seed(new Wallet("rich", "Giàu", 50_000_000));
    const result = await service.transfer({ fromId: "rich", toId: "b", amount: 1_234_567 });
    expect(result.fee).toBe(6_173);
    expect(balanceOf("rich")).toBe(50_000_000 - 1_234_567 - 6_173);
  });

  it("chuyển đúng 50 triệu (mức tối đa) vẫn hợp lệ dù tổng bị trừ là 50.050.000", async () => {
    uow.seed(new Wallet("rich", "Giàu", 50_050_000));
    const result = await service.transfer({ fromId: "rich", toId: "b", amount: 50_000_000 });
    expect(result.fee).toBe(50_000);
    expect(balanceOf("rich")).toBe(0);
  });

  it("mỗi lần chuyển có transferId khác nhau", async () => {
    const t1 = await service.transfer({ fromId: "a", toId: "b", amount: 1_000 });
    const t2 = await service.transfer({ fromId: "a", toId: "b", amount: 1_000 });
    expect(t1.transferId).not.toBe(t2.transferId);
  });

  it("số dư vừa đủ cho tiền chuyển + phí thì được, còn 0", async () => {
    await service.transfer({ fromId: "a", toId: "b", amount: 298_000 });
    expect(balanceOf("a")).toBe(0);
    expect(balanceOf("b")).toBe(298_000);
  });

  it("đủ tiền chuyển nhưng thiếu phí: báo InsufficientFunds, không ví nào đổi, không ghi dòng nào", async () => {
    await expect(
      service.transfer({ fromId: "a", toId: "b", amount: 298_001 }),
    ).rejects.toThrow(InsufficientFunds);
    expect(balanceOf("a")).toBe(300_000);
    expect(balanceOf("b")).toBe(0);
    expect(uow.entries).toHaveLength(0);
  });

  it("ví nhận không tồn tại: báo WalletNotFound, ví gửi KHÔNG bị trừ", async () => {
    await expect(
      service.transfer({ fromId: "a", toId: "khong-co", amount: 1_000 }),
    ).rejects.toThrow(WalletNotFound);
    expect(balanceOf("a")).toBe(300_000);
    expect(uow.entries).toHaveLength(0);
  });

  it("ví gửi không tồn tại: báo WalletNotFound", async () => {
    await expect(
      service.transfer({ fromId: "khong-co", toId: "b", amount: 1_000 }),
    ).rejects.toThrow(WalletNotFound);
    expect(balanceOf("b")).toBe(0);
  });

  it("tự chuyển cho chính mình: báo SameWallet, kể cả khi số tiền sai (giống Chặng 0)", async () => {
    await expect(
      service.transfer({ fromId: "a", toId: "a", amount: 1_000 }),
    ).rejects.toThrow(SameWallet);
    await expect(
      service.transfer({ fromId: "a", toId: "a", amount: -1 }),
    ).rejects.toThrow(SameWallet);
  });

  it.each([0, -5_000, 1.5, 50_000_001])("số tiền sai (%p): báo InvalidAmount", async (amount) => {
    await expect(
      service.transfer({ fromId: "a", toId: "b", amount }),
    ).rejects.toThrow(InvalidAmount);
    expect(balanceOf("a")).toBe(300_000);
  });

  it("ghi sổ ví nhận lỗi: cả hai ví giữ nguyên (tất cả hoặc không gì cả)", async () => {
    const append = uow.ledgerRepo.append;
    uow.ledgerRepo.append = async (entry) => {
      if (entry.type === "TRANSFER_IN") throw new Error("DB lỗi");
      return append(entry);
    };

    await expect(
      service.transfer({ fromId: "a", toId: "b", amount: 100_000 }),
    ).rejects.toThrow("DB lỗi");
    expect(balanceOf("a")).toBe(300_000);
    expect(balanceOf("b")).toBe(0);
    expect(uow.entries).toHaveLength(0);
  });
});
