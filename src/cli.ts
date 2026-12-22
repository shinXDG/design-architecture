/**
 * Kênh vào thứ hai: lệnh CLI cho đội vận hành.
 * Dùng lại ĐÚNG các use case của HTTP (cùng phí, cùng hạn mức ngày, cùng outbox),
 * chỉ khác cách nhận đầu vào và cách trả kết quả.
 *
 *   npm run cli -- show <walletId>
 *   npm run cli -- deposit <walletId> <amount>
 *   npm run cli -- withdraw <walletId> <amount>
 *   npm run cli -- transfer <fromId> <toId> <amount>
 *
 * Exit code: 0 thành công · 1 sai cú pháp · 2 lỗi nghiệp vụ · 3 lỗi hệ thống (DB sập…)
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import {
  CliCommand,
  CliUsageError,
  parseCliArgs,
  USAGE,
} from "./wallet/adapters/in/cli/parseCliArgs";
import { DomainError } from "./wallet/core/domain/error";
import { Wallet } from "./wallet/core/domain/Wallet";
import {
  DEPOSIT_USE_CASE,
  DepositUseCase,
} from "./wallet/core/ports/in/DepositUseCase";
import {
  GET_WALLET_QUERY,
  GetWalletQuery,
} from "./wallet/core/ports/in/GetWalletQuery";
import {
  TRANSFER_USE_CASE,
  TransferUseCase,
} from "./wallet/core/ports/in/TransferUseCase";
import {
  WITHDRAW_USE_CASE,
  WithdrawUseCase,
} from "./wallet/core/ports/in/WithdrawUseCase";

export interface CliIO {
  out(line: string): void; // stdout
  err(line: string): void; // stderr
}

/** Lấy use case theo token. Dùng chung cho mọi lệnh để runCli không phụ thuộc Nest ở chỗ khác. */
type Resolve = <T>(token: symbol) => T;

// Dạng output giống hệt phản hồi HTTP; KHÔNG in email.
const toWalletOutput = (w: Wallet) => ({
  id: w.id,
  owner: w.owner,
  balance: w.balance,
});

async function execute(command: CliCommand, get: Resolve): Promise<unknown> {
  switch (command.kind) {
    case "show":
      return toWalletOutput(
        await get<GetWalletQuery>(GET_WALLET_QUERY).get(command.walletId),
      );
    case "deposit":
      return toWalletOutput(
        await get<DepositUseCase>(DEPOSIT_USE_CASE).deposit(command),
      );
    case "withdraw":
      return toWalletOutput(
        await get<WithdrawUseCase>(WITHDRAW_USE_CASE).withdraw(command),
      );
    case "transfer": {
      const r = await get<TransferUseCase>(TRANSFER_USE_CASE).transfer(command);
      return {
        transferId: r.transferId,
        amount: r.amount,
        fee: r.fee,
        from: { id: r.from.id, balance: r.from.balance },
        to: { id: r.to.id, balance: r.to.balance },
      };
    }
  }
}

/** Chạy một lệnh CLI, trả về exit code. Không tự gọi process.exit: để người gọi quyết định. */
export async function runCli(argv: string[], io: CliIO): Promise<number> {
  let command: CliCommand;
  try {
    command = parseCliArgs(argv);
  } catch (e) {
    return reportError(e, io);
  }

  // Dựng DI mà KHÔNG mở cổng HTTP. Log của Nest mặc định ra stdout, sẽ làm hỏng
  // "một dòng JSON ra stdout", nên chỉ giữ log lỗi (ra stderr).
  let ctx: Awaited<ReturnType<typeof NestFactory.createApplicationContext>>;
  try {
    ctx = await NestFactory.createApplicationContext(AppModule, {
      logger: ["error"],
    });
  } catch (e) {
    return reportError(e, io);
  }
  try {
    const result = await execute(command, (token) => ctx.get(token));
    io.out(JSON.stringify(result));
    return 0;
  } catch (e) {
    return reportError(e, io);
  } finally {
    // Đóng cả khi lỗi: gọi DbModule.onModuleDestroy → pool.end().
    // Không đóng thì pg giữ kết nối rảnh khoảng 10 giây và tiến trình không thoát.
    await ctx.close();
  }
}

/** Đổi lỗi sang exit code ở MỘT chỗ, giống DomainErrorFilter của HTTP. */
function reportError(e: unknown, io: CliIO): number {
  if (e instanceof CliUsageError) {
    io.err(e.message);
    io.err(USAGE);
    return 1;
  }
  if (e instanceof DomainError) {
    io.err(JSON.stringify({ code: e.code }));
    return 2;
  }
  io.err(`Lỗi hệ thống: ${e instanceof Error ? e.message : String(e)}`);
  return 3;
}

// Chạy trực tiếp (npm run cli -- ...). Khi bị import (test), đoạn này không chạy.
if (require.main === module) {
  try {
    process.loadEnvFile();
  } catch {
    // Không có .env thì dùng giá trị mặc định
  }
  void runCli(process.argv.slice(2), {
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  }).then((code) => {
    // exitCode thay vì process.exit(): không cắt ngang stdout, và nếu còn thứ gì
    // giữ event loop (quên đóng pool) thì sẽ lộ ra ngay thay vì bị che đi.
    process.exitCode = code;
  });
}
