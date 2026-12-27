import { Pool } from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import bcrypt from 'bcryptjs';

let poolInstance = null;
let schemaPromise = null;

function getRawConnectionString() {
    return (
        process.env.POSTGRES_URL ||
        process.env.POSTGRES_PRISMA_URL ||
        process.env.DATABASE_URL ||
        process.env.POSTGRES_URL_NON_POOLING ||
        ''
    ).trim();
}

function buildPoolConfig(rawUrl) {
    if (!rawUrl) {
        throw new Error(
            'Variabel lingkungan database belum dikonfigurasi (POSTGRES_URL atau DATABASE_URL).'
        );
    }

    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch {
        return { connectionString: rawUrl };
    }

    const hostname = parsed.hostname || '';
    const isLocal = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

    // Strip sslmode so node-postgres does not reject Supabase pooler certificates
    parsed.searchParams.delete('sslmode');

    return {
        connectionString: parsed.toString(),
        max: 5,
        idleTimeoutMillis: 15000,
        connectionTimeoutMillis: 10000,
        ssl: isLocal ? false : { rejectUnauthorized: false },
    };
}

/**
 * Return the shared PostgreSQL Pool attached to Vercel Fluid Compute lifecycle.
 */
export function getPool() {
    if (!poolInstance) {
        const config = buildPoolConfig(getRawConnectionString());
        poolInstance = new Pool(config);
        try {
            attachDatabasePool(poolInstance);
        } catch {
            // Safe no-op outside Vercel Fluid Compute runtime
        }
    }
    return poolInstance;
}

const DEFAULT_PRODUCTS = [
    ['Netflix', 'Subscription'],
    ['Spotify', 'Subscription'],
    ['iQIYI', 'Subscription'],
    ['YouTube Premium', 'Subscription'],
    ['Disney+', 'Subscription'],
    ['Viu', 'Subscription'],
    ['Vidio', 'Subscription'],
    ['WeTV', 'Subscription'],
    ['Pulsa', 'Payment'],
    ['Paket Internet', 'Internet'],
    ['Token PLN', 'Payment'],
    ['PDAM', 'Payment'],
    ['E-Toll', 'Payment'],
    ['Tiket Pesawat', 'Travel'],
    ['Tiket Kereta', 'Travel'],
    ['Voucher Game', 'Gaming'],
];

async function initSchemaAndSeed(pool) {
    const check = await pool.query(
        `SELECT
            to_regclass('public.users') AS users_tbl,
            to_regclass('public.products') AS products_tbl,
            to_regclass('public.transactions') AS transactions_tbl,
            to_regclass('public.subscriptions') AS subscriptions_tbl`
    );
    const row = check.rows[0];
    if (row.users_tbl && row.products_tbl && row.transactions_tbl && row.subscriptions_tbl) {
        return;
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        // Prevent concurrent cold-start DDL races across serverless instances
        await client.query('SELECT pg_advisory_xact_lock(729104)');

        await client.query(`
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
            )
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS products (
                id SERIAL PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                category VARCHAR(50) NOT NULL,
                price NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
                status VARCHAR(20) NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS transactions (
                id SERIAL PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                product VARCHAR(100) NOT NULL,
                detail TEXT NOT NULL,
                amount NUMERIC(15, 2) NOT NULL,
                type VARCHAR(20) NOT NULL DEFAULT 'purchase' CHECK (type IN ('purchase', 'topup')),
                status VARCHAR(20) NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'failed')),
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);
        await client.query('CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON transactions(user_id)');

        await client.query(`
            CREATE TABLE IF NOT EXISTS subscriptions (
                id SERIAL PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                service_name VARCHAR(100) NOT NULL,
                account_email VARCHAR(150) NOT NULL,
                duration VARCHAR(50) NOT NULL,
                price NUMERIC(15, 2) NOT NULL,
                status VARCHAR(50) NOT NULL DEFAULT 'Aktif',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);
        await client.query('CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON subscriptions(user_id)');

        // Seed default admin if no admin exists
        const adminCheck = await client.query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
        if (adminCheck.rowCount === 0) {
            const adminPass = await bcrypt.hash('admin123', 10);
            await client.query(
                `INSERT INTO users (name, email, username, password, role, balance, status)
                 VALUES ($1, $2, $3, $4, 'admin', 0.00, 'Aktif')
                 ON CONFLICT (email) DO NOTHING`,
                ['Windy Amanda', 'admin@gmail.com', 'Windy Amanda', adminPass]
            );
        }

        // Seed demo user if not exists
        const userCheck = await client.query("SELECT id FROM users WHERE email = 'user@payconnect.com' LIMIT 1");
        if (userCheck.rowCount === 0) {
            const userPass = await bcrypt.hash('user123', 10);
            await client.query(
                `INSERT INTO users (name, email, username, password, role, balance, status)
                 VALUES ($1, $2, $3, $4, 'user', 0.00, 'Aktif')
                 ON CONFLICT (email) DO NOTHING`,
                ['Windy Amanda', 'user@payconnect.com', 'windyamanda', userPass]
            );
        }

        // Seed default products if table is empty
        const prodCountRes = await client.query('SELECT COUNT(*)::int AS count FROM products');
        if (prodCountRes.rows[0].count === 0) {
            for (const [name, category] of DEFAULT_PRODUCTS) {
                await client.query(
                    `INSERT INTO products (name, category, price, status) VALUES ($1, $2, 0.00, 'Aktif')`,
                    [name, category]
                );
            }
        }

        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

/**
 * Ensure PostgreSQL tables and initial seed data exist once per cold start.
 */
export async function ensureDatabase() {
    const pool = getPool();
    if (!schemaPromise) {
        schemaPromise = initSchemaAndSeed(pool).catch((err) => {
            schemaPromise = null;
            throw err;
        });
    }
    await schemaPromise;
    return pool;
}
