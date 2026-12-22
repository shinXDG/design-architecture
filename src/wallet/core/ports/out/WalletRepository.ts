import { Wallet } from "../../domain/Wallet";

export const WALLET_REPOSITORY = Symbol("WalletRepository");

export interface WalletRepository {
  create(owner: string, email: string | null): Promise<Wallet>;

  findById(id: string): Promise<Wallet | null>;

  /**
   * Nạp và KHOÁ các ví để sửa, giữ khoá đến hết unit of work.
   * Request khác muốn sửa cùng ví phải chờ, nên không ai đọc được số dư cũ.
   * Luôn khoá theo thứ tự id tăng dần để hai lệnh chuyển A→B và B→A không deadlock.
   * Ví không tồn tại thì không có trong kết quả.
   */
  findByIdsForUpdate(ids: string[]): Promise<Wallet[]>;

  /**
   * Email của các ví (chỉ ví CÓ email mới có trong Map). Wallet không giữ email
   * vì email là thông tin liên lạc, không phải một phần của luật tiền.
   */
  findEmails(ids: string[]): Promise<Map<string, string>>;

  /** Lưu số dư mới của ví. Chỉ gọi trong unit of work, sau findByIdsForUpdate. */
  save(wallet: Wallet): Promise<void>;
}
