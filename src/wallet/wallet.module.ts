import { Module } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../db.module";
import { TransferController } from "./adapters/in/http/TransferController";
import { WalletController } from "./adapters/in/http/WalletController";
import { SystemClock } from "./adapters/out/clock/SystemClock";
import { PgLedgerRepository } from "./adapters/out/postgres/PgLedgerRepository";
import { PgUnitOfWork } from "./adapters/out/postgres/PgUnitOfWork";
import { PgWalletRepository } from "./adapters/out/postgres/PgWalletRepository";
import { CREATE_WALLET_USE_CASE } from "./core/ports/in/CreateWalletUseCase";
import { DEPOSIT_USE_CASE } from "./core/ports/in/DepositUseCase";
import { GET_HISTORY_QUERY } from "./core/ports/in/GetHistoryQuery";
import { GET_WALLET_QUERY } from "./core/ports/in/GetWalletQuery";
import { TRANSFER_USE_CASE } from "./core/ports/in/TransferUseCase";
import { WITHDRAW_USE_CASE } from "./core/ports/in/WithdrawUseCase";
import { CLOCK, Clock } from "./core/ports/out/Clock";
import {
  LEDGER_REPOSITORY,
  LedgerRepository,
} from "./core/ports/out/LedgerRepository";
import { UNIT_OF_WORK, UnitOfWork } from "./core/ports/out/UnitOfWork";
import {
  WALLET_REPOSITORY,
  WalletRepository,
} from "./core/ports/out/WalletRepository";
import { CreateWalletService } from "./core/services/CreateWalletService";
import { DepositService } from "./core/services/DepositService";
import { GetHistoryService } from "./core/services/GetHistoryService";
import { GetWalletService } from "./core/services/GetWalletService";
import { TransferService } from "./core/services/TransferService";
import { WithdrawService } from "./core/services/WithdrawService";

// Nối port với adapter. Service trong core/ không có decorator NestJS
// nên được tạo bằng useFactory.
@Module({
  controllers: [WalletController, TransferController],
  providers: [
    // ---- Port out ----
    // Ghi (nạp, rút, chuyển): đi qua unit of work, repository gắn với một transaction
    {
      provide: UNIT_OF_WORK,
      useFactory: (pool: Pool) => new PgUnitOfWork(pool),
      inject: [PG_POOL],
    },
    // Đọc và tạo ví (một câu SQL): repository dùng thẳng pool, không mở transaction
    {
      provide: WALLET_REPOSITORY,
      useFactory: (pool: Pool) => new PgWalletRepository(pool),
      inject: [PG_POOL],
    },
    {
      provide: LEDGER_REPOSITORY,
      useFactory: (pool: Pool) => new PgLedgerRepository(pool),
      inject: [PG_POOL],
    },

    { provide: CLOCK, useClass: SystemClock },

    // ---- Use case ----
    {
      provide: CREATE_WALLET_USE_CASE,
      useFactory: (wallets: WalletRepository) => new CreateWalletService(wallets),
      inject: [WALLET_REPOSITORY],
    },
    {
      provide: GET_WALLET_QUERY,
      useFactory: (wallets: WalletRepository) => new GetWalletService(wallets),
      inject: [WALLET_REPOSITORY],
    },
    {
      provide: GET_HISTORY_QUERY,
      useFactory: (wallets: WalletRepository, ledger: LedgerRepository) =>
        new GetHistoryService(wallets, ledger),
      inject: [WALLET_REPOSITORY, LEDGER_REPOSITORY],
    },
    {
      provide: DEPOSIT_USE_CASE,
      useFactory: (uow: UnitOfWork) => new DepositService(uow),
      inject: [UNIT_OF_WORK],
    },
    {
      provide: WITHDRAW_USE_CASE,
      useFactory: (uow: UnitOfWork, clock: Clock) =>
        new WithdrawService(uow, clock),
      inject: [UNIT_OF_WORK, CLOCK],
    },
    {
      provide: TRANSFER_USE_CASE,
      useFactory: (uow: UnitOfWork) => new TransferService(uow),
      inject: [UNIT_OF_WORK],
    },
  ],
})
export class WalletModule {}
