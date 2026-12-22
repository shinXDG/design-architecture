import { normalizeEmail, normalizeOwner, Wallet } from "../domain/Wallet";
import { CreateWalletUseCase } from "../ports/in/CreateWalletUseCase";
import { WalletRepository } from "../ports/out/WalletRepository";

export class CreateWalletService implements CreateWalletUseCase {
  constructor(private readonly wallets: WalletRepository) {}

  async create(owner: string, email: string | null): Promise<Wallet> {
    // Một câu INSERT duy nhất nên không cần unit of work
    const checkedOwner = normalizeOwner(owner);
    const checkedEmail = email === null ? null : normalizeEmail(email);
    return this.wallets.create(checkedOwner, checkedEmail);
  }
}
