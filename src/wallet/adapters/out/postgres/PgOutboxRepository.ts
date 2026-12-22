import { Pool, PoolClient } from "pg";
import {
  MAX_SEND_ATTEMPTS,
  NewOutboxEntry,
  OutboxEntry,
  OutboxRepository,
} from "../../../core/ports/out/OutboxRepository";

type OutboxRow = {
  id: number; // bigserial, đã đổi sang number ở db.module.ts
  message_id: string;
  recipient: string;
  subject: string;
  body: string;
  attempts: number;
};

const toEntry = (r: OutboxRow): OutboxEntry => ({
  id: r.id,
  messageId: r.message_id,
  to: r.recipient,
  subject: r.subject,
  text: r.body,
  attempts: r.attempts,
});

export class PgOutboxRepository implements OutboxRepository {
  constructor(private readonly db: Pool | PoolClient) {}

  async append(e: NewOutboxEntry): Promise<void> {
    // message_id, status = 'PENDING', attempts = 0 lấy giá trị mặc định của bảng
    await this.db.query(
      "INSERT INTO outbox(recipient, subject, body) VALUES ($1, $2, $3)",
      [e.to, e.subject, e.text],
    );
  }

  async claimPending(limit: number): Promise<OutboxEntry[]> {
    // SKIP LOCKED: relay khác đang giữ dòng nào thì bỏ qua dòng đó, lấy dòng khác,
    // nên hai relay chạy song song mà không gửi trùng.
    // (FOR UPDATE thường cũng đúng, nhưng relay thứ hai phải chờ relay thứ nhất xong.)
    const { rows } = await this.db.query<OutboxRow>(
      `SELECT id, message_id, recipient, subject, body, attempts
         FROM outbox
        WHERE status = 'PENDING'
        ORDER BY id
        LIMIT $1
        FOR UPDATE SKIP LOCKED`,
      [limit],
    );
    return rows.map(toEntry);
  }

  async markSent(id: number): Promise<void> {
    await this.db.query(
      "UPDATE outbox SET status = 'SENT', sent_at = now() WHERE id = $1",
      [id],
    );
  }

  async markFailed(id: number, error: string): Promise<void> {
    // Trong SET, `attempts` bên phải luôn là giá trị CŨ, nên attempts + 1 là số lần sau lần thử này.
    // Lần lỗi thứ MAX_SEND_ATTEMPTS thì chuyển FAILED: không còn được claimPending lấy ra.
    await this.db.query(
      `UPDATE outbox
          SET attempts   = attempts + 1,
              last_error = $2,
              status     = CASE WHEN attempts + 1 >= $3 THEN 'FAILED' ELSE status END
        WHERE id = $1`,
      [id, error, MAX_SEND_ATTEMPTS],
    );
  }
}
