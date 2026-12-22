import {
  DomainError,
  InsufficientFunds,
  InvalidAmount,
  InvalidEmail,
  InvalidOwner,
} from "./error";
import { normalizeEmail, normalizeOwner, Wallet } from "./Wallet";

const newWallet = (balance: number) => new Wallet("w-1", "An", balance);

function captureError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error("Đáng lẽ phải ném lỗi nhưng không ném");
}

// Số tiền không hợp lệ cho cả nạp và rút (giống luật ở Chặng 0):
// phải là số nguyên VND dương, tối đa 50 triệu một lần.
const invalidAmounts: [string, number][] = [
  ["0", 0],
  ["số âm", -1],
  ["số lẻ", 1.5],
  ["NaN", NaN],
  ["Infinity", Infinity],
  ["vượt 50 triệu", 50_000_001],
];

describe("Wallet", () => {
  describe("deposit", () => {
    it("cộng tiền vào số dư", () => {
      expect(newWallet(1_000).deposit(500).balance).toBe(1_500);
    });

    it("nạp đúng 50 triệu (mức tối đa) vẫn được", () => {
      expect(newWallet(0).deposit(50_000_000).balance).toBe(50_000_000);
    });

    it("nạp nhỏ nhất 1đ vẫn được", () => {
      expect(newWallet(0).deposit(1).balance).toBe(1);
    });

    it("trả về ví mới, giữ nguyên id và owner, không sửa ví cũ", () => {
      const before = newWallet(1_000);
      const after = before.deposit(500);
      expect(after).not.toBe(before);
      expect(before.balance).toBe(1_000);
      expect(after.id).toBe("w-1");
      expect(after.owner).toBe("An");
    });

    it.each(invalidAmounts)("từ chối số tiền không hợp lệ: %s", (_, amount) => {
      expect(() => newWallet(1_000).deposit(amount)).toThrow(InvalidAmount);
    });
  });

  describe("withdraw", () => {
    it("trừ tiền khỏi số dư", () => {
      expect(newWallet(1_000).withdraw(300).balance).toBe(700);
    });

    it("rút đúng bằng số dư thì còn 0", () => {
      expect(newWallet(1_000).withdraw(1_000).balance).toBe(0);
    });

    it("rút quá số dư 1đ thì báo InsufficientFunds", () => {
      expect(() => newWallet(1_000).withdraw(1_001)).toThrow(InsufficientFunds);
    });

    it("ví 0đ không rút được", () => {
      expect(() => newWallet(0).withdraw(1)).toThrow(InsufficientFunds);
    });

    it("rút đúng 50 triệu (mức tối đa) vẫn được khi đủ tiền", () => {
      expect(newWallet(60_000_000).withdraw(50_000_000).balance).toBe(10_000_000);
    });

    it("trả về ví mới, không sửa ví cũ", () => {
      const before = newWallet(1_000);
      const after = before.withdraw(300);
      expect(after).not.toBe(before);
      expect(before.balance).toBe(1_000);
      expect(after.id).toBe("w-1");
      expect(after.owner).toBe("An");
    });

    it.each(invalidAmounts)("từ chối số tiền không hợp lệ: %s", (_, amount) => {
      expect(() => newWallet(100_000_000).withdraw(amount)).toThrow(InvalidAmount);
    });

    it("số tiền không hợp lệ được báo trước, kể cả khi số dư không đủ", () => {
      expect(() => newWallet(0).withdraw(-1)).toThrow(InvalidAmount);
    });
  });

  describe("transferOut", () => {
    it("trừ cả tiền chuyển lẫn phí", () => {
      expect(newWallet(300_000).transferOut(120_000, 2_000).balance).toBe(178_000);
    });

    it("vừa đủ cho tiền chuyển + phí thì còn 0", () => {
      expect(newWallet(102_000).transferOut(100_000, 2_000).balance).toBe(0);
    });

    it("đủ tiền chuyển nhưng thiếu phí thì báo InsufficientFunds", () => {
      expect(() => newWallet(101_999).transferOut(100_000, 2_000)).toThrow(InsufficientFunds);
    });

    it("chuyển đúng 50 triệu vẫn hợp lệ dù tổng bị trừ vượt 50 triệu", () => {
      expect(newWallet(50_050_000).transferOut(50_000_000, 50_000).balance).toBe(0);
    });

    it.each(invalidAmounts)("từ chối số tiền chuyển không hợp lệ: %s", (_, amount) => {
      expect(() => newWallet(100_000_000).transferOut(amount, 2_000)).toThrow(InvalidAmount);
    });
  });

  describe("lỗi domain", () => {
    it("là DomainError và mang đúng code để adapter HTTP đổi sang mã lỗi", () => {
      const error = captureError(() => newWallet(0).withdraw(1));
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("INSUFFICIENT_FUNDS");
    });
  });

  describe("normalizeOwner", () => {
    it("bỏ khoảng trắng hai đầu", () => {
      expect(normalizeOwner("  An  ")).toBe("An");
    });

    it.each(["", "   ", "\t\n"])("tên rỗng (%p) thì báo InvalidOwner", (owner) => {
      expect(() => normalizeOwner(owner)).toThrow(InvalidOwner);
    });
  });

  describe("normalizeEmail", () => {
    it.each([
      ["an@vi.vn", "an@vi.vn"],
      ["  an@vi.vn  ", "an@vi.vn"], // bỏ khoảng trắng hai đầu
      ["\tan@vi.vn\n", "an@vi.vn"],
      ["an.nguyen+vi@mail.example.com", "an.nguyen+vi@mail.example.com"],
      ["a@b.c", "a@b.c"],
    ])("%p hợp lệ → %p", (raw, expected) => {
      expect(normalizeEmail(raw)).toBe(expected);
    });

    it.each([
      "", // chuỗi rỗng KHÔNG có nghĩa là "không có email"
      "   ",
      "an", // thiếu @
      "an@", // thiếu phần sau @
      "@vi.vn", // thiếu phần trước @
      "an@vi", // thiếu dấu chấm sau @
      "an @vi.vn", // khoảng trắng ở giữa
      "an@vi .vn",
      "an@@vi.vn", // hai dấu @
      "an@vi@vn.vn",
      "an@vi.", // thiếu phần sau dấu chấm
      "an@.vn",
    ])("%p → InvalidEmail", (raw) => {
      expect(() => normalizeEmail(raw)).toThrow(InvalidEmail);
    });
  });
});
