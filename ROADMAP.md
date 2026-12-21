Lộ trình thực hành kiến trúc backend: tiến độ và bàn giao

Cập nhật: 21/12/2026

Mục tiêu

Hiểu sâu Clean / Hexagonal / Onion, DDD, CQRS + Event Sourcing bằng cách tự làm một dự án ví điện tử mini bằng NestJS, theo nguyên tắc "thấy đau trước, refactor sau".

Repo: https://github.com/shinXDG/design-architecture (public)
Trang học lý thuyết + 30 câu phỏng vấn: https://claude.ai/artifact/TK25VAmofS9t9gdQzg48wB
Lộ trình 6 chặng
Chặng	Nội dung	Trạng thái
0	Viết "sai" có chủ ý: controller gọi thẳng SQL. Nạp, rút, chuyển, lịch sử. 41 test e2e.	✅ Xong, đã review
1	Refactor sang Hexagonal (giữ nguyên hành vi), rồi thêm phí chuyển 0,5% (min 2.000, max 50.000, làm tròn lên, người gửi chịu) và hạn mức rút 10 triệu/ngày theo giờ VN. 52 test e2e + unit test tự viết + npm run check:core.	✅ Xong, đã review
2	Thêm kênh vào thứ hai (CLI/consumer), gửi email qua Outbox.	⏳ Đang làm
3	DDD: Event Storming, Money VO, Wallet aggregate, context Khuyến mãi qua domain event, ACL cho cổng thanh toán giả.	Chưa
4	CQRS: màn sao kê với query service / bảng đọc riêng.	Chưa
5	Event Sourcing cho Wallet: projection, expectedVersion, snapshot, upcaster, rebuild projection.	Chưa
6	Nhìn lại, viết ADR.	Chưa
Kết quả review Chặng 0

Đạt, chất lượng tốt. 41/41 test xanh, ổn định qua 3 lần chạy. Chống deadlock đúng (SELECT ... WHERE id IN ($1,$2) ORDER BY id FOR UPDATE). Rút tiền dùng UPDATE ... WHERE balance >= $1. NOTE.md xuất sắc (tự phát hiện thiếu CHECK (balance >= 0), lỗi bị gắn chặt với HTTP, rủi ro TRUNCATE).

Cần sửa trước khi vào Chặng 1:

withdraw: catch đổi mọi lỗi thành 422 INSUFFICIENT_FUNDS. Đã giả lập lỗi DB: rút 5.000đ từ ví có 100.000đ vẫn trả 422, che mất lỗi 500. Sửa: ném lỗi cụ thể tại chỗ phát sinh, catch chỉ throw e.
Lịch sử sắp xếp ORDER BY created_at DESC. now() cố định trong một transaction, nên TRANSFER_OUT và TRANSFER_FEE (Chặng 1) sẽ có thứ tự ngẫu nhiên. Sửa: ORDER BY id DESC.
Điểm nhỏ: withdraw kiểm tra ví trước amount (ngược với deposit) và có câu SELECT thừa; comment "Cộng thẳng" sai ở withdraw; repo có cả package-lock và pnpm-lock.
Kết quả review Chặng 1

Đạt, chất lượng tốt. test:e2e 52/52 ổn định qua 3 lần chạy, test:unit 103/103 trong 0,5 giây, check:core sạch (24 file), tsc --noEmit không lỗi. Điểm mạnh: port UnitOfWork chỉ đưa repository vào bên trong run() nên khó ghi ngoài transaction; token Symbol cộng useFactory giữ core/ không có decorator; hạn mức ngày kiểm tra SAU khi khoá ví; InMemoryUnitOfWork có rollback; NOTES tự chỉ ra "hai đồng hồ" và chỗ anemic của hạn mức ngày.

Cần sửa (đã đưa vào Bước 0 của README-CHANG-2.md):

DepositUseCase/DepositService có thêm method withdraw() rút tiền KHÔNG kiểm tra hạn mức ngày. Chưa adapter nào gọi, nhưng một adapter mới (CLI ở Chặng 2) inject nhầm là vượt hạn mức im lặng. Xoá đi.
Để biết, chưa phải sửa: hai đồng hồ (created_at lấy now() của DB, mốc 00:00 lấy từ Clock), sẽ quan trọng ở Chặng 5; TransferController kiểm tra kiểu amount trước SAME_WALLET (khác Chặng 0, chưa có test); repo vẫn có cả package-lock và pnpm-lock.

Việc tiếp theo

Branch chang-2 đã có: README-CHANG-2.md, test/wallet.e2e-spec.ts (91 test = 52 cũ + 39 mới), @nestjs/testing, script cli và relay, check-core cấm thêm nodemailer/commander/yargs/kafkajs/redis... Đã xoá test/chang0.e2e-spec.ts (còn trên main).
Lần chạy đầu test:e2e không biên dịch được vì thiếu 3 file hợp đồng (EmailSender, RelayOutboxUseCase, src/cli.ts): đúng dự kiến.
Làm theo README-CHANG-2.md. Gửi lại: push branch chang-2, kết quả 4 lệnh (test:e2e, test:unit, check:core, tsc --noEmit), NOTES.md phần Chặng 2.

Ghi chú cho phiên Claude sau
Người học dùng NestJS, Postgres chạy Docker ở cổng 5433 (container vi-dien-tu-mini-db-1). Trong docker-compose và db.module đã đổi sang 5433. Server còn có database wallet_test.
Cách làm đã thống nhất: mỗi chặng có bộ test nghiệm thu (test là đề bài, không sửa test), có câu hỏi ghi vào NOTES.md, Claude review rồi mới giao chặng sau. Không đưa lời giải, chỉ gợi ý khi bị kẹt. Lời giải tham chiếu KHÔNG để trong repo.
Lời giải tham chiếu của Claude đã pass 52/52 test Chặng 1 (khóa ví theo thứ tự id, phí bằng Math.min(50000, Math.max(2000, Math.ceil(a*5/1000))), hạn mức tính bằng tổng WITHDRAW từ 00:00 giờ Asia/Ho_Chi_Minh).
Lời giải tham chiếu Chặng 2 đã pass 91/91, ổn định 3 lần, chạy trên database riêng. Bộ test đã được kiểm chứng ngược (cố tình làm sai relay, CLI, cách đọc amount đều bị bắt). Chi tiết lời giải không ghi ở đây để người học không đọc trước.
