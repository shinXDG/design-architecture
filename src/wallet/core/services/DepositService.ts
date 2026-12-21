import { WalletNotFound } from "../domain/error";
import { assertValidAmount, Wallet } from "../domain/Wallet";
import { DepositCommand, DepositUseCase } from "../ports/in/DepositUseCase";
import { UnitOfWork } from "../ports/out/UnitOfWork";

// Không dùng @Injectable vì core/ không được import NestJS.
// wallet.module.ts tạo service này bằng useFactory.
export class DepositService implements DepositUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async deposit({ walletId, amount }: DepositCommand): Promise<Wallet> {
    assertValidAmount(amount);

    return this.unitOfWork.run(async ({ wallets, ledger }) => {
      const [wallet] = await wallets.findByIdsForUpdate([walletId]);
      if (!wallet) throw new WalletNotFound();

      const updated = wallet.deposit(amount);
      await wallets.save(updated);
      await ledger.append({
        walletId,
        type: "DEPOSIT",
        amount,
        balanceAfter: updated.balance,
      });
      return updated;
    });
  }

  async withdraw({ walletId, amount }: DepositCommand): Promise<Wallet> {
    assertValidAmount(amount);

    return this.unitOfWork.run(async ({ wallets, ledger }) => {
      const [wallet] = await wallets.findByIdsForUpdate([walletId]);
      if (!wallet) throw new WalletNotFound();

      const updated = wallet.withdraw(amount);
      await wallets.save(updated);
      await ledger.append({
        walletId,
        type: "WITHDRAW",
        amount,
        balanceAfter: updated.balance,
      });
      return updated;
    });
  }
}
