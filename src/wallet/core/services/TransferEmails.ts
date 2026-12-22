import { TransferResult } from "../ports/in/TransferUseCase";
import { NewOutboxEntry } from "../ports/out/OutboxRepository";

/** 100000 → "100.000 VND" (kiểu số Việt Nam). Intl có sẵn trong JS, không phải thư viện ngoài. */
const vnd = (n: number) => `${n.toLocaleString("vi-VN")} VND`;

/**
 * Soạn email báo chuyển tiền: hàm THUẦN, không đọc DB, không gửi gì.
 * Ví nào có email trong `emails` thì có một email; không có thì bỏ qua (0, 1 hoặc 2 email).
 * Lời văn nằm ở đây chứ không nằm trong TransferService: đổi câu chữ không phải đụng tới luật tiền.
 * Nội dung luôn có transferId để khách đối chiếu với lịch sử giao dịch.
 */
export function buildTransferEmails(
  result: TransferResult,
  emails: Map<string, string>,
): NewOutboxEntry[] {
  const { transferId, amount, fee, from, to } = result;
  const messages: NewOutboxEntry[] = [];

  const fromEmail = emails.get(from.id);
  if (fromEmail) {
    messages.push({
      to: fromEmail,
      subject: `Bạn đã chuyển ${vnd(amount)} cho ${to.owner}`,
      text: [
        `Bạn đã chuyển ${vnd(amount)} cho ${to.owner}.`,
        `Phí chuyển tiền: ${vnd(fee)}.`,
        `Số dư còn lại: ${vnd(from.balance)}.`,
        `Mã giao dịch: ${transferId}`,
      ].join("\n"),
    });
  }

  const toEmail = emails.get(to.id);
  if (toEmail) {
    messages.push({
      to: toEmail,
      subject: `Bạn đã nhận ${vnd(amount)} từ ${from.owner}`,
      text: [
        `Bạn đã nhận ${vnd(amount)} từ ${from.owner}.`,
        `Số dư hiện tại: ${vnd(to.balance)}.`,
        `Mã giao dịch: ${transferId}`,
      ].join("\n"),
    });
  }

  return messages;
}
