import { Wallet } from "../../domain/Wallet";

export const DEPOSIT_USE_CASE = Symbol("DepositUseCase");

export interface DepositCommand {
  walletId: string;
  amount: number;
}

/** Nạp tiền vào ví. Trả về ví sau khi nạp. */
export interface DepositUseCase {
  deposit(command: DepositCommand): Promise<Wallet>;
  withdraw(command: DepositCommand): Promise<Wallet>;
}
