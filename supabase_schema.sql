-- PayConnect PostgreSQL Schema (untuk Supabase SQL Editor - opsional)
-- Catatan: Aplikasi otomatis membuat tabel & seed data ini saat pertama kali dijalankan.
-- Jalankan file ini di Supabase SQL Editor hanya jika ingin inisialisasi manual.

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    username VARCHAR(100) UNIQUE,
    password VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    balance NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    category VARCHAR(50) NOT NULL,
    price NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product VARCHAR(100) NOT NULL,
    detail TEXT NOT NULL,
    amount NUMERIC(15, 2) NOT NULL,
    type VARCHAR(20) NOT NULL DEFAULT 'purchase' CHECK (type IN ('purchase', 'topup')),
    status VARCHAR(20) NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON transactions(user_id);

CREATE TABLE IF NOT EXISTS subscriptions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    service_name VARCHAR(100) NOT NULL,
    account_email VARCHAR(150) NOT NULL,
    duration VARCHAR(50) NOT NULL,
    price NUMERIC(15, 2) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'Aktif',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON subscriptions(user_id);

-- Default Products
INSERT INTO products (name, category, price, status)
SELECT v.name, v.category, 0.00, 'Aktif'
FROM (VALUES
    ('Netflix', 'Subscription'),
    ('Spotify', 'Subscription'),
    ('iQIYI', 'Subscription'),
    ('YouTube Premium', 'Subscription'),
    ('Disney+', 'Subscription'),
    ('Viu', 'Subscription'),
    ('Vidio', 'Subscription'),
    ('WeTV', 'Subscription'),
    ('Pulsa', 'Payment'),
    ('Paket Internet', 'Internet'),
    ('Token PLN', 'Payment'),
    ('PDAM', 'Payment'),
    ('E-Toll', 'Payment'),
    ('Tiket Pesawat', 'Travel'),
    ('Tiket Kereta', 'Travel'),
    ('Voucher Game', 'Gaming')
) AS v(name, category)
WHERE NOT EXISTS (SELECT 1 FROM products);
