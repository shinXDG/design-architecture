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
