/**
 * BỘ TEST NGHIỆM THU CHẶNG 2
 * Giữ nguyên toàn bộ hành vi của Chặng 1, cộng thêm:
 *   - kênh vào thứ hai: lệnh CLI (src/cli.ts) dùng lại đúng các use case của HTTP,
 *   - email báo chuyển tiền, gửi qua Outbox (ghi trong cùng transaction, relay gửi sau).
 * Test mới có đánh dấu [MỚI]. Không có test nào của Chặng 1 bị đổi.
 *
 * Bộ test này import 3 "hợp đồng" từ code của bạn (xem README-CHANG-2.md, mục 3):
 *   src/wallet/core/ports/out/EmailSender.ts        EMAIL_SENDER, EmailSender, EmailMessage
 *   src/wallet/core/ports/in/RelayOutboxUseCase.ts  RELAY_OUTBOX_USE_CASE, RelayOutboxUseCase
 *   src/cli.ts                                      runCli
 * Chưa có 3 file này thì cả bộ test không biên dịch được: hãy tạo chúng trước (Bước 2).
 *
 * Chạy: npm run test:e2e   (cần Postgres đang chạy và đã chạy db/002-chang-2.sql của bạn)
 */
import 'reflect-metadata';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { runCli } from '../src/cli';
import { PG_POOL } from '../src/db.module';
import { RELAY_OUTBOX_USE_CASE, RelayOutboxUseCase } from '../src/wallet/core/ports/in/RelayOutboxUseCase';
import { EMAIL_SENDER, EmailMessage, EmailSender } from '../src/wallet/core/ports/out/EmailSender';

/**
 * Email server giả, thay cho adapter thật qua DI (overrideProvider).
 * - attempts: mọi lần relay gọi send(), kể cả lần lỗi
 * - delivered: những lần gửi thành công
 */
class FakeEmailSender implements EmailSender {
  attempts: EmailMessage[] = [];
  delivered: EmailMessage[] = [];
  down = false; // true: mọi lần gửi đều lỗi, như SMTP sập
  rejects = new Set<string>(); // địa chỉ luôn gửi lỗi
  delayMs = 0;

  async send(message: EmailMessage): Promise<void> {
    this.attempts.push(message);
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.down || this.rejects.has(message.to)) throw new Error(`SMTP lỗi khi gửi tới ${message.to}`);
    this.delivered.push(message);
  }

  reset() {
    this.attempts = [];
    this.delivered = [];
    this.down = false;
    this.rejects.clear();
    this.delayMs = 0;
  }
}

let app: INestApplication;
let db: Pool;
let relay: RelayOutboxUseCase;
const mail = new FakeEmailSender();
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EMAIL_SENDER)
    .useValue(mail)
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  db = app.get(PG_POOL);
  relay = app.get(RELAY_OUTBOX_USE_CASE);
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await db.query('TRUNCATE transactions, wallets, outbox RESTART IDENTITY CASCADE');
  mail.reset();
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

// =====================================================================
//                              CHẶNG 2
// =====================================================================

const createWalletWithEmail = async (owner: string, email: unknown) =>
  (await http().post('/wallets').send({ owner, email }).expect(201)).body;
const fundedWithEmail = async (owner: string, email: string, amount: number) => {
  const w = await createWalletWithEmail(owner, email);
  await deposit(w.id, amount).expect(200);
  return w;
};
const countRows = async (sql: string) => (await db.query(sql)).rows[0].n as number;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const recipients = (list: EmailMessage[]) => list.map((m) => m.to).sort();

/** Chạy CLI ngay trong tiến trình test, gom lại những gì nó in ra. */
const cli = async (...argv: string[]) => {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });
  return { code, out, err };
};
/** CLI báo lỗi nghiệp vụ: exit 2, một dòng JSON { code } ra err, không in gì ra out. */
const expectCliError = (r: { code: number; out: string[]; err: string[] }, code: string) => {
  expect(r.code).toBe(2);
  expect(r.out).toEqual([]);
  expect(r.err).toHaveLength(1);
  expect(JSON.parse(r.err[0])).toEqual({ code });
};

describe('[MỚI] Ví có email', () => {
  it('tạo ví kèm email: phản hồi giữ nguyên dạng cũ, API không trả email ra ngoài', async () => {
    const w = await createWalletWithEmail('An', 'an@vi.vn');
    expect(w).toEqual({ id: expect.any(String), owner: 'An', balance: 0 });
    expect((await http().get(`/wallets/${w.id}`).expect(200)).body).toEqual(w);
  });

  it('email là tuỳ chọn: không gửi hoặc gửi null đều tạo ví bình thường', async () => {
    await createWallet('An');
    await createWalletWithEmail('Bình', null);
    expect(await countRows('SELECT count(*)::int AS n FROM wallets')).toBe(2);
  });

  it.each(['', '   ', 'an', 'an@', '@vi.vn', 'an @vi.vn', 'an@vi', 123, true, ['an@vi.vn']])(
    '400 INVALID_EMAIL với email = %p, không ví nào được tạo',
    async (email) => {
      const res = await http().post('/wallets').send({ owner: 'An', email }).expect(400);
      expect(res.body.code).toBe('INVALID_EMAIL');
      expect(await countRows('SELECT count(*)::int AS n FROM wallets')).toBe(0);
    },
  );
});

describe('[MỚI] Email báo chuyển tiền qua Outbox', () => {
  it('chuyển thành công: email KHÔNG gửi trong request, chỉ gửi khi relay chạy, mỗi bên một email', async () => {
    const a = await fundedWithEmail('An', 'an@vi.vn', 300_000);
    const b = await createWalletWithEmail('Bình', 'binh@vi.vn');
    const t = (await transfer(a.id, b.id, 100_000).expect(201)).body;

    await sleep(300);
    expect(mail.attempts).toHaveLength(0); // app HTTP không tự gửi, kể cả chạy ngầm

    expect(await relay.relayOnce()).toEqual({ sent: 2, failed: 0 });
    expect(recipients(mail.delivered)).toEqual(['an@vi.vn', 'binh@vi.vn']);
    for (const m of mail.delivered) {
      expect(m.text).toContain(t.transferId); // để người dùng đối chiếu với lịch sử giao dịch
      expect(m.subject.trim()).not.toBe('');
    }
    expect(new Set(mail.delivered.map((m) => m.messageId)).size).toBe(2);

    // Gửi rồi thì thôi: relay chạy lại không gửi trùng
    expect(await relay.relayOnce()).toEqual({ sent: 0, failed: 0 });
    expect(mail.delivered).toHaveLength(2);
  });

  it('chỉ ví có email mới nhận email', async () => {
    const a = await funded('An', 300_000); // không có email
    const b = await createWalletWithEmail('Bình', 'binh@vi.vn');
    await transfer(a.id, b.id, 100_000).expect(201);
    expect(await relay.relayOnce()).toEqual({ sent: 1, failed: 0 });
    expect(recipients(mail.delivered)).toEqual(['binh@vi.vn']);
  });

  it('chuyển thất bại thì không có email nào; nạp và rút không gửi email', async () => {
    const a = await fundedWithEmail('An', 'an@vi.vn', 10_000);
    const b = await createWalletWithEmail('Bình', 'binh@vi.vn');
    await transfer(a.id, b.id, 10_000).expect(422); // thiếu tiền cho phí
    await transfer(a.id, a.id, 1_000).expect(422);
    await transfer(a.id, UNKNOWN_ID, 1_000).expect(404);
    await transfer(a.id, b.id, 1.5).expect(400);
    await withdraw(a.id, 5_000).expect(200);

    expect(await relay.relayOnce()).toEqual({ sent: 0, failed: 0 });
    expect(mail.attempts).toHaveLength(0);
  });

  it('email server sập KHÔNG làm hỏng chuyển tiền; relay thử lại sau, giữ nguyên messageId', async () => {
    const a = await fundedWithEmail('An', 'an@vi.vn', 300_000);
    const b = await createWalletWithEmail('Bình', 'binh@vi.vn');
    mail.down = true;

    await transfer(a.id, b.id, 100_000).expect(201);
    expect(await balanceOf(a.id)).toBe(198_000);

    expect(await relay.relayOnce()).toEqual({ sent: 0, failed: 2 });
    expect(mail.delivered).toHaveLength(0);
    const firstIds = mail.attempts.map((m) => m.messageId).sort();

    mail.down = false;
    expect(await relay.relayOnce()).toEqual({ sent: 2, failed: 0 });
    // Lần thử lại là CÙNG một email, không phải email mới: bên nhận dựa vào messageId để bỏ bản trùng
    expect(mail.delivered.map((m) => m.messageId).sort()).toEqual(firstIds);
  });

  it('[khó] không ghi được outbox thì chuyển tiền bị huỷ hoàn toàn (tiền và email đi cùng nhau)', async () => {
    const a = await fundedWithEmail('An', 'an@vi.vn', 300_000);
    const b = await createWalletWithEmail('Bình', 'binh@vi.vn');

    await db.query('ALTER TABLE outbox RENAME TO outbox_tam_tat');
    try {
      await transfer(a.id, b.id, 100_000).expect(500);
    } finally {
      await db.query('ALTER TABLE outbox_tam_tat RENAME TO outbox');
    }

    expect(await balanceOf(a.id)).toBe(300_000);
    expect(await balanceOf(b.id)).toBe(0);
    expect(await countRows("SELECT count(*)::int AS n FROM transactions WHERE type LIKE 'TRANSFER%'")).toBe(0);
    expect(await relay.relayOnce()).toEqual({ sent: 0, failed: 0 });
  });

  it('[khó] một email lỗi mãi không chặn email khác; thử tối đa 5 lần rồi bỏ', async () => {
    const a = await fundedWithEmail('An', 'an@vi.vn', 1_000_000);
    const b = await createWalletWithEmail('Bình', 'hong@vi.vn');
    const c = await createWalletWithEmail('Cường', 'cuong@vi.vn');
    mail.rejects.add('hong@vi.vn');

    await transfer(a.id, b.id, 100_000).expect(201); // an@ + hong@
    await transfer(a.id, c.id, 100_000).expect(201); // an@ + cuong@

    const results = [];
    for (let i = 0; i < 7; i++) results.push(await relay.relayOnce());

    expect(results).toEqual([
      { sent: 3, failed: 1 },
      { sent: 0, failed: 1 },
      { sent: 0, failed: 1 },
      { sent: 0, failed: 1 },
      { sent: 0, failed: 1 }, // lần thử thứ 5 của hong@
      { sent: 0, failed: 0 }, // từ đây không thử hong@ nữa
      { sent: 0, failed: 0 },
    ]);
    expect(recipients(mail.delivered)).toEqual(['an@vi.vn', 'an@vi.vn', 'cuong@vi.vn']);
    expect(mail.attempts.filter((m) => m.to === 'hong@vi.vn')).toHaveLength(5);
  });

  it('[thử thách] hai relay chạy cùng lúc: mỗi email được gửi đúng một lần', async () => {
    const a = await fundedWithEmail('An', 'an@vi.vn', 5_000_000);
    const b = await createWalletWithEmail('Bình', 'binh@vi.vn');
    for (let i = 0; i < 10; i++) await transfer(a.id, b.id, 100_000).expect(201);
    mail.delayMs = 20; // gửi email chậm, để hai relay chắc chắn chạy chồng lên nhau

    const [r1, r2] = await Promise.all([relay.relayOnce(), relay.relayOnce()]);

    expect(r1.sent + r2.sent).toBe(20);
    expect(r1.failed + r2.failed).toBe(0);
    expect(mail.attempts).toHaveLength(20);
    expect(new Set(mail.delivered.map((m) => m.messageId)).size).toBe(20);
  });
});

describe('[MỚI] Lệnh CLI cho đội vận hành', () => {
  it('show: in ví dạng JSON một dòng, exit 0', async () => {
    const w = await funded('An', 70_000);
    const r = await cli('show', w.id);
    expect(r.code).toBe(0);
    expect(r.err).toEqual([]);
    expect(r.out).toHaveLength(1);
    expect(JSON.parse(r.out[0])).toEqual({ id: w.id, owner: 'An', balance: 70_000 });
  });

  it('deposit và withdraw: kết quả giống HTTP, ghi vào cùng database', async () => {
    const w = await createWallet('An');
    const d = await cli('deposit', w.id, '500000');
    expect(d.code).toBe(0);
    expect(JSON.parse(d.out[0])).toEqual({ id: w.id, owner: 'An', balance: 500_000 });

    const r = await cli('withdraw', w.id, '120000');
    expect(JSON.parse(r.out[0])).toEqual({ id: w.id, owner: 'An', balance: 380_000 });
    expect(await balanceOf(w.id)).toBe(380_000);

    const list = (await http().get(`/wallets/${w.id}/transactions`).expect(200)).body;
    expect(list.map((x: any) => x.type)).toEqual(['WITHDRAW', 'DEPOSIT']);
  });

  it('transfer: có phí như HTTP, và email vào outbox để relay gửi', async () => {
    const a = await fundedWithEmail('An', 'an@vi.vn', 300_000);
    const b = await createWalletWithEmail('Bình', 'binh@vi.vn');
    const r = await cli('transfer', a.id, b.id, '100000');
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out[0])).toEqual({
      transferId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      amount: 100_000,
      fee: 2_000,
      from: { id: a.id, balance: 198_000 },
      to: { id: b.id, balance: 100_000 },
    });

    // CLI chỉ ghi outbox; relay của tiến trình khác (ở đây là app HTTP) gửi đi
    expect(mail.attempts).toHaveLength(0);
    expect(await relay.relayOnce()).toEqual({ sent: 2, failed: 0 });
  });

  it('lỗi nghiệp vụ: exit 2, in {"code"} ra err', async () => {
    const a = await funded('An', 10_000);
    const b = await createWallet('Bình');
    expectCliError(await cli('transfer', a.id, b.id, '10000'), 'INSUFFICIENT_FUNDS');
    expectCliError(await cli('transfer', a.id, a.id, '1000'), 'SAME_WALLET');
    expectCliError(await cli('show', UNKNOWN_ID), 'WALLET_NOT_FOUND');
    expectCliError(await cli('show', 'abc'), 'WALLET_NOT_FOUND');
    expectCliError(await cli('withdraw', a.id, '10001'), 'INSUFFICIENT_FUNDS');
    expect(await balanceOf(a.id)).toBe(10_000);
  });

  it.each(['abc', '1.5', '-5', '1e5', '0x10', '0', '50000001', '', '10 000'])(
    'amount %p trên dòng lệnh → INVALID_AMOUNT, số dư không đổi',
    async (amount) => {
      const w = await funded('An', 100_000);
      expectCliError(await cli('deposit', w.id, amount), 'INVALID_AMOUNT');
      expect(await balanceOf(w.id)).toBe(100_000);
    },
  );

  it('hạn mức rút ngày dùng chung giữa HTTP và CLI', async () => {
    const a = await funded('An', 30_000_000);
    await withdraw(a.id, 10_000_000).expect(200);
    expectCliError(await cli('withdraw', a.id, '1'), 'DAILY_LIMIT_EXCEEDED');

    const b = await funded('Bình', 30_000_000);
    expect((await cli('withdraw', b.id, '10000000')).code).toBe(0);
    expect((await withdraw(b.id, 1).expect(422)).body.code).toBe('DAILY_LIMIT_EXCEEDED');
  });

  it.each([[[]], [['fly']], [['show']], [['transfer', UNKNOWN_ID, UNKNOWN_ID]], [['deposit', UNKNOWN_ID, '1', '2']]])(
    'sai cú pháp %p → exit 1, in hướng dẫn ra err',
    async (argv) => {
      const r = await cli(...argv);
      expect(r.code).toBe(1);
      expect(r.out).toEqual([]);
      expect(r.err.join('\n').trim()).not.toBe('');
    },
  );

  it('[khó] chạy như một tiến trình thật: in kết quả rồi TỰ THOÁT (không treo vì quên đóng kết nối DB)', async () => {
    const w = await funded('An', 42_000);
    const root = join(__dirname, '..');
    const r = spawnSync(
      process.execPath,
      [require.resolve('ts-node/dist/bin.js'), '--transpile-only', 'src/cli.ts', 'show', w.id],
      // Bình thường chỉ mất khoảng 0,3 giây. pg tự đóng kết nối rảnh sau 10 giây,
      // nên quên đóng pool thì tiến trình vẫn thoát, nhưng chậm hơn hẳn và bị coi là treo.
      { cwd: root, env: process.env, encoding: 'utf8', timeout: 6_000 },
    );
    expect(r.error).toBeUndefined(); // có lỗi ETIMEDOUT tức là tiến trình không tự thoát
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout.trim())).toEqual({ id: w.id, owner: 'An', balance: 42_000 });
  }, 15_000);
});
