import {
  CliUsageError,
  parseAmount,
  parseCliArgs,
} from "../adapters/in/cli/parseCliArgs";
import { InvalidAmount, WalletNotFound } from "../core/domain/error";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("parseAmount: amount trên dòng lệnh chỉ gồm chữ số", () => {
  it.each([
    ["1", 1],
    ["100000", 100_000],
    ["50000000", 50_000_000],
    ["007", 7], // toàn chữ số nên hợp lệ, số 0 ở đầu bị bỏ
  ])("%p → %p", (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected);
  });

  it.each([
    "abc",
    "1.5",
    "1e5", // Number("1e5") = 100000
    "0x10", // Number("0x10") = 16
    "-5",
    "+5",
    "10 000",
    " 5",
    "5 ",
    "", // Number("") = 0
    "１２", // chữ số full-width: \d trong JS không có cờ u chỉ khớp 0-9
  ])("%p → InvalidAmount", (raw) => {
    expect(() => parseAmount(raw)).toThrow(InvalidAmount);
  });

  it.each([
    ["0", 0],
    ["50000001", 50_000_001],
  ])(
    "%p toàn chữ số nên qua được đây; domain mới từ chối (luật số tiền chỉ ở một chỗ)",
    (raw, expected) => {
      expect(parseAmount(raw)).toBe(expected);
    },
  );
});

describe("parseCliArgs", () => {
  it("đọc đúng 4 lệnh", () => {
    expect(parseCliArgs(["show", A])).toEqual({ kind: "show", walletId: A });
    expect(parseCliArgs(["deposit", A, "500000"])).toEqual({
      kind: "deposit",
      walletId: A,
      amount: 500_000,
    });
    expect(parseCliArgs(["withdraw", A, "120000"])).toEqual({
      kind: "withdraw",
      walletId: A,
      amount: 120_000,
    });
    expect(parseCliArgs(["transfer", A, B, "100000"])).toEqual({
      kind: "transfer",
      fromId: A,
      toId: B,
      amount: 100_000,
    });
  });

  it.each([
    [[]],
    [["fly"]],
    [["SHOW", A]], // phân biệt hoa thường
    [["toString"]], // không được nhận nhầm thuộc tính có sẵn của object
    [["show"]],
    [["show", A, A]],
    [["transfer", A, B]],
    [["deposit", A, "1", "2"]],
  ])("sai cú pháp %p → CliUsageError (exit 1)", (argv) => {
    expect(() => parseCliArgs(argv)).toThrow(CliUsageError);
  });

  it("đủ tham số nhưng amount sai → InvalidAmount (lỗi nghiệp vụ, exit 2), không phải sai cú pháp", () => {
    expect(() => parseCliArgs(["deposit", A, ""])).toThrow(InvalidAmount);
    expect(() => parseCliArgs(["transfer", A, B, "1e5"])).toThrow(InvalidAmount);
  });

  it.each([
    [["show", "abc"]],
    [["deposit", "abc", "1000"]],
    [["transfer", A, "abc", "1000"]],
  ])("id sai định dạng %p → WalletNotFound, giống HTTP", (argv) => {
    expect(() => parseCliArgs(argv)).toThrow(WalletNotFound);
  });
});
