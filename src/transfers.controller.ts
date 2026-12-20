import {
  Body,
  Controller,
  Inject,
  Post,
} from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "./db.module";
import { fail, isUuid } from "./errors";

@Controller("transfers")
export class TransfersController {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  // ---------- TODO 3: chuyển tiền ----------
  // POST /transfers   body: { fromId, toId, amount }
  // 201 -> { transferId, from: { id, balance }, to: { id, balance } }
  //
  // Quy tắc:
  //  - Trừ ví gửi và cộng ví nhận phải xảy ra cùng nhau: thành công cả hai hoặc không gì cả.
  //  - Ghi 2 dòng transactions: TRANSFER_OUT (ví gửi) và TRANSFER_IN (ví nhận), dùng chung transferId.
  //  - 422 SAME_WALLET nếu fromId === toId
  //  - 422 INSUFFICIENT_FUNDS nếu ví gửi không đủ tiền
  //  - 404 WALLET_NOT_FOUND nếu một trong hai ví không tồn tại
  //  - 400 INVALID_AMOUNT nếu số tiền không hợp lệ
  //
  // Gợi ý: transaction cần một client riêng lấy từ pool:
  //   const client = await this.db.connect();
  //   try { await client.query('BEGIN'); ...; await client.query('COMMIT'); }
  //   catch (e) { await client.query('ROLLBACK'); throw e; }
  //   finally { client.release(); }
  @Post()
  async transfer(
    @Body() body: { fromId?: unknown; toId?: unknown; amount?: unknown },
  ) {
    const { fromId, toId, amount } = body;
    if (!isUuid(fromId)) throw fail(404, "WALLET_NOT_FOUND");
    if (!isUuid(toId)) throw fail(404, "WALLET_NOT_FOUND");
    if (fromId === toId) throw fail(422, "SAME_WALLET");
    if (
      typeof amount !== "number" ||
      !Number.isInteger(amount) ||
      amount <= 0 ||
      amount > 50_000_000
    )
      throw fail(400, "INVALID_AMOUNT");

    const transferId = crypto.randomUUID(); // tạo một transferId mới cho giao dịch này

    const client = await this.db.connect();
    try {
      await client.query("BEGIN");

      // Khoá CẢ HAI ví ngay từ đầu, luôn theo cùng một thứ tự (ORDER BY id).
      // Nếu A→B khoá B trước còn B→A khoá A trước thì hai bên chờ nhau mãi -> deadlock.
      // Khoá theo thứ tự cố định thì request đến sau chỉ việc xếp hàng chờ.
      const { rows: locked } = await client.query(
        "SELECT id, balance FROM wallets WHERE id IN ($1, $2) ORDER BY id FOR UPDATE",
        [fromId, toId],
      );
      if (locked.length < 2) throw fail(404, "WALLET_NOT_FOUND");

      // Đã giữ khoá nên số dư đọc được không thể bị request khác đổi nữa
      const from = locked.find((w) => w.id === fromId)!;
      if (from.balance < amount) throw fail(422, "INSUFFICIENT_FUNDS");

      // Trừ tiền ví gửi
      const { rows: rowsWithdraw } = await client.query(
        "UPDATE wallets SET balance = balance - $1 WHERE id = $2 RETURNING id, balance",
        [amount, fromId],
      );
      await client.query(
        "INSERT INTO transactions(wallet_id, type, amount, balance_after, transfer_id) VALUES ($1, 'TRANSFER_OUT', $2, $3, $4)",
        [fromId, amount, rowsWithdraw[0].balance, transferId],
      );

      // Cộng tiền ví nhận
      const { rows: rowsDeposit } = await client.query(
        "UPDATE wallets SET balance = balance + $1 WHERE id = $2 RETURNING id, balance",
        [amount, toId],
      );
      await client.query(
        "INSERT INTO transactions(wallet_id, type, amount, balance_after, transfer_id) VALUES ($1, 'TRANSFER_IN', $2, $3, $4)",
        [toId, amount, rowsDeposit[0].balance, transferId],
      );

      await client.query("COMMIT");
      return { transferId, from: rowsWithdraw[0], to: rowsDeposit[0] };
    } catch (e) {
      await client.query("ROLLBACK");
      throw e; // ném lại đúng lỗi gốc (404/422 giữ nguyên, lỗi lạ thành 500), không đổi hết thành 422
    } finally {
      client.release();
    }
  }
}
