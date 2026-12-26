-- MEVO TECH Batch 2 Durable PostgreSQL Migration (0000_batch2_durable_schema.sql)
-- Non-destructive, idempotent DDL preserving all pre-existing tables and records.

CREATE TABLE IF NOT EXISTS products (
  id text PRIMARY KEY NOT NULL,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  sku text NOT NULL UNIQUE,
  brand text NOT NULL,
  category text NOT NULL,
  sub_category text,
  tagline text,
  description text,
  price_cents integer NOT NULL,
  promotional_price_cents integer,
  cost_price_cents integer,
  primary_image text,
  images jsonb DEFAULT '[]'::jsonb,
  specifications jsonb DEFAULT '[]'::jsonb,
  variants jsonb DEFAULT '[]'::jsonb,
  on_hand_quantity integer NOT NULL DEFAULT 0,
  reserved_quantity integer NOT NULL DEFAULT 0,
  low_stock_threshold integer NOT NULL DEFAULT 2,
  is_active boolean NOT NULL DEFAULT true,
  is_featured boolean NOT NULL DEFAULT false,
  is_new_arrival boolean NOT NULL DEFAULT false,
  placement_slot text DEFAULT 'standard',
  placement_priority integer,
  is_pinned_to_top boolean NOT NULL DEFAULT false,
  warranty_period_months integer DEFAULT 12,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

ALTER TABLE products ADD COLUMN IF NOT EXISTS placement_slot text DEFAULT 'standard';
ALTER TABLE products ADD COLUMN IF NOT EXISTS placement_priority integer;
ALTER TABLE products ADD COLUMN IF NOT EXISTS is_pinned_to_top boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);
CREATE INDEX IF NOT EXISTS idx_products_is_active ON products (is_active);

CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY NOT NULL,
  uid text NOT NULL UNIQUE,
  email text NOT NULL,
  name text,
  role text NOT NULL DEFAULT 'customer',
  phone text,
  status text NOT NULL DEFAULT 'active',
  restriction_reason text,
  avatar text,
  default_address jsonb,
  favourites jsonb DEFAULT '[]'::jsonb,
  auth_provider text NOT NULL DEFAULT 'local',
  password_hash text,
  email_verified boolean NOT NULL DEFAULT false,
  verification_code text,
  verification_expires timestamp,
  verification_attempts integer NOT NULL DEFAULT 0,
  status_updated_at timestamp,
  last_login_at timestamp,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider text NOT NULL DEFAULT 'local';
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_code text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_expires timestamp;
ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS status_updated_at timestamp;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at timestamp;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (email);
CREATE INDEX IF NOT EXISTS idx_users_status ON users (status);

CREATE TABLE IF NOT EXISTS orders (
  id text PRIMARY KEY NOT NULL,
  reference text NOT NULL UNIQUE,
  user_id text,
  customer_email text NOT NULL,
  customer_name text NOT NULL,
  customer_phone text,
  status text NOT NULL DEFAULT 'PENDING_PAYMENT',
  items jsonb NOT NULL,
  subtotal_cents integer NOT NULL,
  discount_cents integer NOT NULL DEFAULT 0,
  shipping_cents integer NOT NULL DEFAULT 0,
  tax_cents integer NOT NULL DEFAULT 0,
  total_cents integer NOT NULL,
  currency text NOT NULL DEFAULT 'ZAR',
  shipping_address jsonb NOT NULL,
  shipping_method jsonb NOT NULL,
  payment_method text,
  courier_name text,
  tracking_number text,
  tracking_url text,
  dispatched_at timestamp,
  delivered_at timestamp,
  payment_attempts jsonb DEFAULT '[]'::jsonb,
  status_history jsonb DEFAULT '[]'::jsonb,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders (user_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer_email ON orders (customer_email);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at);

CREATE TABLE IF NOT EXISTS payment_attempts (
  id text PRIMARY KEY NOT NULL,
  order_reference text NOT NULL REFERENCES orders (reference) ON DELETE CASCADE,
  provider text NOT NULL,
  amount_cents integer NOT NULL,
  currency text NOT NULL DEFAULT 'ZAR',
  status text NOT NULL,
  provider_transaction_id text,
  provider_reference text,
  raw_payload jsonb,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_order_ref ON payment_attempts (order_reference);
CREATE INDEX IF NOT EXISTS idx_payment_attempts_txn_id ON payment_attempts (provider_transaction_id);

CREATE TABLE IF NOT EXISTS reservations (
  id text PRIMARY KEY NOT NULL,
  product_id text NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  variant_id text,
  sku text NOT NULL DEFAULT '',
  quantity integer NOT NULL,
  session_id text NOT NULL,
  order_reference text,
  status text NOT NULL DEFAULT 'ACTIVE',
  expires_at timestamp NOT NULL,
  created_at timestamp DEFAULT now()
);

ALTER TABLE reservations ADD COLUMN IF NOT EXISTS sku text NOT NULL DEFAULT '';
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_reservations_order_ref ON reservations (order_reference);
CREATE INDEX IF NOT EXISTS idx_reservations_session_id ON reservations (session_id);
CREATE INDEX IF NOT EXISTS idx_reservations_status_expires ON reservations (status, expires_at);

CREATE TABLE IF NOT EXISTS stock_movements (
  id text PRIMARY KEY NOT NULL,
  product_id text NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  variant_id text,
  sku text NOT NULL,
  type text NOT NULL,
  quantity_change integer NOT NULL,
  previous_on_hand integer NOT NULL,
  new_on_hand integer NOT NULL,
  reason text NOT NULL,
  order_reference text,
  performed_by text NOT NULL,
  timestamp timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product_id ON stock_movements (product_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_order_ref ON stock_movements (order_reference);
CREATE INDEX IF NOT EXISTS idx_stock_movements_timestamp ON stock_movements (timestamp);

CREATE TABLE IF NOT EXISTS reviews (
  id text PRIMARY KEY NOT NULL,
  product_id text NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  user_id text,
  author_name text NOT NULL,
  rating integer NOT NULL,
  title text NOT NULL,
  comment text NOT NULL,
  is_verified_purchase boolean DEFAULT false,
  created_at timestamp DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reviews_product_id ON reviews (product_id);

CREATE TABLE IF NOT EXISTS coupons (
  code text PRIMARY KEY NOT NULL,
  type text NOT NULL,
  value integer NOT NULL,
  min_order_cents integer DEFAULT 0,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  usage_count integer NOT NULL DEFAULT 0,
  expires_at timestamp,
  max_uses integer,
  created_at timestamp DEFAULT now()
);

ALTER TABLE coupons ADD COLUMN IF NOT EXISTS expires_at timestamp;
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS max_uses integer;

CREATE TABLE IF NOT EXISTS promotions (
  id text PRIMARY KEY NOT NULL,
  kicker text,
  title text NOT NULL,
  subtitle text,
  cta_text text,
  target_category text,
  discount_code text,
  discount_percent integer,
  ends_at timestamp,
  is_active boolean NOT NULL DEFAULT true,
  theme text,
  created_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS price_alerts (
  id text PRIMARY KEY NOT NULL,
  product_id text NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  product_name text NOT NULL,
  product_slug text NOT NULL,
  product_image text NOT NULL,
  email text NOT NULL,
  customer_id text,
  initial_price_cents integer NOT NULL,
  target_price_cents integer NOT NULL,
  target_type text NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE',
  created_at timestamp NOT NULL DEFAULT now(),
  triggered_at timestamp,
  last_notified_price_cents integer
);

CREATE INDEX IF NOT EXISTS idx_price_alerts_product_id ON price_alerts (product_id);
CREATE INDEX IF NOT EXISTS idx_price_alerts_email ON price_alerts (email);
CREATE INDEX IF NOT EXISTS idx_price_alerts_status ON price_alerts (status);

CREATE TABLE IF NOT EXISTS abandoned_carts (
  id text PRIMARY KEY NOT NULL,
  session_id text NOT NULL,
  customer_id text,
  customer_email text,
  customer_name text,
  customer_phone text,
  items jsonb NOT NULL,
  item_count integer NOT NULL DEFAULT 0,
  subtotal_cents integer NOT NULL DEFAULT 0,
  discount_code text,
  discount_cents integer NOT NULL DEFAULT 0,
  estimated_total_cents integer NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'ZAR',
  status text NOT NULL DEFAULT 'ACTIVE',
  recovery_token text NOT NULL UNIQUE,
  recovery_incentive_code text,
  reminder_count integer NOT NULL DEFAULT 0,
  reminder_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_activity_at timestamp NOT NULL DEFAULT now(),
  abandoned_at timestamp,
  last_reminder_sent_at timestamp,
  recovered_at timestamp,
  recovered_order_reference text,
  expires_at timestamp NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_abandoned_carts_session_id ON abandoned_carts (session_id);
CREATE INDEX IF NOT EXISTS idx_abandoned_carts_customer_id ON abandoned_carts (customer_id);
CREATE INDEX IF NOT EXISTS idx_abandoned_carts_status ON abandoned_carts (status);

CREATE TABLE IF NOT EXISTS staff_members (
  id text PRIMARY KEY NOT NULL,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  role text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  department text NOT NULL,
  password_hash text,
  has_password boolean NOT NULL DEFAULT false,
  last_login_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_members_role ON staff_members (role);
CREATE INDEX IF NOT EXISTS idx_staff_members_status ON staff_members (status);

CREATE TABLE IF NOT EXISTS admin_bootstrap_config (
  id text PRIMARY KEY NOT NULL,
  email text NOT NULL,
  name text NOT NULL,
  password_hash text NOT NULL,
  claimed_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  jti text PRIMARY KEY NOT NULL,
  staff_id text NOT NULL REFERENCES staff_members (id) ON DELETE CASCADE,
  email text NOT NULL,
  issued_at timestamp NOT NULL DEFAULT now(),
  expires_at timestamp NOT NULL,
  revoked_at timestamp,
  revoke_reason text
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_staff_id ON admin_sessions (staff_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires_at ON admin_sessions (expires_at);

CREATE TABLE IF NOT EXISTS webhook_idempotency (
  id serial PRIMARY KEY NOT NULL,
  provider text NOT NULL,
  event_key text NOT NULL UNIQUE,
  state text NOT NULL,
  claim_token text NOT NULL,
  order_reference text,
  provider_transaction_id text,
  outcome_status text,
  claimed_at timestamp NOT NULL DEFAULT now(),
  lease_expires_at timestamp NOT NULL,
  processed_at timestamp
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_webhook_idempotency_provider_event ON webhook_idempotency (provider, event_key);
CREATE INDEX IF NOT EXISTS idx_webhook_idempotency_lease ON webhook_idempotency (state, lease_expires_at);

CREATE TABLE IF NOT EXISTS rate_limit_entries (
  key text PRIMARY KEY NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  reset_at timestamp NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_entries_reset_at ON rate_limit_entries (reset_at);

CREATE TABLE IF NOT EXISTS support_tickets (
  id text PRIMARY KEY NOT NULL,
  reference text NOT NULL UNIQUE,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  order_reference text,
  subject text NOT NULL,
  category text NOT NULL,
  priority text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  assigned_to_id text,
  assigned_to_name text,
  replies jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets (status);
CREATE INDEX IF NOT EXISTS idx_support_tickets_customer_email ON support_tickets (customer_email);

CREATE TABLE IF NOT EXISTS audit_logs (
  id text PRIMARY KEY NOT NULL,
  actor text NOT NULL,
  role text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  details text NOT NULL,
  severity text DEFAULT 'info',
  category text DEFAULT 'system',
  ip_address text,
  metadata jsonb,
  timestamp timestamp DEFAULT now()
);

ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS severity text DEFAULT 'info';
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS category text DEFAULT 'system';
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS ip_address text;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS metadata jsonb;

CREATE INDEX IF NOT EXISTS idx_audit_logs_category ON audit_logs (category);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs (timestamp);

CREATE TABLE IF NOT EXISTS third_party_ads (
  id text PRIMARY KEY NOT NULL,
  offer_type text NOT NULL,
  network text NOT NULL,
  brand_name text NOT NULL,
  tagline text NOT NULL,
  headline text NOT NULL,
  description text NOT NULL,
  cta_text text NOT NULL,
  target_url text NOT NULL,
  badge_text text NOT NULL,
  accent_gradient text NOT NULL,
  accent_border text NOT NULL,
  category_tag text NOT NULL,
  target_categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_signals jsonb DEFAULT '[]'::jsonb,
  priority integer NOT NULL DEFAULT 50,
  commission_note text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customer_behavior_events (
  id text PRIMARY KEY NOT NULL,
  customer_id text,
  customer_email text,
  session_id text,
  type text NOT NULL,
  product_id text,
  product_name text,
  category text,
  brand text,
  search_query text,
  coupon_code text,
  ad_offer_id text,
  timestamp timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_behavior_customer_id ON customer_behavior_events (customer_id);
CREATE INDEX IF NOT EXISTS idx_behavior_session_id ON customer_behavior_events (session_id);
CREATE INDEX IF NOT EXISTS idx_behavior_timestamp ON customer_behavior_events (timestamp);

CREATE TABLE IF NOT EXISTS session_customer_links (
  session_id text PRIMARY KEY NOT NULL,
  customer_id text NOT NULL,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS store_settings (
  id text PRIMARY KEY NOT NULL,
  store_name text NOT NULL,
  support_email text NOT NULL,
  support_phone text NOT NULL,
  address text NOT NULL,
  tax_rate_percent integer NOT NULL DEFAULT 15,
  free_shipping_threshold_cents integer NOT NULL DEFAULT 150000,
  pay_fast_enabled boolean NOT NULL DEFAULT true,
  pay_flex_enabled boolean NOT NULL DEFAULT true,
  ozow_enabled boolean NOT NULL DEFAULT true,
  paystack_enabled boolean NOT NULL DEFAULT true,
  crypto_enabled boolean NOT NULL DEFAULT true,
  maintenance_mode boolean NOT NULL DEFAULT false,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shipping_methods (
  id text PRIMARY KEY NOT NULL,
  name text NOT NULL,
  description text NOT NULL,
  price_cents integer NOT NULL,
  estimated_delivery text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0
);
