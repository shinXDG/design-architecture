# Ví điện tử mini · Chặng 0

> **Mục tiêu:** viết một ví điện tử chạy đúng theo cách **đơn giản nhất có thể**. Controller gọi thẳng SQL, chưa có service, repository hay domain.
> Chúng ta cố tình làm vậy để có một mốc so sánh. Những chỗ bạn thấy khó chịu trong chặng này chính là lý do Hexagonal, DDD và CQRS ra đời.

Thời lượng dự kiến: 1–2 buổi.

---

## 1. Cài đặt

Yêu cầu: Node.js 20 trở lên, Docker.

```bash
npm install
npm run db:up        # chạy PostgreSQL 16 bằng Docker, tự tạo bảng từ db/schema.sql
npm run test:e2e     # chạy bộ test nghiệm thu
npm run start:dev    # chạy server ở http://localhost:3000
```

Nếu bạn dùng Postgres cài sẵn trên máy thay vì Docker: tạo database, chạy `db/schema.sql`, rồi đặt biến `DATABASE_URL` (xem `.env.example`).

Lần chạy test đầu tiên sẽ có **3 test xanh** (phần làm mẫu) và **38 test đỏ**. Việc của bạn là làm cho cả **41 test** đều xanh.

## 2. Đề bài

Một ví điện tử cho phép tạo ví, nạp tiền, rút tiền, chuyển tiền giữa hai ví và xem lịch sử giao dịch.

| # | Endpoint | Thành công | Lỗi |
|---|---|---|---|
| mẫu | `POST /wallets` `{ owner }` | 201 `{ id, owner, balance }` | 400 `INVALID_OWNER` |
| mẫu | `GET /wallets/:id` | 200 `{ id, owner, balance }` | 404 `WALLET_NOT_FOUND` |
| 1 | `POST /wallets/:id/deposit` `{ amount }` | 200 `{ id, owner, balance }` | 400 `INVALID_AMOUNT`, 404 |
| 2 | `POST /wallets/:id/withdraw` `{ amount }` | 200 `{ id, owner, balance }` | 400, 404, 422 `INSUFFICIENT_FUNDS` |
| 3 | `POST /transfers` `{ fromId, toId, amount }` | 201 `{ transferId, from: { id, balance }, to: { id, balance } }` | 400, 404, 422 `SAME_WALLET`, 422 `INSUFFICIENT_FUNDS` |
| 4 | `GET /wallets/:id/transactions` | 200 `[{ type, amount, balanceAfter, transferId, createdAt }]`, mới nhất trước | 404 |

**Quy tắc chung**

- `amount` là **số nguyên VND**, lớn hơn 0 và tối đa 50.000.000 mỗi giao dịch. Chuỗi `"1000"`, số lẻ `1.5`, `null` hay thiếu trường đều trả 400 `INVALID_AMOUNT`.
- Mọi lỗi nghiệp vụ trả về dạng `{ "code": "..." }`. Dùng hàm `fail(status, code)` trong `src/errors.ts`.
- **Số dư không bao giờ được âm**, kể cả khi có nhiều request cùng lúc.
- Chuyển tiền là **tất cả hoặc không gì cả**: lỗi ở bất kỳ bước nào thì không ví nào bị thay đổi.
- Mỗi lần thay đổi số dư phải ghi một dòng vào bảng `transactions`. Hai dòng của cùng một lần chuyển tiền dùng chung `transfer_id`.

## 3. Cách làm

1. Mở `src/wallets.controller.ts` và `src/transfers.controller.ts`, tìm các chỗ `TODO`.
2. Làm theo thứ tự TODO 1 → 4. Sau mỗi TODO, chạy `npm run test:e2e`.
3. Cuối cùng mới làm các test có nhãn **[khó]** và **[thử thách]**. Các test này kiểm tra tình huống nhiều request chạy đồng thời.

**Không sửa file test** để test xanh. Test chính là đề bài.

### Gợi ý khi bị kẹt (đọc khi thật cần)

<details>
<summary>Test [khó]: 10 request rút cùng lúc nhưng số dư bị âm, hoặc có quá 5 request thành công</summary>

Kiểu viết "đọc số dư → kiểm tra trong code JS → UPDATE" có một khe hở: hai request cùng đọc thấy 100.000 rồi cùng rút. Hãy nghĩ cách để **database** tự đảm bảo điều kiện, thay vì kiểm tra ở JS. Có hai hướng: một câu UPDATE có điều kiện, hoặc khóa dòng khi đọc.
</details>

<details>
<summary>Test [thử thách]: A→B và B→A cùng lúc bị lỗi 500</summary>

Hãy đọc log lỗi của Postgres, bạn sẽ thấy chữ *deadlock*. Request 1 khóa A rồi chờ B, đúng lúc request 2 đã khóa B và đang chờ A. Làm sao để mọi request luôn khóa các ví **theo cùng một thứ tự**?
</details>

## 4. Khi đã xanh hết: ghi lại quan sát

Đây là phần quan trọng nhất của Chặng 0. Hãy trả lời ngắn gọn các câu dưới đây vào file `NOTES.md`:

1. Quy tắc "không rút quá số dư" đang nằm ở **những chỗ nào** trong code (JS, câu SQL, constraint)? Nếu có người mới vào team, họ phải đọc bao nhiêu file để biết hết các quy tắc của ví?
2. Đoạn kiểm tra `amount` được lặp lại bao nhiêu lần?
3. Giả sử sếp muốn thêm **phí chuyển tiền 0,5%, tối thiểu 2.000đ** và yêu cầu có unit test cho cách tính phí. Bạn sẽ viết test đó thế nào? Có cần database không?
4. Giả sử cần thêm một **lệnh CLI** để chuyển tiền (cho đội vận hành). Bạn phải copy những đoạn code nào?
5. Bộ test hiện mất bao lâu để chạy? Vì sao?

## 5. Gửi lại để review

Gửi cho Claude:
- Code của bạn (link repo, file zip, hoặc dán nội dung hai file controller),
- Kết quả `npm run test:e2e`,
- File `NOTES.md`.

Claude sẽ review code và các câu trả lời, rồi giao đề **Chặng 1**.

---

### Cấu trúc thư mục

```
db/schema.sql                 # bảng wallets, transactions
src/
  main.ts
  app.module.ts
  db.module.ts                # cung cấp pg Pool qua token PG_POOL
  errors.ts                   # fail(status, code), isUuid()
  wallets.controller.ts       # mẫu + TODO 1, 2, 4
  transfers.controller.ts     # TODO 3
test/wallet.e2e-spec.ts       # 41 test nghiệm thu
docker-compose.yml
```
