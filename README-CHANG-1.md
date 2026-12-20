# Ví điện tử mini · Chặng 1: Hexagonal

> **Mục tiêu:** chuyển code Chặng 0 sang **Hexagonal (Ports & Adapters)**, rồi dùng cấu trúc mới để thêm hai tính năng có quy tắc nghiệp vụ thật sự: **phí chuyển tiền** và **hạn mức rút mỗi ngày**.
> Kết thúc chặng này, bạn sẽ tự trải nghiệm được: test quy tắc nghiệp vụ không cần database, và thay đồng hồ hệ thống bằng đồng hồ giả chỉ trong một dòng.

Thời lượng dự kiến: 3–5 buổi.

---

## 0. Chép các file của chặng này vào dự án

Chép đè vào dự án Chặng 0 của bạn:

```
test/wallet.e2e-spec.ts     # bộ test nghiệm thu mới (52 test)
test/jest-unit.json         # cấu hình chạy unit test trong src/
scripts/check-core.mjs      # kiểm tra Dependency Rule
README-CHANG-1.md           # file này
```

Thêm 2 script vào `package.json`:

```json
"test:unit": "jest --config ./test/jest-unit.json",
"check:core": "node scripts/check-core.mjs"
```

Trước khi làm gì khác, **commit trạng thái hiện tại** và tạo branch `chang-1`. Branch Chặng 0 là mốc để so sánh ở cuối chặng.

---

## Bước 1: Thử thêm tính năng theo kiểu cũ (tối đa 30 phút)

Đọc phần **Đề bài nghiệp vụ** ở Bước 3, rồi thử thêm phí chuyển tiền **ngay trong controller**, đồng thời viết một unit test cho cách tính phí.

Bạn không cần làm xong. Mục đích là ghi lại vào `NOTES.md` cảm giác khi làm: muốn test hàm tính phí thì phải dựng những gì? Còn hạn mức "theo ngày" thì test kiểu gì khi giờ hệ thống luôn là *bây giờ*?

Sau đó `git stash` hoặc bỏ phần vừa thử đi.

---

## Bước 2: Refactor sang Hexagonal, chưa thay đổi hành vi

Đây là quy tắc quan trọng của mọi lần refactor: **thay đổi cấu trúc và thay đổi hành vi không làm cùng lúc.**

Ở bước này, hãy chạy **bộ test cũ của Chặng 0** (giữ lại một bản, ví dụ `test/chang0.e2e-spec.ts`) để làm lưới an toàn. Bộ test cũ phải **xanh liên tục** trong suốt quá trình refactor.

Cấu trúc gợi ý:

```
src/
  wallet/
    core/
      domain/            # Wallet, Money, các lỗi domain
      ports/
        in/              # DepositUseCase, WithdrawUseCase, TransferUseCase, GetHistoryQuery
        out/             # WalletRepository, Clock, UnitOfWork (hoặc tên bạn chọn)
      services/          # cài đặt các use case
    adapters/
      in/http/           # controller NestJS: chỉ đổi request ↔ command, lỗi domain ↔ HTTP
      out/postgres/      # cài đặt repository bằng pg
      out/clock/         # SystemClock
    wallet.module.ts     # nối port với adapter bằng provider của NestJS
  app.module.ts
```

**Luật bắt buộc:** không file nào trong `core/` được import `@nestjs/*`, `pg`, `express`, hay file nằm ngoài `core/`. Chạy `npm run check:core` để kiểm tra.

Vài câu hỏi thiết kế bạn sẽ gặp và **phải tự quyết định**, rồi ghi lý do vào `NOTES.md`:

1. **Đảm bảo không rút âm khi chạy đồng thời.** Ở Chặng 0, quy tắc này nằm trong câu SQL. Giờ quy tắc nằm trong domain (`wallet.withdraw()`), vậy làm sao để hai request không cùng đọc một số dư cũ? Gợi ý có hai hướng: khóa dòng khi nạp (`SELECT ... FOR UPDATE` trong transaction), hoặc thêm cột `version` (optimistic locking). Mỗi cách đánh đổi gì?
2. **Transaction đặt ở đâu?** Use case cần "tất cả hoặc không gì cả", nhưng `core/` không được biết `pg`. Làm sao để use case điều khiển transaction mà không import thư viện database?
3. **Dữ liệu cho màn lịch sử giao dịch có cần đi qua domain không?**
4. **NestJS DI và interface:** interface TypeScript biến mất khi chạy, vậy inject port bằng gì? (Gợi ý: token dạng `Symbol` hoặc abstract class.)

---

## Bước 3: Thêm tính năng mới trong cấu trúc mới

Chuyển sang bộ test mới `test/wallet.e2e-spec.ts`. Các test bị đổi so với Chặng 0 được đánh dấu `[ĐỔI]`, test mới được đánh dấu `[MỚI]`.

### Đề bài nghiệp vụ

**Phí chuyển tiền**
- Phí = **0,5%** số tiền chuyển, **làm tròn lên** đến đồng.
- Tối thiểu **2.000đ**, tối đa **50.000đ**.
- Người gửi chịu phí: ví gửi bị trừ `amount + fee`, ví nhận nhận đủ `amount`.
- Số dư không đủ cho `amount + fee` thì trả 422 `INSUFFICIENT_FUNDS`.
- Phản hồi thêm hai trường: `{ transferId, amount, fee, from, to }`.
- Lịch sử của ví gửi có thêm một dòng `TRANSFER_FEE`, dùng chung `transferId`, ghi **sau** dòng `TRANSFER_OUT`.

**Hạn mức rút mỗi ngày**
- Tổng tiền **rút** trong một ngày của mỗi ví tối đa **10.000.000đ**. Vượt hạn mức thì trả 422 `DAILY_LIMIT_EXCEEDED`.
- "Một ngày" tính theo **giờ Việt Nam** (Asia/Ho_Chi_Minh), bắt đầu lúc 00:00.
- Chuyển tiền **không** tính vào hạn mức rút.

### Unit test bắt buộc (bạn tự viết, đặt trong `src/`)

Chạy bằng `npm run test:unit`. Bộ unit test phải chạy được **khi đã tắt database** (`docker compose stop`) và mất dưới 1 giây.

- **Phí:** đủ các mốc 100.000, 400.000, 1.234.567, 10.000.000, 20.000.000, cùng một số tiền ngay dưới và ngay trên mức tối thiểu và tối đa.
- **Hạn mức:** dùng **đồng hồ giả** để kiểm tra:
  - 23:59 ngày 1 rút 10 triệu, rồi 23:59:30 cùng ngày rút thêm 1đ thì bị từ chối.
  - 23:59 ngày 1 rút 10 triệu, rồi 00:00:01 ngày 2 rút tiếp 10 triệu thì được phép.
  - Lưu ý: 00:00 giờ Việt Nam là **17:00 UTC của ngày hôm trước**. Có ít nhất một test chứng minh bạn không tính ngày theo UTC.
- **Use case chuyển tiền:** dùng repository in-memory để kiểm tra số dư cuối của cả hai ví, tiền phí, và trường hợp thiếu tiền.

---

## Tiêu chí đạt

- [ ] `npm run test:e2e`: 52/52 xanh
- [ ] `npm run test:unit`: xanh, chạy được khi database đã tắt
- [ ] `npm run check:core`: không vi phạm
- [ ] Không còn controller nào gọi `pg` trực tiếp
- [ ] `NOTES.md` trả lời 4 câu hỏi thiết kế ở Bước 2 và các câu dưới đây

## Câu hỏi nhìn lại (ghi vào NOTES.md)

1. So với Chặng 0, số file và số dòng code tăng bao nhiêu? Phần tăng thêm đó mua được điều gì?
2. Giờ quy tắc "không rút quá số dư" và "hạn mức ngày" nằm ở đâu? Một người mới vào team cần đọc bao nhiêu file để biết hết các quy tắc?
3. Muốn thêm **lệnh CLI** chuyển tiền cho đội vận hành, bạn phải viết những gì? So với câu trả lời ở Chặng 0 thì sao?
4. Có chỗ nào bạn thấy tách lớp là **thừa** không? (Gợi ý: màn lịch sử giao dịch.)
5. Domain của bạn đang **rich** hay **anemic**? Lấy dẫn chứng từ code.

## Gửi lại để review

Gửi cho Claude link repo (để chế độ Public, hoặc kết nối GitHub với Claude), hoặc file zip **không kèm** `node_modules`, kèm kết quả 3 lệnh kiểm tra ở trên và file `NOTES.md`. Sau đó là **Chặng 2**: thêm kênh vào thứ hai và gửi email bằng Outbox.
