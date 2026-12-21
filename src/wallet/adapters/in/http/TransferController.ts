import { Body, Controller, Inject, Post, UseFilters } from "@nestjs/common";
import { fail, isUuid } from "../../../../errors";
import {
  TRANSFER_USE_CASE,
  TransferUseCase,
} from "../../../core/ports/in/TransferUseCase";
import { DomainErrorFilter } from "./DomainErrorFilter";

type TransferBody = { fromId?: unknown; toId?: unknown; amount?: unknown };

@Controller("transfers")
@UseFilters(DomainErrorFilter)
export class TransferController {
  constructor(
    @Inject(TRANSFER_USE_CASE)
    private readonly transferUseCase: TransferUseCase,
  ) {}

  // POST /transfers   body: { fromId, toId, amount }
  // 201 -> { transferId, amount, fee, from: { id, balance }, to: { id, balance } }
  @Post()
  async transfer(@Body() body: TransferBody) {
    const { fromId, toId, amount } = body ?? {};
    if (!isUuid(fromId) || !isUuid(toId)) throw fail(404, "WALLET_NOT_FOUND");
    // Sai kiểu là việc của HTTP, domain chỉ nhận number
    if (typeof amount !== "number") throw fail(400, "INVALID_AMOUNT");

    const result = await this.transferUseCase.transfer({
      fromId,
      toId,
      amount,
    });
    return {
      transferId: result.transferId,
      amount: result.amount,
      fee: result.fee,
      from: { id: result.from.id, balance: result.from.balance },
      to: { id: result.to.id, balance: result.to.balance },
    };
  }
}
