-- =====================================================================
-- Expense System — Full-Stack Integration Migration
-- Safe to run multiple times (IF NOT EXISTS). Non-destructive.
-- =====================================================================

ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE;

CREATE SEQUENCE IF NOT EXISTS orders_id_seq START WITH 1001 INCREMENT BY 1;
SELECT setval(
  'orders_id_seq',
  GREATEST(
    1000,
    COALESCE((SELECT MAX(CAST(id AS INTEGER)) FROM orders WHERE id ~ '^[0-9]+$'), 1000)
  ),
  true
);

CREATE TABLE IF NOT EXISTS order_idempotency (
  idempotency_key TEXT PRIMARY KEY,
  order_id        TEXT NOT NULL,
  payload_hash    TEXT NOT NULL,
  response_json   JSONB NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_idempotency (
  request_id   TEXT PRIMARY KEY,
  stock_id     TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_idempotency_created_at ON order_idempotency (created_at);
CREATE INDEX IF NOT EXISTS idx_stock_idempotency_created_at ON stock_idempotency (created_at);

-- =====================================================================
-- SAFE ROLLBACK POLICY:
-- Do NOT drop order_idempotency or stock_idempotency during an application
-- rollback — dropping them allows previously committed requests to replay.
-- Roll back the application deployment only; leave idempotency tables intact.
-- =====================================================================
