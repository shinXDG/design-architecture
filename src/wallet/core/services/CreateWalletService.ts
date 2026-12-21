import { normalizeOwner, Wallet } from "../domain/Wallet";
import { CreateWalletUseCase } from "../ports/in/CreateWalletUseCase";
import { WalletRepository } from "../ports/out/WalletRepository";

export class CreateWalletService implements CreateWalletUseCase {
  constructor(private readonly wallets: WalletRepository) {}

  async create(owner: string): Promise<Wallet> {
    // Một câu INSERT duy nhất nên không cần unit of work
    return this.wallets.create(normalizeOwner(owner));
  }
}
