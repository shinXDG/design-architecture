import { ArgumentsHost, Catch, ExceptionFilter } from "@nestjs/common";
import { Response } from "express";
import { DomainError } from "../../../core/domain/error";

// Đổi lỗi domain sang HTTP ở một chỗ duy nhất. core/ không biết mã HTTP.
const STATUS_BY_CODE: Record<string, number> = {
  INVALID_AMOUNT: 400,
  INVALID_OWNER: 400,
  WALLET_NOT_FOUND: 404,
  SAME_WALLET: 422,
  INSUFFICIENT_FUNDS: 422,
  DAILY_LIMIT_EXCEEDED: 422,
  INVALID_EMAIL: 400,
};

@Catch(DomainError)
export class DomainErrorFilter implements ExceptionFilter {
  catch(error: DomainError, host: ArgumentsHost) {
    const status = STATUS_BY_CODE[error.code] ?? 500;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .json({ code: error.code });
  }
}
