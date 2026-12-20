-- Chặng 0: schema đơn giản, số dư lưu thẳng trong bảng wallets.
-- Số tiền là số nguyên VND (bigint), không dùng số thực cho tiền.

CREATE TABLE IF NOT EXISTS wallets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner       text        NOT NULL,
  balance     bigint      NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS transactions (
  id             bigserial   PRIMARY KEY,
  wallet_id      uuid        NOT NULL REFERENCES wallets(id),
  type           text        NOT NULL,  -- DEPOSIT | WITHDRAW | TRANSFER_OUT | TRANSFER_IN
  amount         bigint      NOT NULL,
  balance_after  bigint      NOT NULL,
  transfer_id    uuid,                  -- hai dòng của cùng một lần chuyển tiền dùng chung id này
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS transactions_wallet_idx ON transactions (wallet_id, id DESC);
