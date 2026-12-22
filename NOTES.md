# Ghi chú Chặng 0

Kết quả: `41 passed, 41 total`, chạy trong khoảng 1,4 giây.

## 1. Quy tắc "không rút quá số dư" nằm ở đâu?

Nó bị rải ra 3 chỗ, mỗi chỗ viết theo một kiểu:

- **Rút tiền** (`wallets.controller.ts`): nằm trong câu SQL `UPDATE ... WHERE id = $2 AND balance >= $1`. Nếu không có dòng nào được cập nhật, khối `catch` trả về `INSUFFICIENT_FUNDS`.
- **Chuyển tiền** (`transfers.controller.ts`): nằm trong code JS, `if (from.balance < amount)`. Điều kiện này chỉ đúng vì phía trên đã khoá dòng bằng `SELECT ... FOR UPDATE`.
- **Database** (`db/schema.sql`): **không có** constraint `CHECK (balance >= 0)`. DB không tự bảo vệ, nên chỉ cần quên điều kiện ở một chỗ là số dư có thể âm.

Người mới vào team phải đọc ít nhất 4 file: 2 controller, `schema.sql` và `errors.ts`. Họ còn phải đọc kỹ từng chuỗi SQL mới biết hết các quy tắc. Không có chỗ nào ghi chung "đây là các quy tắc của ví".

## 2. Đoạn kiểm tra `amount` bị lặp bao nhiêu lần?

**3 lần**, ở deposit, withdraw và transfer, copy gần như y hệt nhau. Nếu đổi hạn mức 50 triệu thì phải sửa cả 3 chỗ, và rất dễ quên một chỗ.

## 3. Unit test cho phí chuyển tiền 0,5%, tối thiểu 2.000đ

Với code hiện tại thì **không viết unit test được**. Phép tính phí sẽ phải nằm lẫn trong hàm `transfer()` của controller, giữa các câu SQL. Muốn test nó thì phải dựng app Nest, chạy Postgres thật và gọi HTTP, tức là thành test e2e chứ không còn là unit test.

Cách nên làm: tách phép tính ra thành một hàm thuần, không đụng tới DB hay HTTP:

```ts
const transferFee = (amount: number) => Math.max(2_000, Math.ceil(amount * 0.005));

expect(transferFee(100_000)).toBe(2_000);      // 500đ, nhưng tối thiểu là 2.000đ
expect(transferFee(1_000_000)).toBe(5_000);
expect(transferFee(50_000_000)).toBe(250_000);
```

Cách này **không cần database**, chạy chỉ mất vài mili giây. Vẫn còn một điểm cần hỏi lại sếp: phí lẻ đồng thì làm tròn lên hay xuống, và ai chịu phí (người gửi bị trừ `amount + fee`, hay người nhận nhận `amount - fee`)?

## 4. Thêm lệnh CLI chuyển tiền: phải copy những gì?

Gần như **toàn bộ thân hàm `transfer()`**:

- phần kiểm tra uuid, `SAME_WALLET` và `amount` (cũng là lần lặp thứ 4 của đoạn kiểm tra `amount`)
- khung `connect / BEGIN / COMMIT / ROLLBACK / release`
- câu `SELECT ... ORDER BY id FOR UPDATE` để tránh deadlock (quên câu này là deadlock quay lại)
- 2 câu UPDATE, 2 câu INSERT vào `transactions` và cách tạo `transferId`

Còn một vấn đề nữa: `fail()` trả về `HttpException` có mã HTTP. Trong CLI không có HTTP, nên phần xử lý lỗi cũng phải viết lại. Sau đó có 2 bản code phải luôn giữ giống nhau.

## 5. Bộ test chạy mất bao lâu? Vì sao?

Mất khoảng **1,4 giây cho 41 test**. Hiện tại thì nhanh vì số test còn ít, nhưng mọi test đều là e2e:

- test nào cũng đi qua cả HTTP, Nest, Postgres thật
- trước mỗi test đều chạy `TRUNCATE` để làm sạch DB
- các test phải chạy lần lượt từng cái (`--runInBand`), vì dùng chung một DB nên không chạy song song được
- bắt buộc phải có Docker/Postgres mới chạy được. Không có unit test nào, vì logic dính chặt với SQL trong controller.

Mỗi quy tắc mới đều cần thêm test e2e, nên thời gian chạy và độ phức tạp khi chuẩn bị dữ liệu sẽ tăng theo. Lại thêm một rủi ro thật: test `TRUNCATE` cả DB, nên lỡ trỏ nhầm `DATABASE_URL` vào DB dev là mất hết dữ liệu.

# Ghi chú Chặng 1

Kết quả: `test:e2e` 52/52, `test:unit` 103/103 (khoảng 0,5 giây, chạy không cần DB), `check:core` không vi phạm.

## Bước 1: thử thêm tính năng theo kiểu cũ

- Muốn unit test hàm tính phí, phải tách phép tính ra thành một hàm riêng thì mới gọi được trong test. Nếu để nguyên trong `transfer()` của controller thì phải dựng Nest + Postgres + HTTP.
- Hạn mức "theo ngày" dùng `now()` của DB hoặc `new Date()` ngay trong code, nên test không điều khiển được giờ. Muốn test 23:59 → 00:00:01 thì phải giả lập thời gian cho cả app.

Đường đi của một request (ví dụ nạp tiền):

```
HTTP → WalletController (adapter in) → DepositUseCase (port in) → DepositService
     → UnitOfWork (port out) → PgUnitOfWork → PgWalletRepository / PgLedgerRepository → Postgres
```

## Câu hỏi thiết kế (Bước 2)

### 1. Làm sao để không rút âm khi chạy đồng thời?

**Chọn khoá dòng (pessimistic locking):** `WalletRepository.findByIdsForUpdate()` chạy `SELECT ... FOR UPDATE` trong transaction của unit of work. Request thứ hai muốn sửa cùng ví phải chờ request thứ nhất COMMIT, rồi mới đọc được số dư mới nhất. Domain (`wallet.withdraw()`) vì vậy luôn làm việc trên dữ liệu đúng.

- Chuyển tiền khoá **cả hai ví trong một câu**, `ORDER BY id`. Mọi request khoá theo cùng một thứ tự nên A→B và B→A chạy cùng lúc chỉ xếp hàng, không deadlock.
- Hạn mức ngày cũng được kiểm tra **sau khi đã khoá ví**. Hai lần rút gửi cùng lúc không thể cùng đọc một tổng đã rút cũ rồi cùng lọt qua.

So với cột `version` (optimistic locking):

| | Khoá dòng (`FOR UPDATE`) | Cột `version` |
|---|---|---|
| Khi tranh chấp | Request sau **chờ**, rồi chạy tiếp | Request sau **thất bại** vì version đã đổi, phải thử lại |
| Code | Đơn giản, không cần vòng thử lại | Cần thêm cột, `UPDATE ... WHERE version = $n`, và logic thử lại (ở service hoặc client) |
| Phù hợp | Tranh chấp nhiều trên cùng dòng, ví dụ ví bị rút liên tục | Tranh chấp hiếm, transaction dài, hoặc không giữ được kết nối DB |
| Rủi ro | Giữ khoá lâu làm nghẽn, dễ deadlock nếu khoá sai thứ tự | Tranh chấp nhiều thì thử lại liên tục, tốn công |

Chọn khoá dòng vì: Chặng 0 đã dùng cách này, không phải đổi schema; transaction ngắn; và test "10 request rút cùng lúc" đúng là kiểu tranh chấp nhiều. Với `version`, phần lớn request sẽ bị từ chối rồi phải thử lại.

### 2. Transaction đặt ở đâu khi `core/` không được biết `pg`?

Dùng port **`UnitOfWork`** (`core/ports/out/UnitOfWork.ts`):

```ts
interface UnitOfWork {
  run<T>(work: (repos: { wallets: WalletRepository; ledger: LedgerRepository }) => Promise<T>): Promise<T>;
}
```

- **Use case quyết định ranh giới transaction:** mọi thứ trong `run(...)` là "tất cả hoặc không gì cả". Ném lỗi thì huỷ hết.
- **Adapter lo phần kỹ thuật:** `PgUnitOfWork` lấy một client riêng, `BEGIN`, tạo repository gắn với client đó, rồi `COMMIT` hoặc `ROLLBACK` và `release`. Core không thấy `BEGIN` hay `PoolClient` nào.
- Repository chỉ được đưa vào bên trong `run`, nên rất khó lỡ ghi ra ngoài transaction.
- Bản `InMemoryUnitOfWork` chụp lại dữ liệu trước khi chạy và khôi phục khi có lỗi. Nhờ vậy unit test kiểm tra được "ghi sổ lỗi thì số dư không đổi" mà không cần DB.

Đánh đổi: transaction chỉ bọc được những gì đi qua repository trong `run`. Gửi email hay gọi API ngoài bên trong `run` thì không rollback được; đó là việc của Outbox ở Chặng 2.

### 3. Dữ liệu cho màn lịch sử giao dịch có cần đi qua domain không?

**Không.** `GetHistoryService` chỉ:
1. kiểm tra ví có tồn tại, để phân biệt 404 với danh sách rỗng `[]`;
2. đọc thẳng `LedgerRepository.listByWallet()`.

Không nạp `Wallet`, không mở unit of work, không khoá. Màn lịch sử chỉ đọc, không có quy tắc nghiệp vụ nào để domain kiểm tra. Bắt nó đi qua `Wallet` chỉ thêm code mà không thêm an toàn. Tạo ví và xem ví cũng không dùng unit of work, vì mỗi thao tác chỉ là một câu SQL.

### 4. NestJS DI và interface: inject port bằng gì?

Interface TypeScript biến mất khi chạy, nên Nest không dùng nó làm token được. Mỗi port có một **token `Symbol`** đặt ngay cạnh interface:

```ts
export const UNIT_OF_WORK = Symbol("UnitOfWork");
export interface UnitOfWork { ... }
```

- Adapter in-http inject bằng `@Inject(DEPOSIT_USE_CASE) private readonly depositUseCase: DepositUseCase`.
- Service trong `core/` **không có decorator nào**, vì không được import `@nestjs/*`. `wallet.module.ts` tạo service bằng `useFactory` + `inject`:

```ts
{ provide: WITHDRAW_USE_CASE, useFactory: (uow, clock) => new WithdrawService(uow, clock), inject: [UNIT_OF_WORK, CLOCK] }
```

Chọn `Symbol` thay vì abstract class vì abstract class vẫn là code chạy thật. Nếu dùng abstract class, port trong `core/` sẽ phải có `@Injectable` hoặc bị lẫn với cách DI hoạt động. `Symbol` giữ port là interface thuần, đổi lại là phần nối trong `wallet.module.ts` dài hơn (94 dòng).

## Câu hỏi nhìn lại

### 1. Số file và số dòng code tăng bao nhiêu? Phần tăng thêm mua được gì?

| | Chặng 0 | Chặng 1 |
|---|---|---|
| File code (không tính test) | 6 | 34 |
| Dòng code (không tính test) | 336 | 1.030 (khoảng 3 lần) |
| File / dòng unit test | 0 | 7 file / 651 dòng |

Phần tăng thêm mua được:
- **Unit test chạy không cần DB:** 103 test trong khoảng 0,5 giây. Chặng 0 chỉ có e2e, cần Docker, và phải `TRUNCATE` trước mỗi test.
- **Thay đồng hồ chỉ bằng một dòng:** `new WithdrawService(uow, fakeClock)`. Test được 23:59 → 00:00:01 mà không giả lập giờ cho cả app.
- **Thêm tính năng không phải sửa adapter:** phí và hạn mức chỉ đụng `core/` cộng thêm một câu SQL `sumWithdrawnSince`. Controller gần như không đổi, chỉ trả thêm `amount` và `fee`.
- **Mỗi quy tắc nằm một chỗ:** kiểm tra `amount` từ 3 bản copy giờ còn 1 (`assertValidAmount`).

Cái giá: số dòng tăng gấp 3. Phần lớn là phần nối (port, token, `useFactory`) và các lớp chỉ chuyển dữ liệu qua lại. Đọc một luồng phải mở 5–6 file thay vì 1.

### 2. Quy tắc nằm ở đâu? Người mới phải đọc bao nhiêu file?

| Quy tắc | Nơi đặt |
|---|---|
| Không rút quá số dư, số tiền hợp lệ (nguyên, > 0, ≤ 50 triệu), tên chủ ví | `core/domain/Wallet.ts` (`withdraw`, `transferOut`, `assertValidAmount`, `normalizeOwner`) |
| Phí chuyển tiền 0,5%, tối thiểu 2.000đ, tối đa 50.000đ | `core/domain/TransferFee.ts` |
| Hạn mức 10 triệu/ngày theo giờ Việt Nam | `core/domain/DailyWithdrawLimit.ts` (quy tắc) + `core/services/WithdrawService.ts` (lấy tổng đã rút và gọi kiểm tra) |
| Không tự chuyển cho mình, ví phải tồn tại, thứ tự kiểm tra | `core/services/*Service.ts` |
| Danh sách lỗi nghiệp vụ | `core/domain/error.ts` |

Người mới chỉ cần đọc **`core/domain/` (5 file) và `core/services/` (6 file)**. Họ không cần đọc SQL hay controller, và không có quy tắc nào giấu trong chuỗi SQL như Chặng 0. Còn sót: kiểm tra **kiểu** dữ liệu (`amount` phải là `number`, id phải là uuid) nằm ở controller. Đây là việc của HTTP, không phải nghiệp vụ.

Riêng hạn mức ngày đang bị chia ở hai chỗ, domain và service, vì nó cần dữ liệu lịch sử mà `Wallet` không có.

### 3. Thêm lệnh CLI chuyển tiền cho đội vận hành: phải viết gì?

Chỉ cần **một adapter in mới**, ví dụ `adapters/in/cli/transfer.ts`, khoảng 30 dòng:

1. Đọc `fromId`, `toId`, `amount` từ tham số dòng lệnh.
2. Dựng DI bằng `NestFactory.createApplicationContext(AppModule)`, lấy `TRANSFER_USE_CASE`.
3. Gọi `transferUseCase.transfer({ fromId, toId, amount })`.
4. Đổi `DomainError` thành thông báo và exit code (ví dụ `INSUFFICIENT_FUNDS` → exit 2), thay cho mã HTTP.

Không phải copy gì cả. Phí, khoá ví, thứ tự khoá chống deadlock, transaction, ghi 3 dòng sổ đều đã nằm trong `TransferService` và adapter postgres. Ở Chặng 0 phải copy gần như toàn bộ thân `transfer()`, kể cả câu `FOR UPDATE ORDER BY id`, và viết lại phần xử lý lỗi vì `fail()` gắn với HTTP. Lỗi domain giờ không biết gì về HTTP, nên CLI dùng lại được nguyên vẹn.

### 4. Chỗ nào tách lớp là thừa?

- **Màn lịch sử, xem ví, tạo ví:** `GetHistoryQuery`/`GetWalletQuery`/`CreateWalletUseCase` cộng service tương ứng gần như chỉ chuyển lời gọi qua repository. Dữ liệu lịch sử bị đổi dạng 3 lần: dòng SQL → `LedgerEntry` → JSON phản hồi. Ba thao tác này có thể là một query adapter đọc thẳng DB.
- **Port in cho mỗi use case:** controller có thể gọi thẳng service. Interface chỉ đáng giá khi có nhiều nơi gọi hoặc cần thay bản cài đặt. Hiện chỉ có HTTP, sau này mới thêm CLI.
- **Phần nối trong `wallet.module.ts`:** 94 dòng `provide`/`useFactory`/`inject` là cái giá của việc giữ `core/` không có decorator.

Những chỗ **không** thừa: domain, `UnitOfWork`, `Clock`, và tách `TransferFee`/`DailyWithdrawLimit`. Đây chính là những phần làm cho unit test và đồng hồ giả hoạt động được.

### 5. Domain đang rich hay anemic?

**Phần lớn là rich, còn vài chỗ anemic.**

Dẫn chứng rich:
- `Wallet` tự bảo vệ quy tắc của nó. `deposit`, `withdraw`, `transferOut` kiểm tra số tiền và số dư rồi mới trả về ví mới. Không có setter `balance` nào, và `Wallet` là bất biến (`readonly`), nên không thể tạo một ví âm tiền từ bên ngoài.
- `transferOut(amount, fee)` mang một quy tắc nghiệp vụ thật: người gửi phải đủ tiền cho cả phí, nhưng giới hạn 50 triệu chỉ áp cho tiền chuyển.
- Service không tự cộng trừ số dư. Chúng chỉ điều phối: khoá, gọi domain, lưu, ghi sổ.

Dẫn chứng anemic:
- **Hạn mức ngày:** `WithdrawService` tự lấy tổng đã rút, tự tính mốc 00:00, rồi gọi hàm thuần `exceedsDailyLimit()`. `Wallet` không biết gì về hạn mức. Nếu viết thêm một service rút tiền khác mà quên đoạn này, quy tắc sẽ bị bỏ qua. Cách rich hơn: `wallet.withdraw(amount, { withdrawnToday })`.
- **Cùng ví và ví không tồn tại:** hai quy tắc này nằm trong service, không thuộc entity nào.
- **`LedgerEntry`:** chỉ là kiểu dữ liệu. Việc tính `balanceAfter` cho dòng `TRANSFER_OUT` (`fromAfter.balance + fee`) nằm trong `TransferService`, chưa phải quy tắc của domain.

## Điểm còn hở, cần biết

- **Hai đồng hồ:** mốc 00:00 tính bằng `Clock` của app, nhưng `created_at` lấy `now()` của DB. Nếu hai máy lệch giờ, kết quả có thể sai ở sát nửa đêm. Sửa bằng cách cho `ledger.append()` nhận thời điểm từ `Clock`.
- **Một khác biệt nhỏ với Chặng 0, chưa có test nào kiểm tra:** tự chuyển cho chính mình *với* `amount` là chuỗi trả 400 `INVALID_AMOUNT` thay vì 422 `SAME_WALLET`. Lý do: controller kiểm tra kiểu trước khi service kiểm tra cùng ví.
- **`test/jest-unit.json` đã sửa:** trỏ ts-jest tới `tsconfig.spec.json` (`isolatedModules: true`) để unit test chạy dưới 1 giây (khoảng 0,5 giây thay vì khoảng 1,1 giây). Đổi lại, lúc chạy test không kiểm tra kiểu; kiểm tra kiểu do `npx tsc --noEmit` đảm nhận.
- **`test:chang0` giờ đỏ 4 test**, và đây là điều đúng: các test đó yêu cầu chuyển tiền không có phí.

# Ghi chú chặng 2
# Câu trả lời bước 1
1. Email server chậm 30 giây thì request chuyển tiền chậm 1 phút do phải đợi send email
2. Email server sập thì API trả về lỗi 500. Tiền đã được chuyển. Người dùng thấy báo lỗi sẽ ấn chuyển tiền lại và cứ thế tiền của họ bị âm thầm chuyển đi.
3. Tiến trình bị kill giữa COMMIT và send: sau khi khởi động lại, không có dấu vết nào cho biết "email này chưa gửi" nên không biết ai gửi lại.
4. Trường hợp khách nhận mail chuyển tiền thành công nhưng giao dịch lại bị ROLLBACK khi: lỗi lúc commit, mất kết nối DB. Email gửi đi rồi thì không thu hồi được

Kết luận: cả hai vị trí đặt send đều hỏng, mỗi vị trí hỏng theo một cách. Bạn cần thứ gì để "ghi nhận việc phải gửi email" nguyên tử cùng với việc trừ và cộng tiền

## Nhận xét review Bước 1

| Câu | Đánh giá | Cần sửa / bổ sung |
|---|---|---|
| 1 | ⚠️ Sai số, thiếu ý chính | Code thử gọi `send` **một lần** với bản chậm 30 giây, nên request chậm thêm khoảng **30 giây**, không phải 1 phút. Ý chính bị thiếu: khi `send` nằm **trong** `run()`, transaction còn mở suốt 30 giây đó. Khoá `FOR UPDATE` trên **cả hai ví** bị giữ, và **một kết nối của pool** bị chiếm. Các giao dịch khác chạm vào hai ví này phải xếp hàng. Pool `pg` mặc định có 10 kết nối, nên 10 lần chuyển tiền cùng lúc là treo cả app, kể cả `GET /wallets/:id`. Một hệ thống bên ngoài chậm kéo sập hệ thống của mình. |
| 2 | ✅ Tốt | Có thể thêm: khách bấm lại thì bị trừ hai lần **kể cả phí**. Gốc rễ là chuyển tiền **không idempotent**: chưa có cách nhận ra "đây là lần bấm lại của cùng một yêu cầu". |
| 3 | ✅ Đúng ý chính | Thêm: (a) email mất **vĩnh viễn**, thiết kế này là *at-most-once* (tối đa một lần, có thể không lần nào); (b) phía khách cũng mất kết nối, không biết tiền đã chuyển hay chưa. Lỗi giống câu 2, nhưng còn tệ hơn vì không có phản hồi nào. |
| 4 | ✅ Tốt | Trường hợp tinh tế nên thêm: `send` báo lỗi (ví dụ timeout phía mình) **nhưng SMTP đã nhận email**. Transaction ROLLBACK, email vẫn tới khách. Hệ quả ngược lại (gửi trùng) sẽ quay lại ở câu thiết kế 3 (at-least-once). |
| Kết luận | ❌ Chưa trả lời | Đang chép lại câu hỏi gợi ý. Cần tự viết 1–2 câu trả lời. Gợi ý: thứ duy nhất được ghi nguyên tử cùng tiền là **các dòng trong database**. |

Trình bày: `# Ghi chú chặng 2` và `# Câu trả lời bước 1` cùng là heading cấp 1. Phần con nên là `##`, giống phần Chặng 1.
