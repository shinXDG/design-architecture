/**
 * Tiến trình gửi email từ outbox: chạy relayOnce() mỗi giây.
 *
 *   npm run relay
 *
 * Ctrl+C (SIGINT) hoặc SIGTERM: chờ lượt đang chạy xong rồi mới đóng kết nối và thoát.
 * Không thoát ngay giữa lượt, vì email có thể đã gửi mà chưa kịp đánh dấu SENT,
 * và sẽ bị gửi lại ở lần chạy sau.
 * Chạy 2 bản cùng lúc vẫn an toàn: mỗi email chỉ một relay lấy được (xem RelayOutboxService).
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import {
  RELAY_OUTBOX_USE_CASE,
  RelayOutboxUseCase,
} from "./wallet/core/ports/in/RelayOutboxUseCase";

const INTERVAL_MS = 1_000;

async function main() {
  try {
    process.loadEnvFile();
  } catch {
    // Không có .env thì dùng giá trị mặc định
  }

  const ctx = await NestFactory.createApplicationContext(AppModule, {
    logger: ["log", "warn", "error"],
  });
  const relay = ctx.get<RelayOutboxUseCase>(RELAY_OUTBOX_USE_CASE);

  // Giấc ngủ giữa hai lượt "đánh thức được": nhận tín hiệu dừng thì thoát ngay, không chờ hết 1 giây.
  let stopping = false;
  let wakeUp = () => {};
  const stop = (signal: string) => {
    if (stopping) return;
    console.log(`[relay] nhận ${signal}, chờ lượt đang chạy xong rồi thoát…`);
    stopping = true;
    wakeUp();
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));

  console.log(`[relay] bắt đầu, quét outbox mỗi ${INTERVAL_MS} ms. Ctrl+C để dừng.`);
  try {
    while (!stopping) {
      try {
        const { sent, failed } = await relay.relayOnce();
        if (sent || failed) {
          console.log(`[relay] đã gửi ${sent}, lỗi ${failed}`);
        }
      } catch (e) {
        // DB sập, mất kết nối…: không chết, thử lại ở lượt sau
        console.error(`[relay] lượt này lỗi: ${e instanceof Error ? e.message : e}`);
      }
      if (stopping) break;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, INTERVAL_MS);
        wakeUp = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  } finally {
    await ctx.close(); // đóng pool Postgres, để tiến trình tự thoát
    console.log("[relay] đã dừng.");
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
