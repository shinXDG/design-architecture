import { EmailMessage, EmailSender } from "../../../core/ports/out/EmailSender";

/** "Gửi" email bằng cách in ra màn hình. Đủ để chạy thử relay mà không cần SMTP. */
export class ConsoleEmailSender implements EmailSender {
  async send(message: EmailMessage): Promise<void> {
    console.log(
      [
        `──── email ${message.messageId} ────`,
        `To: ${message.to}`,
        `Subject: ${message.subject}`,
        "",
        message.text,
      ].join("\n"),
    );
  }
}
