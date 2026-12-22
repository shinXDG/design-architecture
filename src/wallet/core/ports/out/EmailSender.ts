export const EMAIL_SENDER = Symbol("EmailSender");

export interface EmailMessage {
  messageId: string;
  to: string;
  subject: string;
  text: string;
}

/**
 * Cổng gửi email ra ngoài. Adapter thật: ConsoleEmailSender / SMTP; test dùng email server giả.
 * Chỉ relay outbox được gọi cổng này, nghiệp vụ không gửi email trực tiếp.
 */
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}
