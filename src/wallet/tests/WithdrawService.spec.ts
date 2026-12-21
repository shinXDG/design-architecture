import { InMemoryUnitOfWork } from "../adapters/out/in-memory/InMemoryUnitOfWork";
import {
  DailyLimitExceeded,
  InsufficientFunds,
  InvalidAmount,
  WalletNotFound,
} from "../core/domain/error";
import { Wallet } from "../core/domain/Wallet";
import { Clock } from "../core/ports/out/Clock";
import { WithdrawService } from "../core/services/WithdrawService";

/** Đồng hồ giả: giờ hiện tại do test đặt. Giờ viết kèm +07:00 cho dễ đọc. */
class FakeClock implements Clock {
  private current = new Date("2026-01-01T12:00:00+07:00");
  set(iso: string) {
    this.current = new Date(iso);
  }
  now() {
    return new Date(this.current);
  }
}

describe("WithdrawService", () => {
  let clock: FakeClock;
  let uow: InMemoryUnitOfWork;
  let service: WithdrawService;

  beforeEach(() => {
    clock = new FakeClock();
    // Mỗi dòng giao dịch được ghi giờ theo đồng hồ giả, giống created_at trong DB
    uow = new InMemoryUnitOfWork(() => clock.now());
    service = new WithdrawService(uow, clock);
    uow.seed(new Wallet("w-1", "An", 100_000));
  });

  it("trừ số dư, lưu ví và trả về ví sau khi rút", async () => {
    const wallet = await service.withdraw({ walletId: "w-1", amount: 80_000 });

    expect(wallet.balance).toBe(20_000);
    expect(uow.wallets.get("w-1")?.balance).toBe(20_000);
  });

  it("ghi một dòng WITHDRAW với số dư sau khi rút", async () => {
    await service.withdraw({ walletId: "w-1", amount: 80_000 });

    expect(uow.entries).toEqual([
      expect.objectContaining({
        walletId: "w-1",
        type: "WITHDRAW",
        amount: 80_000,
        balanceAfter: 20_000,
      }),
    ]);
  });

  it("rút đúng bằng số dư thì còn 0", async () => {
    const wallet = await service.withdraw({ walletId: "w-1", amount: 100_000 });
    expect(wallet.balance).toBe(0);
  });

  it("rút quá số dư thì báo InsufficientFunds, số dư giữ nguyên, không ghi sổ", async () => {
    await expect(
      service.withdraw({ walletId: "w-1", amount: 100_001 }),
    ).rejects.toThrow(InsufficientFunds);
    expect(uow.wallets.get("w-1")?.balance).toBe(100_000);
    expect(uow.entries).toHaveLength(0);
  });

  it("rút nhiều lần liên tiếp: lần không đủ tiền bị từ chối, các lần trước vẫn giữ", async () => {
    await service.withdraw({ walletId: "w-1", amount: 60_000 });
    await expect(
      service.withdraw({ walletId: "w-1", amount: 60_000 }),
    ).rejects.toThrow(InsufficientFunds);

    expect(uow.wallets.get("w-1")?.balance).toBe(40_000);
    expect(uow.entries).toHaveLength(1);
  });

  it("ví không tồn tại thì báo WalletNotFound", async () => {
    await expect(
      service.withdraw({ walletId: "khong-co", amount: 1_000 }),
    ).rejects.toThrow(WalletNotFound);
  });

  it("số tiền sai thì báo InvalidAmount, kể cả khi ví không tồn tại (giống Chặng 0)", async () => {
    await expect(
      service.withdraw({ walletId: "w-1", amount: 1.5 }),
    ).rejects.toThrow(InvalidAmount);
    await expect(
      service.withdraw({ walletId: "khong-co", amount: 0 }),
    ).rejects.toThrow(InvalidAmount);
  });

  it("ghi sổ lỗi thì số dư cũng không đổi (tất cả hoặc không gì cả)", async () => {
    uow.ledgerRepo.append = async () => {
      throw new Error("DB lỗi");
    };

    await expect(
      service.withdraw({ walletId: "w-1", amount: 50_000 }),
    ).rejects.toThrow("DB lỗi");
    expect(uow.wallets.get("w-1")?.balance).toBe(100_000);
  });

  describe("hạn mức rút mỗi ngày (đồng hồ giả)", () => {
    const rich = () => uow.seed(new Wallet("rich", "Giàu", 100_000_000));
    const withdraw = (amount: number) => service.withdraw({ walletId: "rich", amount });

    beforeEach(rich);

    it("23:59 ngày 1 rút 10 triệu, 23:59:30 cùng ngày rút thêm 1đ thì bị từ chối", async () => {
      clock.set("2026-01-01T23:59:00+07:00");
      await withdraw(10_000_000);

      clock.set("2026-01-01T23:59:30+07:00");
      await expect(withdraw(1)).rejects.toThrow(DailyLimitExceeded);
    });

    it("23:59 ngày 1 rút 10 triệu, 00:00:01 ngày 2 rút tiếp 10 triệu thì được phép", async () => {
      clock.set("2026-01-01T23:59:00+07:00");
      await withdraw(10_000_000);

      clock.set("2026-01-02T00:00:01+07:00");
      await expect(withdraw(10_000_000)).resolves.toBeDefined();
      expect(uow.wallets.get("rich")?.balance).toBe(80_000_000);
    });

    it("ngày tính theo giờ VN, không theo UTC: 06:59 và 07:00 sáng giờ VN là cùng một ngày", async () => {
      // 06:59 giờ VN = 23:59 UTC hôm trước; 07:00 giờ VN = 00:00 UTC.
      // Nếu lỡ tính ngày theo UTC, lần rút thứ hai sẽ được phép.
      clock.set("2026-01-01T06:59:00+07:00");
      await withdraw(10_000_000);

      clock.set("2026-01-01T07:00:00+07:00");
      await expect(withdraw(1)).rejects.toThrow(DailyLimitExceeded);
    });

    it("cộng dồn nhiều lần trong ngày: đủ 10 triệu thì được, thêm 1đ thì không, số dư giữ nguyên", async () => {
      await withdraw(6_000_000);
      await withdraw(4_000_000);
      await expect(withdraw(1)).rejects.toThrow(DailyLimitExceeded);
      expect(uow.wallets.get("rich")?.balance).toBe(90_000_000);
    });

    it("một lần rút vượt hạn mức bị từ chối ngay", async () => {
      await expect(withdraw(10_000_001)).rejects.toThrow(DailyLimitExceeded);
    });

    it("chuyển tiền (TRANSFER_OUT) không tính vào hạn mức rút", async () => {
      await uow.ledgerRepo.append({
        walletId: "rich",
        type: "TRANSFER_OUT",
        amount: 15_000_000,
        balanceAfter: 85_000_000,
        transferId: "t-1",
      });
      await expect(withdraw(10_000_000)).resolves.toBeDefined();
    });

    it("hạn mức tính riêng cho từng ví", async () => {
      uow.seed(new Wallet("other", "Khác", 20_000_000));
      await withdraw(10_000_000);
      await expect(
        service.withdraw({ walletId: "other", amount: 10_000_000 }),
      ).resolves.toBeDefined();
    });
  });
});
