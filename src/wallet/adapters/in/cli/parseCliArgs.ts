import { isUuid } from "../../../../errors";
import { InvalidAmount, WalletNotFound } from "../../../core/domain/error";

/** Lệnh CLI đã đọc xong: id đúng định dạng uuid, amount là số nguyên không âm. */
export type CliCommand =
  | { kind: "show"; walletId: string }
  | { kind: "deposit"; walletId: string; amount: number }
  | { kind: "withdraw"; walletId: string; amount: number }
  | { kind: "transfer"; fromId: string; toId: string; amount: number };

/** Sai cú pháp: lệnh lạ, thiếu hoặc thừa tham số. CLI in USAGE và thoát với code 1. */
export class CliUsageError extends Error {}

export const USAGE = [
  "Cách dùng:",
  "  show     <walletId>",
  "  deposit  <walletId> <amount>",
  "  withdraw <walletId> <amount>",
  "  transfer <fromId> <toId> <amount>",
  "amount: số nguyên VND, chỉ gồm chữ số (ví dụ 100000).",
].join("\n");

/** Số tham số (không tính tên lệnh) của từng lệnh. */
const ARITY: Record<CliCommand["kind"], number> = {
  show: 1,
  deposit: 2,
  withdraw: 2,
  transfer: 3,
};

/**
 * Chuỗi chỉ gồm chữ số → number. Không dùng Number()/parseInt():
 * Number("1e5") = 100000, Number("0x10") = 16, Number("") = 0, parseInt("1.5") = 1.
 * "0" và "50000001" qua được đây; domain (assertValidAmount) mới từ chối chúng,
 * để luật số tiền chỉ nằm ở MỘT chỗ, dùng chung với HTTP.
 */
export function parseAmount(raw: string): number {
  if (!/^\d+$/.test(raw)) throw new InvalidAmount();
  return Number(raw);
}

/** Id sai định dạng: báo WALLET_NOT_FOUND giống HTTP (pg sẽ báo lỗi cú pháp uuid nếu để lọt). */
export function parseWalletId(raw: string): string {
  if (!isUuid(raw)) throw new WalletNotFound();
  return raw;
}

/**
 * Hàm THUẦN: argv (không gồm "node cli.ts") → lệnh.
 * - Sai cú pháp → ném CliUsageError (exit 1).
 * - Tham số sai giá trị → ném lỗi domain (exit 2), cùng đường với mọi lỗi nghiệp vụ khác.
 */
export function parseCliArgs(argv: string[]): CliCommand {
  const [name, ...args] = argv;
  if (!name || !Object.hasOwn(ARITY, name)) {
    throw new CliUsageError(`Lệnh không hợp lệ: ${name ?? "(trống)"}`);
  }
  const kind = name as CliCommand["kind"];
  if (args.length !== ARITY[kind]) {
    throw new CliUsageError(
      `Lệnh ${kind} cần ${ARITY[kind]} tham số, nhận ${args.length}`,
    );
  }

  switch (kind) {
    case "show":
      return { kind, walletId: parseWalletId(args[0]) };
    case "deposit":
    case "withdraw":
      return {
        kind,
        walletId: parseWalletId(args[0]),
        amount: parseAmount(args[1]),
      };
    case "transfer":
      return {
        kind,
        fromId: parseWalletId(args[0]),
        toId: parseWalletId(args[1]),
        amount: parseAmount(args[2]),
      };
  }
}
