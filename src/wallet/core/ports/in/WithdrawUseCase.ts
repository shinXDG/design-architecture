import { Wallet } from "../../domain/Wallet";

export const WITHDRAW_USE_CASE = Symbol("WithdrawUseCase");

export interface WithdrawCommand {
  walletId: string;
  amount: number;
}

/** Rút tiền khỏi ví. Trả về ví sau khi rút. */
export interface WithdrawUseCase {
  withdraw(command: WithdrawCommand): Promise<Wallet>;
}
