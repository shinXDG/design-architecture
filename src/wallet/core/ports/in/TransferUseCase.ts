import { Wallet } from "../../domain/Wallet";

export const TRANSFER_USE_CASE = Symbol("TransferUseCase");

export interface TransferCommand {
  fromId: string;
  toId: string;
  amount: number;
}

export interface TransferResult {
  transferId: string;
  amount: number;
  fee: number; // người gửi chịu phí: ví gửi bị trừ amount + fee
  from: Wallet; // ví gửi sau khi chuyển
  to: Wallet; // ví nhận sau khi chuyển
}

/** Chuyển tiền giữa hai ví: trừ ví gửi và cộng ví nhận cùng nhau, hoặc không gì cả. */
export interface TransferUseCase {
  transfer(command: TransferCommand): Promise<TransferResult>;
}
