import { Wallet } from "../../domain/Wallet";

export const GET_WALLET_QUERY = Symbol("GetWalletQuery");

/** Xem một ví. Không có thì báo WalletNotFound. */
export interface GetWalletQuery {
  get(walletId: string): Promise<Wallet>;
}
