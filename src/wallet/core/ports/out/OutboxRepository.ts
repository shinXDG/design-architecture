// Không có token DI: outbox chỉ dùng được qua UnitOfWork (TransactionalRepositories.outbox),
// để việc ghi outbox luôn nằm CÙNG transaction với tiền, và relay khoá dòng được đến hết lượt.

/** Gửi lỗi đủ số lần này thì bỏ hẳn (status FAILED), chờ người vận hành xử lý. */
export const MAX_SEND_ATTEMPTS = 3;

/** Email cần gửi, do nghiệp vụ tạo ra. messageId do DB sinh MỘT lần lúc ghi. */
export interface NewOutboxEntry {
  to: string;
  subject: string;
  text: string;
}

/** Một dòng đang chờ gửi, relay đọc ra. */
export interface OutboxEntry extends NewOutboxEntry {
  id: number;
  messageId: string; // đọc từ DB, KHÔNG sinh mới khi thử lại
  attempts: number;
}

/** Hộp thư đi: chỉ ghi thêm và sửa trạng thái gửi mail, không xoá dòng cũ. */
export interface OutboxRepository {
  append(entry: NewOutboxEntry): Promise<void>;

  /**
   * Lấy tối đa `limit` email đang chờ gửi, cũ nhất đứng đầu,
   * và KHOÁ các dòng trả về đến hết unit of work: relay khác chạy cùng lúc không lấy được chúng.
   */
  claimPending(limit: number): Promise<OutboxEntry[]>;

  /** Gửi thành công: đánh dấu đã gửi, không bao giờ được lấy ra nữa. */
  markSent(id: number): Promise<void>;

  /** Gửi lỗi: tăng attempts, lưu lỗi; đủ MAX_SEND_ATTEMPTS lần thì bỏ hẳn (không được lấy ra nữa). */
  markFailed(id: number, error: string): Promise<void>;
}
