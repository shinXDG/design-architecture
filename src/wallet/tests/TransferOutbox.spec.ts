import { InMemoryUnitOfWork } from "../adapters/out/in-memory/InMemoryUnitOfWork";
import {
  InsufficientFunds,
  InvalidAmount,
  SameWallet,
  WalletNotFound,
} from "../core/domain/error";
import { Wallet } from "../core/domain/Wallet";
import { DepositService } from "../core/services/DepositService";
import { buildTransferEmails } from "../core/services/TransferEmails";
import { TransferService } from "../core/services/TransferService";
import { WithdrawService } from "../core/services/WithdrawService";

/** TransferService GHI email vào outbox (chưa gửi), trong cùng transaction với tiền. */
describe("TransferService ghi outbox", () => {
  let uow: InMemoryUnitOfWork;
  let service: TransferService;

  /** Thêm ví kèm email (null = không có email), giống cột wallets.email. */
  const seed = (id: string, owner: string, balance: number, email: string | null) => {
    uow.seed(new Wallet(id, owner, balance));
    uow.emails.set(id, email);
  };

  beforeEach(() => {
    uow = new InMemoryUnitOfWork();
    service = new TransferService(uow);
  });

  it("cả hai ví có email: 2 email đang chờ, có transferId, tiêu đề không rỗng", async () => {
    seed("a", "An", 300_000, "an@vi.vn");
    seed("b", "Bình", 0, "binh@vi.vn");

    const { transferId } = await service.transfer({ fromId: "a", toId: "b", amount: 100_000 });

    expect(uow.outbox.map((m) => m.to)).toEqual(["an@vi.vn", "binh@vi.vn"]);
    for (const m of uow.outbox) {
      expect(m.status).toBe("PENDING"); // chỉ ghi, chưa gửi
      expect(m.attempts).toBe(0);
      expect(m.text).toContain(transferId);
      expect(m.subject.trim()).not.toBe("");
    }
    expect(new Set(uow.outbox.map((m) => m.messageId)).size).toBe(2);
  });

  it.each([
    ["chỉ ví gửi có email", "an@vi.vn", null, ["an@vi.vn"]],
    ["chỉ ví nhận có email", null, "binh@vi.vn", ["binh@vi.vn"]],
    ["không ví nào có email", null, null, []],
  ])("%s → chỉ ví có email mới có email trong outbox", async (_, fromEmail, toEmail, expected) => {
    seed("a", "An", 300_000, fromEmail);
    seed("b", "Bình", 0, toEmail);

    await service.transfer({ fromId: "a", toId: "b", amount: 100_000 });

    expect(uow.outbox.map((m) => m.to)).toEqual(expected);
  });

  it.each([
    ["thiếu tiền cho phí", { fromId: "a", toId: "b", amount: 300_000 }, InsufficientFunds],
    ["tự chuyển cho mình", { fromId: "a", toId: "a", amount: 1_000 }, SameWallet],
    ["ví nhận không tồn tại", { fromId: "a", toId: "x", amount: 1_000 }, WalletNotFound],
    ["số tiền sai", { fromId: "a", toId: "b", amount: 1.5 }, InvalidAmount],
  ])("chuyển thất bại (%s) → outbox rỗng", async (_, command, error) => {
    seed("a", "An", 300_000, "an@vi.vn");
    seed("b", "Bình", 0, "binh@vi.vn");

    await expect(service.transfer(command)).rejects.toThrow(error);

    expect(uow.outbox).toEqual([]);
  });

  it("ghi outbox lỗi → cả lần chuyển bị huỷ: tiền, sổ giao dịch và outbox đều như cũ", async () => {
    seed("a", "An", 300_000, "an@vi.vn");
    seed("b", "Bình", 0, "binh@vi.vn");
    const append = uow.outboxRepo.append;
    let calls = 0;
    uow.outboxRepo.append = async (entry) => {
      if (++calls === 2) throw new Error("outbox lỗi"); // email thứ nhất ghi được, thứ hai lỗi
      return append(entry);
    };

    await expect(
      service.transfer({ fromId: "a", toId: "b", amount: 100_000 }),
    ).rejects.toThrow("outbox lỗi");

    expect(uow.wallets.get("a")?.balance).toBe(300_000);
    expect(uow.wallets.get("b")?.balance).toBe(0);
    expect(uow.entries).toEqual([]);
    expect(uow.outbox).toEqual([]); // cả email thứ nhất cũng bị huỷ
  });

  it("nạp và rút không đụng tới outbox (chỉ chuyển tiền mới có email)", async () => {
    seed("a", "An", 300_000, "an@vi.vn");
    await new DepositService(uow).deposit({ walletId: "a", amount: 100_000 });
    await new WithdrawService(uow, { now: () => new Date() }).withdraw({ walletId: "a", amount: 50_000 });

    expect(uow.wallets.get("a")?.balance).toBe(350_000);
    expect(uow.outbox).toEqual([]);
  });
});

describe("buildTransferEmails", () => {
  const result = {
    transferId: "t-123",
    amount: 100_000,
    fee: 2_000,
    from: new Wallet("a", "An", 198_000),
    to: new Wallet("b", "Bình", 100_000),
  };

  it("email người gửi có số tiền, phí, số dư còn lại; email người nhận có số tiền, số dư", () => {
    const [toSender, toReceiver] = buildTransferEmails(
      result,
      new Map([
        ["a", "an@vi.vn"],
        ["b", "binh@vi.vn"],
      ]),
    );

    expect(toSender.to).toBe("an@vi.vn");
    expect(toSender.text).toContain("100.000 VND");
    expect(toSender.text).toContain("2.000 VND");
    expect(toSender.text).toContain("198.000 VND");
    expect(toSender.text).toContain("t-123");

    expect(toReceiver.to).toBe("binh@vi.vn");
    expect(toReceiver.text).toContain("100.000 VND");
    expect(toReceiver.text).not.toContain("2.000 VND"); // người nhận không trả phí
    expect(toReceiver.text).toContain("t-123");
  });

  it("không có email nào → không soạn gì", () => {
    expect(buildTransferEmails(result, new Map())).toEqual([]);
  });
});
