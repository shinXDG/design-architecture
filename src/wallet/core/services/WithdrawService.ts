import {
  exceedsDailyLimit,
  startOfVietnamDay,
} from "../domain/DailyWithdrawLimit";
import { DailyLimitExceeded, WalletNotFound } from "../domain/error";
import { assertValidAmount, Wallet } from "../domain/Wallet";
import { WithdrawCommand, WithdrawUseCase } from "../ports/in/WithdrawUseCase";
import { Clock } from "../ports/out/Clock";
import { UnitOfWork } from "../ports/out/UnitOfWork";

export class WithdrawService implements WithdrawUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: Clock,
  ) {}

  async withdraw({ walletId, amount }: WithdrawCommand): Promise<Wallet> {
    // Số tiền sai thì báo 400 trước, kể cả khi ví không tồn tại (giống Chặng 0)
    assertValidAmount(amount);

    return this.unitOfWork.run(async ({ wallets, ledger }) => {
      // Khoá ví đến hết unit of work: request rút khác phải chờ,
      // nên không có hai request cùng đọc một số dư cũ (hay một tổng đã rút cũ) rồi cùng trừ.
      const [wallet] = await wallets.findByIdsForUpdate([walletId]);
      if (!wallet) throw new WalletNotFound();

      // Tính tổng đã rút SAU khi khoá ví: hai lần rút cùng lúc không thể cùng lọt hạn mức
      const dayStart = startOfVietnamDay(this.clock.now());
      const withdrawnToday = await ledger.sumWithdrawnSince(walletId, dayStart);
      if (exceedsDailyLimit(withdrawnToday, amount)) throw new DailyLimitExceeded();

      const updated = wallet.withdraw(amount); // không đủ tiền thì ném InsufficientFunds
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
