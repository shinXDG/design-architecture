export abstract class DomainError extends Error {
  abstract readonly code: string;
}

export class InvalidAmount extends DomainError {
  readonly code = "INVALID_AMOUNT";
}
export class InsufficientFunds extends DomainError {
  readonly code = "INSUFFICIENT_FUNDS";
}
export class SameWallet extends DomainError {
  readonly code = "SAME_WALLET";
}
export class WalletNotFound extends DomainError {
  readonly code = "WALLET_NOT_FOUND";
}
export class DailyLimitExceeded extends DomainError {
  readonly code = "DAILY_LIMIT_EXCEEDED";
}
export class InvalidOwner extends DomainError {
  readonly code = "INVALID_OWNER";
}
export class InvalidEmail extends DomainError {
  readonly code = "INVALID_EMAIL";
}