import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotImplementedException,
  Param,
  Post,
} from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from './db.module';
import { fail, isUuid } from './errors';

/**
 * CHẶNG 0: cố tình viết theo cách đơn giản nhất.
 * Controller nhận request, kiểm tra dữ liệu, chạy SQL và trả kết quả, tất cả ở cùng một chỗ.
 * Chưa có service, chưa có repository, chưa có domain. Đừng tách lớp vội.
 *
 * Hai endpoint đầu đã làm sẵn làm mẫu. Phần còn lại bạn tự viết đến khi `npm run test:e2e` xanh.
 */
@Controller('wallets')
export class WalletsController {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  // ---------- MẪU: tạo ví ----------
  @Post()
  async create(@Body() body: { owner?: unknown }) {
    const owner = typeof body?.owner === 'string' ? body.owner.trim() : '';
    if (!owner) throw fail(400, 'INVALID_OWNER');

    const { rows } = await this.db.query(
      'INSERT INTO wallets(owner) VALUES ($1) RETURNING id, owner, balance',
      [owner],
    );
    return rows[0];
  }

  // ---------- MẪU: xem ví ----------
  @Get(':id')
  async get(@Param('id') id: string) {
    if (!isUuid(id)) throw fail(404, 'WALLET_NOT_FOUND');
    const { rows } = await this.db.query(
      'SELECT id, owner, balance FROM wallets WHERE id = $1',
      [id],
    );
    if (!rows[0]) throw fail(404, 'WALLET_NOT_FOUND');
    return rows[0];
  }

  // ---------- TODO 1: nạp tiền ----------
  // POST /wallets/:id/deposit   body: { amount }
  // 200 -> { id, owner, balance }  (số dư sau khi nạp)
  // Ghi thêm một dòng vào bảng transactions với type = 'DEPOSIT'.
  @Post(':id/deposit')
  @HttpCode(200)
  async deposit(@Param('id') id: string, @Body() body: { amount?: unknown }) {
    throw new NotImplementedException('TODO: nạp tiền');
  }

  // ---------- TODO 2: rút tiền ----------
  // POST /wallets/:id/withdraw  body: { amount }
  // 200 -> { id, owner, balance }
  // 422 INSUFFICIENT_FUNDS nếu không đủ tiền. Số dư không bao giờ được âm,
  // kể cả khi có nhiều request rút cùng lúc (có test cho trường hợp này).
  @Post(':id/withdraw')
  @HttpCode(200)
  async withdraw(@Param('id') id: string, @Body() body: { amount?: unknown }) {
    throw new NotImplementedException('TODO: rút tiền');
  }

  // ---------- TODO 4: lịch sử giao dịch ----------
  // GET /wallets/:id/transactions
  // 200 -> [{ type, amount, balanceAfter, transferId, createdAt }], mới nhất đứng đầu.
  @Get(':id/transactions')
  async transactions(@Param('id') id: string) {
    throw new NotImplementedException('TODO: lịch sử giao dịch');
  }
}
