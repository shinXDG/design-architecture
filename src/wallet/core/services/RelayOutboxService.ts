import {
  RelayOutboxUseCase,
  RelayResult,
} from "../ports/in/RelayOutboxUseCase";
import { EmailSender } from "../ports/out/EmailSender";
import { UnitOfWork } from "../ports/out/UnitOfWork";

/** Số email tối đa mỗi lượt relay. */
export const RELAY_BATCH_SIZE = 100;

/**
 * Gửi email đang chờ trong outbox. Chỉ relay được gọi EmailSender; app HTTP và CLI chỉ ghi outbox.
 *
 * Cả lượt chạy trong MỘT unit of work: claimPending khoá các dòng lấy được đến hết lượt,
 * nên hai relay chạy cùng lúc không bao giờ lấy trùng một email.
 * Đánh đổi: transaction mở trong lúc chờ email server (xem NOTES, câu thiết kế 2).
 *
 * At-least-once: email đã gửi nhưng relay chết trước COMMIT thì lượt sau gửi lại,
 * với CÙNG messageId (đọc từ outbox, không sinh mới) để phía nhận lọc trùng.
 */
export class RelayOutboxService implements RelayOutboxUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly emailSender: EmailSender,
    private readonly batchSize = RELAY_BATCH_SIZE,
  ) {}

  async relayOnce(): Promise<RelayResult> {
    return this.unitOfWork.run(async ({ outbox }) => {
      const pending = await outbox.claimPending(this.batchSize);
      let sent = 0;
      let failed = 0;

      for (const entry of pending) {
        try {
          await this.emailSender.send({
            messageId: entry.messageId,
            to: entry.to,
            subject: entry.subject,
            text: entry.text,
          });
        } catch (e) {
          // Bắt lỗi TỪNG email: một email lỗi không được chặn những email còn lại
          await outbox.markFailed(entry.id, errorMessage(e));
          failed++;
          continue;
        }
        await outbox.markSent(entry.id);
        sent++;
      }

      return { sent, failed };
    });
  }
}

const errorMessage = (e: unknown) =>
  e instanceof Error ? e.message : String(e);
