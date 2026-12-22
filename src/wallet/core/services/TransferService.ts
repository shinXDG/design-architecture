import { SameWallet, WalletNotFound } from "../domain/error";
import { calculateTransferFee } from "../domain/TransferFee";
import { assertValidAmount } from "../domain/Wallet";
import {
  TransferCommand,
  TransferResult,
  TransferUseCase,
} from "../ports/in/TransferUseCase";
import { UnitOfWork } from "../ports/out/UnitOfWork";
import { buildTransferEmails } from "./TransferEmails";

export class TransferService implements TransferUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async transfer({
    fromId,
    toId,
    amount,
  }: TransferCommand): Promise<TransferResult> {
    // Thứ tự kiểm tra giống Chặng 0: cùng ví (422) trước, rồi mới tới số tiền (400)
    if (fromId === toId) throw new SameWallet();
    assertValidAmount(amount);

    // crypto là global có sẵn trong Node, không phải import thư viện nên không vi phạm luật core/
    const transferId = crypto.randomUUID();
    const fee = calculateTransferFee(amount);

    return this.unitOfWork.run(async ({ wallets, ledger, outbox }) => {
      // Khoá CẢ HAI ví trong một lần, theo thứ tự id (adapter lo phần này).
      // Nhờ vậy A→B và B→A chạy cùng lúc chỉ xếp hàng chờ nhau, không deadlock.
      const locked = await wallets.findByIdsForUpdate([fromId, toId]);
      const from = locked.find((w) => w.id === fromId);
      const to = locked.find((w) => w.id === toId);
      // Kiểm tra cả hai ví TRƯỚC khi đổi gì: ví nhận không tồn tại thì ví gửi không bị trừ
      if (!from || !to) throw new WalletNotFound();

      // Người gửi chịu phí: phải đủ cho amount + fee, nếu không thì ném InsufficientFunds
      const fromAfter = from.transferOut(amount, fee);
      const toAfter = to.deposit(amount);

      await wallets.save(fromAfter);
      await wallets.save(toAfter);
      // Hai dòng của ví gửi: TRANSFER_OUT trước (số dư sau khi trừ tiền chuyển),
      // rồi TRANSFER_FEE (số dư sau khi trừ cả phí = số dư cuối)
      await ledger.append({
        walletId: fromId,
        type: "TRANSFER_OUT",
        amount,
        balanceAfter: fromAfter.balance + fee,
        transferId,
      });
      await ledger.append({
        walletId: fromId,
        type: "TRANSFER_FEE",
        amount: fee,
        balanceAfter: fromAfter.balance,
        transferId,
      });
      await ledger.append({
        walletId: toId,
        type: "TRANSFER_IN",
        amount,
        balanceAfter: toAfter.balance,
        transferId,
      });

      const result = { transferId, amount, fee, from: fromAfter, to: toAfter };

      // Email báo chuyển tiền: GHI vào outbox trong CÙNG transaction, chưa gửi.
      // Tiền đi thì email chắc chắn có trong outbox; ghi outbox lỗi thì cả lần chuyển bị huỷ.
      // Relay (tiến trình khác) mới gửi thật.
      const emails = await wallets.findEmails([fromId, toId]);
      for (const message of buildTransferEmails(result, emails)) {
        await outbox.append(message);
      }

      return result;
    });
  }
}
