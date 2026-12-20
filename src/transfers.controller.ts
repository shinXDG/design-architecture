import { Body, Controller, Inject, NotImplementedException, Post } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from './db.module';
import { fail, isUuid } from './errors';

@Controller('transfers')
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
  async transfer(@Body() body: { fromId?: unknown; toId?: unknown; amount?: unknown }) {
    throw new NotImplementedException('TODO: chuyển tiền');
  }
}
