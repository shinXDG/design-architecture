import { WalletNotFound } from "../domain/error";
import { Wallet } from "../domain/Wallet";
import { GetWalletQuery } from "../ports/in/GetWalletQuery";
import { WalletRepository } from "../ports/out/WalletRepository";

export class GetWalletService implements GetWalletQuery {
  constructor(private readonly wallets: WalletRepository) {}

  async get(walletId: string): Promise<Wallet> {
    const wallet = await this.wallets.findById(walletId);
    if (!wallet) throw new WalletNotFound();
    return wallet;
  }
}
