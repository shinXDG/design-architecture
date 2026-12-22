import { Wallet } from "../../domain/Wallet";

export const CREATE_WALLET_USE_CASE = Symbol("CreateWalletUseCase");

/** Tạo ví mới với số dư 0. */
export interface CreateWalletUseCase {
  create(owner: string, email: string | null): Promise<Wallet>;
}
