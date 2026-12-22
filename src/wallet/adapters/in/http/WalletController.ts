import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UseFilters,
} from "@nestjs/common";
import { fail, isUuid } from "../../../../errors";
import { LedgerEntry } from "../../../core/domain/LedgerEntry";
import { Wallet } from "../../../core/domain/Wallet";
import {
  CREATE_WALLET_USE_CASE,
  CreateWalletUseCase,
} from "../../../core/ports/in/CreateWalletUseCase";
import {
  DEPOSIT_USE_CASE,
  DepositUseCase,
} from "../../../core/ports/in/DepositUseCase";
import {
  GET_HISTORY_QUERY,
  GetHistoryQuery,
} from "../../../core/ports/in/GetHistoryQuery";
import {
  GET_WALLET_QUERY,
  GetWalletQuery,
} from "../../../core/ports/in/GetWalletQuery";
import {
  WITHDRAW_USE_CASE,
  WithdrawUseCase,
} from "../../../core/ports/in/WithdrawUseCase";
import { DomainErrorFilter } from "./DomainErrorFilter";

type AmountBody = { amount?: unknown };

/** Id sai định dạng: pg sẽ báo lỗi cú pháp uuid, nên chặn ở đây như Chặng 0. */
function walletId(id: string): string {
  if (!isUuid(id)) throw fail(404, "WALLET_NOT_FOUND");
  return id;
}

/**
 * Chuỗi "1000", null, undefined: sai kiểu là việc của HTTP, domain chỉ nhận number.
 * Các luật còn lại về số tiền (số nguyên, > 0, tối đa 50 triệu) do domain kiểm tra.
 */
function toAmountCommand(id: string, body: AmountBody) {
  const checkedId = walletId(id);
  if (typeof body?.amount !== "number") throw fail(400, "INVALID_AMOUNT");
  return { walletId: checkedId, amount: body.amount };
}

const toWalletResponse = (w: Wallet) => ({
  id: w.id,
  owner: w.owner,
  balance: w.balance,
});

const toHistoryResponse = (e: LedgerEntry) => ({
  type: e.type,
  amount: e.amount,
  balanceAfter: e.balanceAfter,
  transferId: e.transferId ?? null, // API trả null khi không phải giao dịch chuyển tiền
  createdAt: e.createdAt,
});

// Mọi route dưới /wallets. Controller chỉ đổi request ↔ command và gọi use case;
// lỗi domain do DomainErrorFilter đổi sang HTTP.
@Controller("wallets")
@UseFilters(DomainErrorFilter)
export class WalletController {
  constructor(
    @Inject(CREATE_WALLET_USE_CASE)
    private readonly createWalletUseCase: CreateWalletUseCase,
    @Inject(GET_WALLET_QUERY) private readonly getWalletQuery: GetWalletQuery,
    @Inject(DEPOSIT_USE_CASE) private readonly depositUseCase: DepositUseCase,
    @Inject(WITHDRAW_USE_CASE)
    private readonly withdrawUseCase: WithdrawUseCase,
    @Inject(GET_HISTORY_QUERY)
    private readonly getHistoryQuery: GetHistoryQuery,
  ) {}

  // POST /wallets   body: { owner, email? }  -> 201 { id, owner, balance }  (KHÔNG trả email)
  @Post()
  async create(@Body() body: { owner?: unknown; email?: unknown }) {
    if (typeof body?.owner !== "string") throw fail(400, "INVALID_OWNER");
    // Kiểu dữ liệu là việc của HTTP: undefined/null = không có email; 123, true, [...] = sai.
    // Luật định dạng email do domain (normalizeEmail) kiểm tra.
    const email = body.email ?? null;
    if (email !== null && typeof email !== "string") {
      throw fail(400, "INVALID_EMAIL");
    }
    return toWalletResponse(
      await this.createWalletUseCase.create(body.owner, email),
    );
  }

  // GET /wallets/:id  -> 200 { id, owner, balance }
  @Get(":id")
  async get(@Param("id") id: string) {
    return toWalletResponse(await this.getWalletQuery.get(walletId(id)));
  }

  // POST /wallets/:id/deposit   body: { amount }  -> 200 { id, owner, balance }
  @Post(":id/deposit")
  @HttpCode(200)
  async deposit(@Param("id") id: string, @Body() body: AmountBody) {
    const wallet = await this.depositUseCase.deposit(toAmountCommand(id, body));
    return toWalletResponse(wallet);
  }

  // POST /wallets/:id/withdraw  body: { amount }  -> 200 { id, owner, balance }
  @Post(":id/withdraw")
  @HttpCode(200)
  async withdraw(@Param("id") id: string, @Body() body: AmountBody) {
    const wallet = await this.withdrawUseCase.withdraw(toAmountCommand(id, body));
    return toWalletResponse(wallet);
  }

  // GET /wallets/:id/transactions
  // 200 -> [{ type, amount, balanceAfter, transferId, createdAt }], mới nhất đứng đầu
  @Get(":id/transactions")
  async transactions(@Param("id") id: string) {
    const entries = await this.getHistoryQuery.history(walletId(id));
    return entries.map(toHistoryResponse);
  }
}
