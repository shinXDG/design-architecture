import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotImplementedException,
  Param,
  Post,
} from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "./db.module";
import { fail, isUuid } from "./errors";

/**
 * CHẶNG 0: cố tình viết theo cách đơn giản nhất.
 * Controller nhận request, kiểm tra dữ liệu, chạy SQL và trả kết quả, tất cả ở cùng một chỗ.
 * Chưa có service, chưa có repository, chưa có domain. Đừng tách lớp vội.
 *
 * Hai endpoint đầu đã làm sẵn làm mẫu. Phần còn lại bạn tự viết đến khi `npm run test:e2e` xanh.
 */
@Controller("wallets")
export class WalletsController {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  // ---------- MẪU: tạo ví ----------
  @Post()
  async create(@Body() body: { owner?: unknown }) {
    const owner = typeof body?.owner === "string" ? body.owner.trim() : "";
    if (!owner) throw fail(400, "INVALID_OWNER");

    const { rows } = await this.db.query(
      "INSERT INTO wallets(owner) VALUES ($1) RETURNING id, owner, balance",
      [owner],
    );
    return rows[0];
  }

  // ---------- MẪU: xem ví ----------
  @Get(":id")
  async get(@Param("id") id: string) {
    if (!isUuid(id)) throw fail(404, "WALLET_NOT_FOUND");
    const { rows } = await this.db.query(
      "SELECT id, owner, balance FROM wallets WHERE id = $1",
      [id],
    );
    if (!rows[0]) throw fail(404, "WALLET_NOT_FOUND");
    return rows[0];
  }

  // ---------- TODO 1: nạp tiền ----------
  // POST /wallets/:id/deposit   body: { amount }
  // 200 -> { id, owner, balance }  (số dư sau khi nạp)
  // Ghi thêm một dòng vào bảng transactions với type = 'DEPOSIT'.
  @Post(":id/deposit")
  @HttpCode(200)
  async deposit(@Param("id") id: string, @Body() body: { amount?: unknown }) {
    if (!isUuid(id)) throw fail(404, "WALLET_NOT_FOUND");
    const amount = body?.amount;
    // Phải là số nguyên VND dương (không nhận chuỗi, số lẻ), tối đa 50 triệu một lần
    if (
      typeof amount !== "number" ||
      !Number.isInteger(amount) ||
      amount <= 0 ||
      amount > 50_000_000
    )
      throw fail(400, "INVALID_AMOUNT");

    const client = await this.db.connect();
    try {
      await client.query("BEGIN");

      // Cộng thẳng trong SQL và lấy số dư mới luôn, không SELECT trước rồi cộng ở JS
      const { rows } = await client.query(
        "UPDATE wallets SET balance = balance + $1 WHERE id = $2 RETURNING id, owner, balance",
        [amount, id],
      );
      if (!rows[0]) throw fail(404, "WALLET_NOT_FOUND"); // catch bên dưới sẽ ROLLBACK

      await client.query(
        "INSERT INTO transactions(wallet_id, type, amount, balance_after) VALUES ($1, 'DEPOSIT', $2, $3)",
        [id, amount, rows[0].balance],
      );

      await client.query("COMMIT");
      return rows[0];
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }

  // ---------- TODO 2: rút tiền ----------
  // POST /wallets/:id/withdraw  body: { amount }
  // 200 -> { id, owner, balance }
  // 422 INSUFFICIENT_FUNDS nếu không đủ tiền. Số dư không bao giờ được âm,
  // kể cả khi có nhiều request rút cùng lúc (có test cho trường hợp này).
  @Post(":id/withdraw")
  @HttpCode(200)
  async withdraw(@Param("id") id: string, @Body() body: { amount?: unknown }) {
    if (!isUuid(id)) throw fail(404, "WALLET_NOT_FOUND");
    const amount = body?.amount;
    // Phải là số nguyên VND dương (không nhận chuỗi, số lẻ), tối đa 50 triệu một lần
    if (
      typeof amount !== "number" ||
      !Number.isInteger(amount) ||
      amount <= 0 ||
      amount > 50_000_000
    )
      throw fail(400, "INVALID_AMOUNT");

    const client = await this.db.connect();
    try {
      await client.query("BEGIN");

      // Trừ thẳng trong SQL, điều kiện balance >= $1 do DB kiểm tra nên không bị race
      const { rows } = await client.query(
        "UPDATE wallets SET balance = balance - $1 WHERE id = $2 AND balance >= $1 RETURNING id, owner, balance",
        [amount, id],
      );
      if (!rows[0]) {
        // Không có dòng nào được cập nhật: hoặc ví không tồn tại, hoặc không đủ tiền
        const { rowCount } = await client.query("SELECT 1 FROM wallets WHERE id = $1", [id]);
        throw rowCount
          ? fail(422, "INSUFFICIENT_FUNDS")
          : fail(404, "WALLET_NOT_FOUND"); // catch bên dưới sẽ ROLLBACK
      }

      await client.query(
        "INSERT INTO transactions(wallet_id, type, amount, balance_after) VALUES ($1, 'WITHDRAW', $2, $3)",
        [id, amount, rows[0].balance],
      );

      await client.query("COMMIT");
      return rows[0];
    } catch (e) {
      await client.query("ROLLBACK");
      throw e; // ném lại lỗi gốc: 404/422 giữ nguyên, lỗi DB thành 500
    } finally {
      client.release();
    }
  }

  // ---------- TODO 4: lịch sử giao dịch ----------
  // GET /wallets/:id/transactions
  // 200 -> [{ type, amount, balanceAfter, transferId, createdAt }], mới nhất đứng đầu.
  @Get(":id/transactions")
  async transactions(@Param("id") id: string) {
    if (!isUuid(id)) throw fail(404, "WALLET_NOT_FOUND");
    const { rows: walletRows } = await this.db.query(
      "SELECT id, owner, balance FROM wallets WHERE id = $1",
      [id],
    );
    if (!walletRows[0]) throw fail(404, "WALLET_NOT_FOUND");

    const { rows } = await this.db.query(
      "SELECT type, amount, balance_after, transfer_id, created_at FROM transactions WHERE wallet_id = $1 ORDER BY id DESC",
      [id],
    );
    if (!rows[0]) return [];
    return rows.map((row) => ({
      type: row.type,
      amount: row.amount,
      balanceAfter: row.balance_after,
      transferId: row.transfer_id,
      createdAt: row.created_at,
    }));
  }
}
