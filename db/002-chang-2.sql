-- Chặng 2: email của ví và bảng outbox.
-- Chạy được nhiều lần (IF NOT EXISTS).

-- Email không bắt buộc: ví cũ và ví tạo không kèm email có email = NULL
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS email text;

-- Transactional Outbox: email cần gửi được GHI trong cùng transaction với việc chuyển tiền,
-- relay đọc bảng này và gửi sau. Mỗi dòng là một email.
CREATE TABLE IF NOT EXISTS outbox (
  id          bigserial   PRIMARY KEY,                       -- thứ tự ghi, relay lấy theo thứ tự này
  message_id  uuid        NOT NULL UNIQUE DEFAULT gen_random_uuid(),
                                                             -- sinh MỘT lần lúc ghi, giữ nguyên qua mọi lần thử lại
  recipient   text        NOT NULL,
  subject     text        NOT NULL,
  body        text        NOT NULL,
  status      text        NOT NULL DEFAULT 'PENDING'
              CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
                                                             -- FAILED = đã bỏ cuộc sau 5 lần thử
  attempts    int         NOT NULL DEFAULT 0,                -- số lần đã thử gửi
  last_error  text,                                          -- lỗi lần gần nhất, cho người vận hành
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);

-- Relay chỉ quan tâm dòng đang chờ. Partial index giữ nhỏ dù bảng lớn dần.
CREATE INDEX IF NOT EXISTS outbox_pending_idx ON outbox (id) WHERE status = 'PENDING';
