# Ví điện tử mini · Chặng 2: kênh vào thứ hai và Outbox

> **Mục tiêu:** kiểm chứng lời hứa của Hexagonal bằng hai thay đổi thật.
> 1. Thêm một **driving adapter** mới, lệnh CLI cho đội vận hành, mà **không sửa dòng nào** trong nghiệp vụ.
> 2. Thêm một **driven adapter** mới, gửi email, theo cách **không bao giờ** gây ra cảnh "tiền đã chuyển mà email mất" hay "email đã gửi mà giao dịch lại huỷ". Đó là **Transactional Outbox**.

Thời lượng dự kiến: 3–4 buổi.

---

## 0. Đã chuẩn bị sẵn trên branch `chang-2`

| File | Nội dung |
|---|---|
| `test/wallet.e2e-spec.ts` | Bộ test nghiệm thu mới, **91 test**: giữ nguyên 52 test Chặng 1, thêm 39 test `[MỚI]` |
| `scripts/check-core.mjs` | Thêm vào danh sách cấm: `nodemailer`, thư viện CLI, Kafka/Redis… |
| `package.json` | Thêm `@nestjs/testing` (devDependency) và 2 script: `cli`, `relay` |

```bash
npm run test:e2e     # 91 test, cần Postgres
npm run test:unit    # unit test trong src/, KHÔNG cần Postgres
npm run check:core   # Dependency Rule
npm run cli -- transfer <fromId> <toId> <amount>
npm run relay        # tiến trình gửi email từ outbox (bạn viết src/relay.ts)
```

Lần chạy đầu, `test:e2e` sẽ **không biên dịch được**: bộ test import 3 file mà bạn chưa tạo (xem Bước 2). Đây là điều bình thường.

`test/chang0.e2e-spec.ts` đã được xoá: nó yêu cầu chuyển tiền không có phí, nên không còn là lưới an toàn nữa. Bản đó vẫn còn trên branch `main`.

---

## Bước 0: sửa sau review Chặng 1 (bắt buộc, làm trước)

**`DepositUseCase` đang có thêm method `withdraw()`** (`core/ports/in/DepositUseCase.ts`, `core/services/DepositService.ts`). Nó rút tiền **mà không kiểm tra hạn mức ngày**. Hiện chưa adapter nào gọi nó, nhưng ở chặng này bạn sẽ viết adapter mới. Chỉ cần một lần inject nhầm `DEPOSIT_USE_CASE` rồi gọi `.withdraw()` là hạn mức 10 triệu/ngày bị vượt qua một cách im lặng.

Đây đúng là rủi ro bạn đã tự nêu ở NOTES Chặng 1, câu 5 ("viết thêm một service rút tiền khác mà quên đoạn này"). Giờ nó đã có thật trong code. Xoá method này đi, kèm test của nó nếu có, rồi commit riêng.

Sau khi sửa, hãy tự hỏi: có cách nào để **không thể** rút tiền mà bỏ qua hạn mức không? Chặng 3 (DDD, aggregate) sẽ quay lại câu hỏi này.

---

## Bước 1: thấy đau trước (tối đa 20 phút)

Thử cách "tự nhiên" nhất: trong `TransferService`, ngay sau khi `unitOfWork.run(...)` xong, gọi thẳng một `EmailSender` để gửi email. Chưa cần chạy được, chỉ cần viết ra rồi ghi vào `NOTES.md`:

1. Email server chậm 30 giây thì request chuyển tiền chậm bao lâu?
2. Email server sập thì API trả về gì? Tiền đã chuyển chưa? Người dùng có thể bấm chuyển lại không?
3. Tiến trình bị kill **giữa** lúc COMMIT xong và lúc gửi email thì sao?
4. Nếu chuyển việc gửi email vào **bên trong** `run(...)`, trước COMMIT, thì có trường hợp nào khách nhận email "đã chuyển thành công" mà giao dịch lại bị ROLLBACK không?

Sau đó bỏ phần vừa thử đi.

---

## Bước 2: hợp đồng bắt buộc

Bộ test thay email server thật bằng một **email server giả**, qua DI: `overrideProvider(EMAIL_SENDER)`. Test cũng gọi relay trực tiếp, qua `app.get(RELAY_OUTBOX_USE_CASE)`. Vì vậy 3 file dưới đây phải có **đúng tên, đúng đường dẫn, đúng kiểu**. Phần cài đặt bên trong là của bạn.

```ts
// src/wallet/core/ports/out/EmailSender.ts
export const EMAIL_SENDER = Symbol("EmailSender");
export interface EmailMessage {
  messageId: string; // định danh ỔN ĐỊNH của email: thử lại bao nhiêu lần cũng giữ nguyên
  to: string;
  subject: string;
  text: string;
}
export interface EmailSender {
  send(message: EmailMessage): Promise<void>; // ném lỗi nghĩa là gửi thất bại
}

// src/wallet/core/ports/in/RelayOutboxUseCase.ts
export const RELAY_OUTBOX_USE_CASE = Symbol("RelayOutboxUseCase");
export interface RelayResult {
  sent: number;   // số email gửi thành công trong lần chạy này
  failed: number; // số lần gửi thất bại trong lần chạy này
}
export interface RelayOutboxUseCase {
  relayOnce(): Promise<RelayResult>; // quét outbox MỘT lần, gửi những gì đang chờ
}

// src/cli.ts
export interface CliIO {
  out(line: string): void; // stdout
  err(line: string): void; // stderr
}
export function runCli(argv: string[], io: CliIO): Promise<number>; // trả về exit code
// Khi chạy trực tiếp (npm run cli -- ...), file này tự gọi runCli với process.argv và đặt exit code.
```

Hai provider `EMAIL_SENDER` và `RELAY_OUTBOX_USE_CASE` phải được đăng ký trong một module mà `AppModule` import.

### Migration

Tự viết `db/002-chang-2.sql`, gồm:

- cột `email` (cho phép NULL) trong bảng `wallets`;
- bảng tên **`outbox`**. Tên bảng là bắt buộc, vì test `TRUNCATE outbox` và có một test tạm đổi tên bảng này. Các cột do bạn thiết kế.

Chạy migration trên **mọi** database mà test dùng:

```bash
docker compose exec -T db psql -U wallet -d wallet < db/002-chang-2.sql
```

Thêm file này vào `docker-compose.yml`, làm file init thứ hai (`02-...sql`), để người clone repo về có đủ bảng ngay từ đầu.

---

## Bước 3: lệnh CLI cho đội vận hành

| Lệnh | Thành công (exit 0, một dòng JSON ra stdout) |
|---|---|
| `show <walletId>` | `{ id, owner, balance }` |
| `deposit <walletId> <amount>` | `{ id, owner, balance }` |
| `withdraw <walletId> <amount>` | `{ id, owner, balance }` |
| `transfer <fromId> <toId> <amount>` | `{ transferId, amount, fee, from: { id, balance }, to: { id, balance } }`, giống HTTP |

| Tình huống | Exit code | Ra đâu |
|---|---|---|
| Thành công | **0** | 1 dòng JSON ra `out` |
| Lỗi nghiệp vụ (`INSUFFICIENT_FUNDS`, `DAILY_LIMIT_EXCEEDED`, `WALLET_NOT_FOUND`, …) | **2** | 1 dòng `{"code":"..."}` ra `err`, không in gì ra `out` |
| Sai cú pháp: lệnh lạ, thiếu hoặc thừa tham số | **1** | hướng dẫn sử dụng ra `err` |

Quy tắc:

- `amount` trên dòng lệnh **chỉ gồm chữ số** (`"100000"`). Các chuỗi như `"1.5"`, `"1e5"`, `"0x10"`, `"-5"`, `"10 000"`, `""` đều là `INVALID_AMOUNT`. Cẩn thận: `Number("1e5")` bằng `100000`.
- Id sai định dạng thì báo `WALLET_NOT_FOUND`, giống HTTP.
- Mọi quy tắc nghiệp vụ áp dụng **y hệt** HTTP: phí, hạn mức ngày (dùng chung với HTTP), email qua outbox.
- Chạy xong thì tiến trình **phải tự thoát ngay**. Có một test chạy CLI như một tiến trình thật, và test này thất bại nếu tiến trình chưa thoát sau 6 giây.

---

## Bước 4: email báo chuyển tiền qua Outbox

### Nghiệp vụ

- `POST /wallets` nhận thêm `email`, không bắt buộc. Có gửi thì sau khi bỏ khoảng trắng hai đầu, email phải có dạng `x@y.z`, không chứa khoảng trắng; sai thì trả 400 `INVALID_EMAIL` và không tạo ví. `null` hoặc không gửi thì ví không có email.
- **API không trả email ra ngoài**: phản hồi của ví vẫn là `{ id, owner, balance }`.
- Mỗi lần **chuyển tiền thành công**, ví gửi và ví nhận (ví nào có email) mỗi ví nhận một email. Nội dung có `transferId` để đối chiếu với lịch sử giao dịch. Tiêu đề không được rỗng. Lời văn do bạn viết.
- Chuyển thất bại, nạp hoặc rút: không gửi email.

### Outbox

- Email được **ghi vào bảng `outbox` trong cùng transaction** với việc trừ và cộng tiền. Không ghi được outbox thì cả lần chuyển tiền bị huỷ.
- App HTTP và CLI **không bao giờ tự gửi email**, kể cả chạy ngầm bằng `setInterval`. Chỉ relay mới gửi.
- `relayOnce()` lấy tối đa 100 email đang chờ, gửi từng email, rồi trả về `{ sent, failed }`.
  - Gửi lỗi thì email ở lại để lần sau thử tiếp, với **cùng `messageId`**.
  - Một email đã thử **5 lần** đều lỗi thì không thử nữa. Email lỗi **không được chặn** các email khác.
  - **Hai relay chạy cùng lúc** (ví dụ chạy 2 bản `npm run relay`): mỗi email chỉ được gửi **đúng một lần**.
- `src/relay.ts` (`npm run relay`): tiến trình chạy `relayOnce()` mỗi giây. Ctrl+C thì chờ lượt đang chạy xong rồi thoát sạch.
- Adapter gửi thật: tối thiểu là `ConsoleEmailSender`, in email ra màn hình. Nếu muốn thấy hộp thư thật, thêm [Mailpit](https://mailpit.axllent.org/) vào `docker-compose.yml` (SMTP cổng 1025, giao diện web cổng 8025) và viết adapter SMTP. Phần này không bắt buộc.

### Unit test bắt buộc (bạn tự viết, đặt trong `src/`)

Vẫn phải chạy được **khi đã tắt database** và mất dưới 1 giây.

- **Relay** (outbox in-memory + email server giả): gửi thành công thì không gửi lại; gửi lỗi thì lần sau thử lại với cùng `messageId`; đến lần lỗi thứ 5 thì dừng hẳn; một email lỗi không chặn email khác.
- **TransferService ghi outbox:** cả hai ví có email, chỉ một ví có email, không ví nào có email; và chuyển thất bại thì không có gì trong outbox.
- **Đọc tham số CLI:** viết thành hàm thuần, test đủ các chuỗi `amount` hợp lệ và không hợp lệ ở Bước 3.
- **Kiểm tra email:** các trường hợp hợp lệ và không hợp lệ.

---

## Câu hỏi thiết kế (tự quyết định, ghi lý do vào NOTES.md)

1. **Outbox thuộc lớp nào?** Port ghi outbox nằm trong `UnitOfWork` cùng `wallets` và `ledger`, hay ở chỗ khác? `TransferService` có nên biết tới "email", "tiêu đề", "nội dung" không? Nếu không thì nó nên ghi lại điều gì? (Gợi ý: *sự việc đã xảy ra*. Chặng 3 sẽ gọi nó là domain event.)
2. **Relay chạy đồng thời.** Có ít nhất 3 cách qua được test "hai relay cùng lúc": `FOR UPDATE SKIP LOCKED`, `FOR UPDATE` thường, hoặc đánh dấu "đang gửi" kèm thời hạn (lease). Mỗi cách đánh đổi gì? Cách của bạn có **giữ transaction DB mở trong lúc chờ SMTP** không, và điều đó tệ ở chỗ nào?
3. **At-least-once.** Với thiết kế của bạn, khi nào một người có thể nhận **hai** email giống hệt nhau? (Gợi ý: SMTP đã nhận email nhưng relay chết trước khi kịp đánh dấu đã gửi.) `messageId` giúp gì trong trường hợp đó, và ai phải dùng nó?
4. **CLI dựng DI thế nào?** Dùng lại nguyên `AppModule` (có cả HTTP controller) hay tạo một module riêng cho CLI? Mỗi cách đánh đổi gì?
5. **Email ra ngoài API.** Vì sao test cấm trả `email` trong phản hồi? Nếu sau này cần màn "hồ sơ" có email thì bạn đặt nó ở đâu?

## Câu hỏi nhìn lại

1. Để thêm CLI, bạn phải **sửa** bao nhiêu file trong `core/`? Thêm bao nhiêu dòng? So với dự đoán của bạn ở NOTES Chặng 1, câu 3 ("chỉ cần một adapter, khoảng 30 dòng") thì sao?
2. Bảng `outbox` sẽ lớn mãi. Bạn dọn nó thế nào, và giữ email lỗi (đã bỏ sau 5 lần) ở đâu để người vận hành xử lý?
3. Relay của bạn có đảm bảo **thứ tự** không? Ở bài toán này thứ tự có quan trọng không? Cho một ví dụ nghiệp vụ mà thứ tự là bắt buộc.
4. Tiến trình relay chết suốt 1 giờ thì chuyện gì xảy ra với khách hàng? Với dữ liệu? Làm sao để biết relay đang chết (bạn sẽ đo chỉ số nào)?
5. Đang thử lại liên tục mỗi giây, chưa có **backoff**. Vì sao điều đó tệ khi email server quá tải? Muốn thêm backoff thì cần port nào đã có từ Chặng 1?

---

## Tiêu chí đạt

- [ ] `npm run test:e2e`: 91/91 xanh, ổn định qua 3 lần chạy
- [ ] `npm run test:unit`: xanh khi database đã tắt (`docker compose stop`), dưới 1 giây
- [ ] `npm run check:core`: không vi phạm
- [ ] `npx tsc --noEmit`: không lỗi
- [ ] `npm run relay` chạy được, thấy email được "gửi" (ra console hoặc Mailpit), Ctrl+C thoát sạch
- [ ] `DepositUseCase.withdraw` đã bị xoá
- [ ] `NOTES.md` có phần Chặng 2: Bước 1, 5 câu thiết kế, 5 câu nhìn lại

## Gợi ý khi bị kẹt (chỉ đọc khi thật cần)

<details>
<summary>Cả bộ test báo lỗi biên dịch, không chạy được test nào</summary>

Bộ test cần đủ 3 file ở Bước 2, với đúng tên export. ts-jest kiểm tra kiểu: chỉ cần `EmailMessage` thiếu một trường là cả file test không biên dịch được. Đọc dòng lỗi đầu tiên, nó chỉ đúng chỗ.
</details>

<details>
<summary><code>overrideProvider(EMAIL_SENDER)</code> không có tác dụng: email vẫn ra console</summary>

`overrideProvider` chỉ thay được provider **được đăng ký bằng đúng token đó**. Nếu relay tự `new ConsoleEmailSender()` bên trong `useFactory` thay vì nhận nó qua `inject: [EMAIL_SENDER]`, thì không có gì để thay cả. Đây cũng chính là lý do Hexagonal bắt nhận dependency từ ngoài vào.
</details>

<details>
<summary>Test "chạy như một tiến trình thật" bị timeout</summary>

Tiến trình Node chỉ thoát khi không còn gì giữ event loop. `pg.Pool` giữ các kết nối rảnh khoảng 10 giây. Hãy xem `INestApplicationContext` có method nào để đóng mọi thứ lại, kể cả `DbModule.onModuleDestroy`, và gọi nó **cả khi lệnh lỗi**.
</details>

<details>
<summary>Test "hai relay chạy cùng lúc" gửi 40 email thay vì 20</summary>

Hai relay cùng `SELECT` thấy 20 email đang chờ, rồi cùng gửi. Cần để database đảm bảo mỗi dòng chỉ một relay được nhận. Đọc tài liệu Postgres về `SELECT ... FOR UPDATE` và tuỳ chọn `SKIP LOCKED`.
</details>

<details>
<summary>Test "không ghi được outbox thì chuyển tiền bị huỷ" vẫn thấy tiền bị trừ</summary>

Việc ghi outbox đang chạy trên một kết nối khác với kết nối của transaction chuyển tiền (ví dụ dùng thẳng `Pool`), hoặc chạy sau khi đã COMMIT. Nó phải đi qua cùng repository set mà `UnitOfWork.run` đưa cho bạn.
</details>

## Gửi lại để review

Push branch `chang-2` (hoặc gửi file zip **không kèm** `node_modules`), kèm kết quả 4 lệnh kiểm tra ở trên và `NOTES.md`. Sau đó là **Chặng 3: DDD**, gồm Event Storming, Money value object, aggregate `Wallet` và domain event. Outbox của bạn sẽ được dùng lại để phát integration event.
