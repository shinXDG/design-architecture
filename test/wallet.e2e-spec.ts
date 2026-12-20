/**
 * BỘ TEST NGHIỆM THU CHẶNG 0
 * Đây là "đề bài dưới dạng code". Đừng sửa test cho xanh, hãy sửa code.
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

describe('Tạo và xem ví (đã làm mẫu, phải xanh ngay)', () => {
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

describe('TODO 1: Nạp tiền', () => {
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

describe('TODO 2: Rút tiền', () => {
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

describe('TODO 3: Chuyển tiền', () => {
  it('chuyển thành công: trừ ví gửi, cộng ví nhận', async () => {
    const a = await funded('An', 300_000);
    const b = await createWallet('Bình');
    const res = await transfer(a.id, b.id, 120_000).expect(201);
    expect(res.body).toEqual({
      transferId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      from: { id: a.id, balance: 180_000 },
      to: { id: b.id, balance: 120_000 },
    });
    expect(await balanceOf(a.id)).toBe(180_000);
    expect(await balanceOf(b.id)).toBe(120_000);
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

  it('[khó] 6 lần chuyển cùng lúc từ ví chỉ đủ cho 3 lần', async () => {
    const a = await funded('An', 300_000);
    const b = await createWallet('Bình');
    const results = await Promise.all(Array.from({ length: 6 }, () => transfer(a.id, b.id, 100_000)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 422)).toHaveLength(3);
    expect(await balanceOf(a.id)).toBe(0);
    expect(await balanceOf(b.id)).toBe(300_000);
  });

  it('[thử thách] A→B và B→A cùng lúc: không lỗi 500, tổng tiền được bảo toàn', async () => {
    const a = await funded('An', 500_000);
    const b = await funded('Bình', 500_000);
    const jobs = Array.from({ length: 10 }, (_, i) =>
      i % 2 ? transfer(a.id, b.id, 50_000) : transfer(b.id, a.id, 50_000),
    );
    const results = await Promise.all(jobs);
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(201));
    expect((await balanceOf(a.id)) + (await balanceOf(b.id))).toBe(1_000_000);
  });
});

describe('TODO 4: Lịch sử giao dịch', () => {
  it('ví mới có lịch sử rỗng', async () => {
    const w = await createWallet();
    expect((await http().get(`/wallets/${w.id}/transactions`).expect(200)).body).toEqual([]);
  });

  it('liệt kê mới nhất trước, có số dư sau mỗi giao dịch', async () => {
    const a = await createWallet('An');
    const b = await createWallet('Bình');
    await deposit(a.id, 200_000).expect(200);
    await withdraw(a.id, 50_000).expect(200);
    const t = (await transfer(a.id, b.id, 30_000).expect(201)).body;

    const list = (await http().get(`/wallets/${a.id}/transactions`).expect(200)).body;
    expect(list.map((x: any) => [x.type, x.amount, x.balanceAfter])).toEqual([
      ['TRANSFER_OUT', 30_000, 120_000],
      ['WITHDRAW', 50_000, 150_000],
      ['DEPOSIT', 200_000, 200_000],
    ]);
    expect(list[0].transferId).toBe(t.transferId);
    expect(list[2].transferId).toBeNull();
    expect(new Date(list[0].createdAt).toString()).not.toBe('Invalid Date');

    const received = (await http().get(`/wallets/${b.id}/transactions`).expect(200)).body;
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ type: 'TRANSFER_IN', amount: 30_000, balanceAfter: 30_000, transferId: t.transferId });
  });

  it('404 WALLET_NOT_FOUND khi ví không tồn tại', async () => {
    expect((await http().get(`/wallets/${UNKNOWN_ID}/transactions`).expect(404)).body.code).toBe('WALLET_NOT_FOUND');
  });
});
