/**
 * BỘ TEST NGHIỆM THU CHẶNG 1
 * Giữ nguyên toàn bộ hành vi của Chặng 0, cộng thêm: phí chuyển tiền và hạn mức rút mỗi ngày.
 * Các test bị thay đổi so với Chặng 0 có đánh dấu [ĐỔI]; test mới có đánh dấu [MỚI].
 * Chạy: npm run test:e2e   (cần Postgres đang chạy: npm run db:up)
 */
import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PG_POOL } from '../src/db.module';

let app: INestApplication;
let db: Pool;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  app = await NestFactory.create(AppModule, { logger: false });
  await app.init();
  db = app.get(PG_POOL);
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await db.query('TRUNCATE transactions, wallets RESTART IDENTITY CASCADE');
});

// ---------- tiện ích ----------
const createWallet = async (owner = 'An') => (await http().post('/wallets').send({ owner }).expect(201)).body;
const balanceOf = async (id: string) => (await http().get(`/wallets/${id}`).expect(200)).body.balance;
const deposit = (id: string, amount: unknown) => http().post(`/wallets/${id}/deposit`).send({ amount });
const withdraw = (id: string, amount: unknown) => http().post(`/wallets/${id}/withdraw`).send({ amount });
const transfer = (fromId: string, toId: string, amount: unknown) =>
  http().post('/transfers').send({ fromId, toId, amount });
const funded = async (owner: string, amount: number) => {
  const w = await createWallet(owner);
  await deposit(w.id, amount).expect(200);
  return w;
};
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
const BAD_AMOUNTS: unknown[] = [0, -5000, 1.5, '1000', null, undefined, 50_000_001];

describe('Tạo và xem ví', () => {
  it('tạo ví mới với số dư 0', async () => {
    const w = await createWallet('Bình');
    expect(w).toEqual({ id: expect.any(String), owner: 'Bình', balance: 0 });
    expect(await balanceOf(w.id)).toBe(0);
  });

  it('400 INVALID_OWNER khi thiếu tên chủ ví', async () => {
    const res = await http().post('/wallets').send({ owner: '   ' }).expect(400);
    expect(res.body.code).toBe('INVALID_OWNER');
  });

  it('404 WALLET_NOT_FOUND với id không tồn tại hoặc sai định dạng', async () => {
    expect((await http().get(`/wallets/${UNKNOWN_ID}`).expect(404)).body.code).toBe('WALLET_NOT_FOUND');
    expect((await http().get('/wallets/abc').expect(404)).body.code).toBe('WALLET_NOT_FOUND');
  });
});

describe('Nạp tiền', () => {
  it('nạp tiền làm tăng số dư', async () => {
    const w = await createWallet();
    const res = await deposit(w.id, 100_000).expect(200);
    expect(res.body).toEqual({ id: w.id, owner: 'An', balance: 100_000 });
    await deposit(w.id, 50_000).expect(200);
    expect(await balanceOf(w.id)).toBe(150_000);
  });

  it.each(BAD_AMOUNTS)('400 INVALID_AMOUNT với amount = %p', async (amount) => {
    const w = await createWallet();
    const res = await deposit(w.id, amount).expect(400);
    expect(res.body.code).toBe('INVALID_AMOUNT');
    expect(await balanceOf(w.id)).toBe(0);
  });

  it('404 WALLET_NOT_FOUND khi ví không tồn tại', async () => {
    expect((await deposit(UNKNOWN_ID, 1000).expect(404)).body.code).toBe('WALLET_NOT_FOUND');
  });
});

describe('Rút tiền', () => {
  it('rút trong phạm vi số dư', async () => {
    const w = await funded('An', 200_000);
    const res = await withdraw(w.id, 80_000).expect(200);
    expect(res.body.balance).toBe(120_000);
  });

  it('rút đúng bằng số dư thì còn 0', async () => {
    const w = await funded('An', 70_000);
    await withdraw(w.id, 70_000).expect(200);
    expect(await balanceOf(w.id)).toBe(0);
  });

  it('422 INSUFFICIENT_FUNDS khi rút quá số dư, số dư giữ nguyên', async () => {
    const w = await funded('An', 50_000);
    const res = await withdraw(w.id, 50_001).expect(422);
    expect(res.body.code).toBe('INSUFFICIENT_FUNDS');
    expect(await balanceOf(w.id)).toBe(50_000);
  });

  it.each(BAD_AMOUNTS)('400 INVALID_AMOUNT với amount = %p', async (amount) => {
    const w = await funded('An', 100_000);
    expect((await withdraw(w.id, amount).expect(400)).body.code).toBe('INVALID_AMOUNT');
  });

  it('404 WALLET_NOT_FOUND khi ví không tồn tại', async () => {
    expect((await withdraw(UNKNOWN_ID, 1000).expect(404)).body.code).toBe('WALLET_NOT_FOUND');
  });

  it('[khó] 10 request rút cùng lúc: số dư không bao giờ âm', async () => {
    const w = await funded('An', 500_000);
    const results = await Promise.all(Array.from({ length: 10 }, () => withdraw(w.id, 100_000)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 200)).toHaveLength(5);
    expect(statuses.filter((s) => s === 422)).toHaveLength(5);
    expect(await balanceOf(w.id)).toBe(0);
  });
});

describe('Chuyển tiền', () => {
  it('[ĐỔI] chuyển thành công: ví gửi bị trừ cả tiền chuyển lẫn phí, ví nhận được đủ tiền', async () => {
    const a = await funded('An', 300_000);
    const b = await createWallet('Bình');
    const res = await transfer(a.id, b.id, 120_000).expect(201);
    expect(res.body).toEqual({
      transferId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      amount: 120_000,
      fee: 2_000,
      from: { id: a.id, balance: 178_000 },
      to: { id: b.id, balance: 120_000 },
    });
    expect(await balanceOf(a.id)).toBe(178_000);
    expect(await balanceOf(b.id)).toBe(120_000);
  });

  it.each([
    [100_000, 2_000],        // 0,5% = 500, thấp hơn mức tối thiểu
    [400_000, 2_000],        // 0,5% = 2.000, đúng mức tối thiểu
    [1_000_000, 5_000],
    [1_234_567, 6_173],      // 6.172,835 làm tròn lên
    [10_000_000, 50_000],    // đúng mức tối đa
    [20_000_000, 50_000],    // 0,5% = 100.000, bị chặn ở mức tối đa
  ])('[MỚI] chuyển %p thì phí là %p', async (amount, fee) => {
    const a = await funded('An', 50_000_000);
    const b = await createWallet('Bình');
    const res = await transfer(a.id, b.id, amount).expect(201);
    expect(res.body.fee).toBe(fee);
    expect(res.body.from.balance).toBe(50_000_000 - amount - fee);
  });

  it('[MỚI] số dư phải đủ cho cả tiền chuyển lẫn phí', async () => {
    const a = await funded('An', 102_000);
    const b = await createWallet('Bình');
    await transfer(a.id, b.id, 100_000).expect(201);
    expect(await balanceOf(a.id)).toBe(0);

    const c = await funded('Cường', 101_999);
    expect((await transfer(c.id, b.id, 100_000).expect(422)).body.code).toBe('INSUFFICIENT_FUNDS');
    expect(await balanceOf(c.id)).toBe(101_999);
  });

  it('422 SAME_WALLET khi tự chuyển cho chính mình', async () => {
    const a = await funded('An', 100_000);
    expect((await transfer(a.id, a.id, 1000).expect(422)).body.code).toBe('SAME_WALLET');
  });

  it('422 INSUFFICIENT_FUNDS: không ví nào thay đổi, không có giao dịch nào được ghi', async () => {
    const a = await funded('An', 10_000);
    const b = await createWallet('Bình');
    expect((await transfer(a.id, b.id, 10_001).expect(422)).body.code).toBe('INSUFFICIENT_FUNDS');
    expect(await balanceOf(a.id)).toBe(10_000);
    expect(await balanceOf(b.id)).toBe(0);
    const { rows } = await db.query("SELECT count(*)::int AS n FROM transactions WHERE type LIKE 'TRANSFER%'");
    expect(rows[0].n).toBe(0);
  });

  it('404 WALLET_NOT_FOUND khi ví nhận không tồn tại: ví gửi KHÔNG bị trừ tiền', async () => {
    const a = await funded('An', 100_000);
    expect((await transfer(a.id, UNKNOWN_ID, 1000).expect(404)).body.code).toBe('WALLET_NOT_FOUND');
    expect(await balanceOf(a.id)).toBe(100_000);
  });

  it('404 WALLET_NOT_FOUND khi ví gửi không tồn tại', async () => {
    const b = await createWallet('Bình');
    expect((await transfer(UNKNOWN_ID, b.id, 1000).expect(404)).body.code).toBe('WALLET_NOT_FOUND');
  });

  it.each(BAD_AMOUNTS)('400 INVALID_AMOUNT với amount = %p', async (amount) => {
    const a = await funded('An', 100_000);
    const b = await createWallet('Bình');
    expect((await transfer(a.id, b.id, amount).expect(400)).body.code).toBe('INVALID_AMOUNT');
  });

  it('[ĐỔI][khó] 6 lần chuyển cùng lúc từ ví chỉ đủ cho 2 lần (mỗi lần tốn 100.000 + 2.000 phí)', async () => {
    const a = await funded('An', 300_000);
    const b = await createWallet('Bình');
    const results = await Promise.all(Array.from({ length: 6 }, () => transfer(a.id, b.id, 100_000)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(results.filter((r) => r.status === 422)).toHaveLength(4);
    expect(await balanceOf(a.id)).toBe(96_000);
    expect(await balanceOf(b.id)).toBe(200_000);
  });

  it('[ĐỔI][thử thách] A→B và B→A cùng lúc: không lỗi 500, tổng tiền chỉ giảm đúng bằng tổng phí', async () => {
    const a = await funded('An', 500_000);
    const b = await funded('Bình', 500_000);
    const jobs = Array.from({ length: 10 }, (_, i) =>
      i % 2 ? transfer(a.id, b.id, 50_000) : transfer(b.id, a.id, 50_000),
    );
    const results = await Promise.all(jobs);
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(201));
    expect((await balanceOf(a.id)) + (await balanceOf(b.id))).toBe(1_000_000 - 10 * 2_000);
  });
});

describe('Lịch sử giao dịch', () => {
  it('ví mới có lịch sử rỗng', async () => {
    const w = await createWallet();
    expect((await http().get(`/wallets/${w.id}/transactions`).expect(200)).body).toEqual([]);
  });

  it('[ĐỔI] liệt kê mới nhất trước; phí là một dòng TRANSFER_FEE riêng', async () => {
    const a = await createWallet('An');
    const b = await createWallet('Bình');
    await deposit(a.id, 200_000).expect(200);
    await withdraw(a.id, 50_000).expect(200);
    const t = (await transfer(a.id, b.id, 30_000).expect(201)).body;

    const list = (await http().get(`/wallets/${a.id}/transactions`).expect(200)).body;
    expect(list.map((x: any) => [x.type, x.amount, x.balanceAfter])).toEqual([
      ['TRANSFER_FEE', 2_000, 118_000],
      ['TRANSFER_OUT', 30_000, 120_000],
      ['WITHDRAW', 50_000, 150_000],
      ['DEPOSIT', 200_000, 200_000],
    ]);
    expect(list[0].transferId).toBe(t.transferId);
    expect(list[1].transferId).toBe(t.transferId);
    expect(list[3].transferId).toBeNull();
    expect(new Date(list[0].createdAt).toString()).not.toBe('Invalid Date');

    const received = (await http().get(`/wallets/${b.id}/transactions`).expect(200)).body;
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ type: 'TRANSFER_IN', amount: 30_000, balanceAfter: 30_000, transferId: t.transferId });
  });

  it('404 WALLET_NOT_FOUND khi ví không tồn tại', async () => {
    expect((await http().get(`/wallets/${UNKNOWN_ID}/transactions`).expect(404)).body.code).toBe('WALLET_NOT_FOUND');
  });
});

describe('[MỚI] Hạn mức rút mỗi ngày', () => {
  it('tổng tiền rút trong một ngày tối đa 10.000.000', async () => {
    const w = await funded('An', 30_000_000);
    await withdraw(w.id, 6_000_000).expect(200);
    await withdraw(w.id, 4_000_000).expect(200);
    const res = await withdraw(w.id, 1).expect(422);
    expect(res.body.code).toBe('DAILY_LIMIT_EXCEEDED');
    expect(await balanceOf(w.id)).toBe(20_000_000);
  });

  it('một lần rút vượt hạn mức bị từ chối ngay', async () => {
    const w = await funded('An', 30_000_000);
    expect((await withdraw(w.id, 10_000_001).expect(422)).body.code).toBe('DAILY_LIMIT_EXCEEDED');
  });

  it('hạn mức tính riêng cho từng ví', async () => {
    const a = await funded('An', 20_000_000);
    const b = await funded('Bình', 20_000_000);
    await withdraw(a.id, 10_000_000).expect(200);
    await withdraw(b.id, 10_000_000).expect(200);
  });

  it('chuyển tiền KHÔNG tính vào hạn mức rút', async () => {
    const a = await funded('An', 30_000_000);
    const b = await createWallet('Bình');
    await transfer(a.id, b.id, 15_000_000).expect(201);
    await withdraw(a.id, 10_000_000).expect(200);
  });

  // Trường hợp qua ngày mới (00:00 giờ Việt Nam) KHÔNG kiểm tra ở đây, vì e2e không điều khiển được đồng hồ.
  // Bạn phải viết unit test cho nó trong src/, với một đồng hồ giả. Xem README-CHANG-1.md.
});
