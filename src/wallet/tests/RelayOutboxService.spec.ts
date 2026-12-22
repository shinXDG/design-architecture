import { InMemoryUnitOfWork } from "../adapters/out/in-memory/InMemoryUnitOfWork";
import { EmailMessage, EmailSender } from "../core/ports/out/EmailSender";
import { MAX_SEND_ATTEMPTS } from "../core/ports/out/OutboxRepository";
import { RelayOutboxService } from "../core/services/RelayOutboxService";

/** Email server giả: ghi lại mọi lần gửi, gửi lỗi theo địa chỉ hoặc khi "sập". */
class FakeEmailSender implements EmailSender {
  attempts: EmailMessage[] = [];
  delivered: EmailMessage[] = [];
  down = false;
  rejects = new Set<string>();

  async send(message: EmailMessage): Promise<void> {
    this.attempts.push(message);
    if (this.down || this.rejects.has(message.to)) {
      throw new Error(`SMTP lỗi khi gửi tới ${message.to}`);
    }
    this.delivered.push(message);
  }
}

describe("RelayOutboxService", () => {
  let uow: InMemoryUnitOfWork;
  let mail: FakeEmailSender;
  let relay: RelayOutboxService;

  /** Ghi sẵn email vào outbox, như TransferService làm. */
  const enqueue = (...recipients: string[]) =>
    uow.run(async ({ outbox }) => {
      for (const to of recipients) {
        await outbox.append({ to, subject: `Gửi ${to}`, text: "nội dung" });
      }
    });
  const statusOf = (to: string) => uow.outbox.find((m) => m.to === to)?.status;

  beforeEach(() => {
    uow = new InMemoryUnitOfWork();
    mail = new FakeEmailSender();
    relay = new RelayOutboxService(uow, mail);
  });

  it("outbox rỗng → không gửi gì", async () => {
    expect(await relay.relayOnce()).toEqual({ sent: 0, failed: 0 });
    expect(mail.attempts).toEqual([]);
  });

  it("gửi đúng nội dung và messageId đã lưu; gửi rồi thì lượt sau không gửi lại", async () => {
    await enqueue("an@vi.vn", "binh@vi.vn");
    const stored = uow.outbox.map((m) => m.messageId);

    expect(await relay.relayOnce()).toEqual({ sent: 2, failed: 0 });
    expect(mail.delivered.map((m) => [m.to, m.messageId, m.subject])).toEqual([
      ["an@vi.vn", stored[0], "Gửi an@vi.vn"],
      ["binh@vi.vn", stored[1], "Gửi binh@vi.vn"],
    ]);
    expect(statusOf("an@vi.vn")).toBe("SENT");

    expect(await relay.relayOnce()).toEqual({ sent: 0, failed: 0 });
    expect(mail.attempts).toHaveLength(2);
  });

  it("gửi lỗi → lượt sau thử lại với CÙNG messageId", async () => {
    await enqueue("an@vi.vn");
    mail.down = true;

    expect(await relay.relayOnce()).toEqual({ sent: 0, failed: 1 });
    expect(uow.outbox[0]).toMatchObject({
      status: "PENDING",
      attempts: 1,
      lastError: "SMTP lỗi khi gửi tới an@vi.vn",
    });

    mail.down = false;
    expect(await relay.relayOnce()).toEqual({ sent: 1, failed: 0 });
    expect(mail.attempts.map((m) => m.messageId)).toEqual([
      uow.outbox[0].messageId,
      uow.outbox[0].messageId,
    ]);
    expect(statusOf("an@vi.vn")).toBe("SENT");
  });

  it(`lỗi đến lần thứ ${MAX_SEND_ATTEMPTS} thì dừng hẳn (FAILED), lượt sau không thử nữa`, async () => {
    await enqueue("hong@vi.vn");
    mail.down = true;

    for (let i = 1; i <= MAX_SEND_ATTEMPTS; i++) {
      expect(await relay.relayOnce()).toEqual({ sent: 0, failed: 1 });
      expect(statusOf("hong@vi.vn")).toBe(i < MAX_SEND_ATTEMPTS ? "PENDING" : "FAILED");
    }

    mail.down = false; // kể cả khi email server đã sống lại
    expect(await relay.relayOnce()).toEqual({ sent: 0, failed: 0 });
    expect(mail.attempts).toHaveLength(MAX_SEND_ATTEMPTS);
    expect(uow.outbox[0].attempts).toBe(MAX_SEND_ATTEMPTS);
  });

  it("một email lỗi không chặn email khác, kể cả email đứng SAU nó", async () => {
    await enqueue("an@vi.vn", "hong@vi.vn", "cuong@vi.vn");
    mail.rejects.add("hong@vi.vn");

    expect(await relay.relayOnce()).toEqual({ sent: 2, failed: 1 });
    expect(mail.delivered.map((m) => m.to)).toEqual(["an@vi.vn", "cuong@vi.vn"]);
    expect(statusOf("hong@vi.vn")).toBe("PENDING");
  });

  it("mỗi lượt lấy tối đa batchSize email, cũ nhất trước; phần còn lại để lượt sau", async () => {
    relay = new RelayOutboxService(uow, mail, 2);
    await enqueue("1@vi.vn", "2@vi.vn", "3@vi.vn");

    expect(await relay.relayOnce()).toEqual({ sent: 2, failed: 0 });
    expect(mail.delivered.map((m) => m.to)).toEqual(["1@vi.vn", "2@vi.vn"]);
    expect(await relay.relayOnce()).toEqual({ sent: 1, failed: 0 });
    expect(mail.delivered.map((m) => m.to)).toEqual(["1@vi.vn", "2@vi.vn", "3@vi.vn"]);
  });
});
