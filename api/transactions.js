import { ensureDatabase } from '../lib/db.js';
import { getUserSession } from '../lib/session.js';
import { getAction, jsonResponse, parseRequestBody } from '../lib/http.js';

const ALLOWED_TOPUP_METHODS = new Set([
    'E-Wallet - DANA',
    'E-Wallet - GoPay',
    'E-Wallet - OVO',
    'M-Banking - BNI',
    'M-Banking - BRI',
    'M-Banking - Mandiri',
    'M-Banking - BCA',
]);

function formatRupiah(amount) {
    return 'Rp ' + Math.round(Number(amount)).toLocaleString('id-ID');
}

async function resolveActiveUserId(request, pool) {
    const session = getUserSession(request);
    if (session?.id) {
        return session.id;
    }

    // Fallback to demo user when guest interacts without logging in
    const demo = await pool.query(
        "SELECT id FROM users WHERE email = 'user@payconnect.com' LIMIT 1"
    );
    return demo.rows[0]?.id ?? null;
}

async function handleTransactions(request) {
    try {
        const pool = await ensureDatabase();
        const action = getAction(request, 'list');
        const data = await parseRequestBody(request);
        const userId = await resolveActiveUserId(request, pool);

        switch (action) {
            case 'list': {
                if (!userId) {
                    return jsonResponse({
                        success: true,
                        balance: 0,
                        totalTransactions: 0,
                        activeSubscriptions: 0,
                        transactions: [],
                        subscriptions: [],
                    });
                }

                const uRes = await pool.query('SELECT balance FROM users WHERE id = $1 LIMIT 1', [userId]);
                const balance = uRes.rowCount > 0 ? Number(uRes.rows[0].balance) : 0;

                const tRes = await pool.query(
                    `SELECT id, product, detail, amount, type, status,
                            TO_CHAR(created_at AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY, HH24.MI.SS') AS time
                     FROM transactions
                     WHERE user_id = $1
                     ORDER BY id DESC`,
                    [userId]
                );
                const transactions = tRes.rows.map((row) => ({
                    ...row,
                    amount: Number(row.amount),
                }));

                const sRes = await pool.query(
                    `SELECT id, service_name, account_email, duration, price, status,
                            TO_CHAR(created_at AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY, HH24.MI') AS created_at
                     FROM subscriptions
                     WHERE user_id = $1
                     ORDER BY id DESC`,
                    [userId]
                );
                const subscriptions = sRes.rows.map((row) => ({
                    ...row,
                    price: Number(row.price),
                }));

                const activeSubs = subscriptions.filter((sub) => sub.status === 'Aktif').length;

                return jsonResponse({
                    success: true,
                    balance,
                    totalTransactions: transactions.length,
                    activeSubscriptions: activeSubs,
                    transactions,
                    subscriptions,
                });
            }

            case 'topup': {
                if (!userId) {
                    return jsonResponse({ success: false, message: 'Silakan login terlebih dahulu.' });
                }

                const amount =
                    data.amount !== undefined && data.amount !== null && data.amount !== ''
                        ? Number(data.amount)
                        : 100000;

                if (!Number.isFinite(amount) || amount <= 0) {
                    return jsonResponse({ success: false, message: 'Nominal top up tidak valid.' });
                }

                const rawMethod = String(data.method ?? '').trim();
                if (!rawMethod || !ALLOWED_TOPUP_METHODS.has(rawMethod)) {
                    return jsonResponse({
                        success: false,
                        message: 'Metode pembayaran top up tidak valid. Pilih E-Wallet atau M-Banking yang tersedia.',
                    });
                }

                const detailText = `Top Up Saldo via ${rawMethod}`;

                const client = await pool.connect();
                try {
                    await client.query('BEGIN');
                    const updated = await client.query(
                        'UPDATE users SET balance = balance + $1 WHERE id = $2 RETURNING balance',
                        [amount, userId]
                    );
                    if (updated.rowCount === 0) {
                        await client.query('ROLLBACK');
                        return jsonResponse({ success: false, message: 'User tidak ditemukan.' });
                    }

                    await client.query(
                        `INSERT INTO transactions (user_id, product, detail, amount, type, status)
                         VALUES ($1, 'Top Up Saldo', $2, $3, 'topup', 'success')`,
                        [userId, detailText, amount]
                    );

                    await client.query('COMMIT');
                    const newBalance = Number(updated.rows[0].balance);

                    return jsonResponse({
                        success: true,
                        message: `Top Up via ${rawMethod} berhasil sebesar ${formatRupiah(amount)}.`,
                        newBalance,
                    });
                } catch (err) {
                    await client.query('ROLLBACK');
                    return jsonResponse({ success: false, message: `Top Up gagal: ${err.message}` });
                } finally {
                    client.release();
                }
            }

            case 'create': {
                if (!userId) {
                    return jsonResponse({
                        success: false,
                        message: 'Silakan login terlebih dahulu untuk bertransaksi.',
                    });
                }

                const product = String(data.product ?? '').trim();
                const detail = String(data.detail ?? '').trim();
                const amount = data.amount !== undefined ? Number(data.amount) : 0;
                const isSubscription = Boolean(data.isSubscription);
                const subscriptionEmail = String(data.subscriptionEmail ?? '').trim();
                const duration = String(data.duration ?? '').trim();

                if (!product || !Number.isFinite(amount) || amount <= 0) {
                    return jsonResponse({ success: false, message: 'Data transaksi tidak valid.' });
                }

                const client = await pool.connect();
                try {
                    await client.query('BEGIN');
                    const uRes = await client.query(
                        'SELECT balance FROM users WHERE id = $1 FOR UPDATE',
                        [userId]
                    );
                    if (uRes.rowCount === 0) {
                        await client.query('ROLLBACK');
                        return jsonResponse({ success: false, message: 'User tidak ditemukan.' });
                    }

                    const currentBalance = Number(uRes.rows[0].balance);
                    if (currentBalance < amount) {
                        await client.query('ROLLBACK');
                        return jsonResponse({
                            success: false,
                            message: 'Saldo tidak cukup. Silakan lakukan top up terlebih dahulu.',
                        });
                    }

                    await client.query('UPDATE users SET balance = balance - $1 WHERE id = $2', [
                        amount,
                        userId,
                    ]);

                    await client.query(
                        `INSERT INTO transactions (user_id, product, detail, amount, type, status)
                         VALUES ($1, $2, $3, $4, 'purchase', 'success')`,
                        [userId, product, detail, amount]
                    );

                    if (isSubscription) {
                        await client.query(
                            `INSERT INTO subscriptions (user_id, service_name, account_email, duration, price, status)
                             VALUES ($1, $2, $3, $4, $5, 'Aktif')`,
                            [
                                userId,
                                product,
                                subscriptionEmail || 'user@payconnect.com',
                                duration || '1 Bulan',
                                amount,
                            ]
                        );
                    }

                    await client.query('COMMIT');
                    return jsonResponse({
                        success: true,
                        message: 'Pembayaran berhasil.',
                        newBalance: currentBalance - amount,
                    });
                } catch (err) {
                    await client.query('ROLLBACK');
                    return jsonResponse({ success: false, message: `Transaksi gagal: ${err.message}` });
                } finally {
                    client.release();
                }
            }

            case 'cancel_subscription': {
                if (!userId) {
                    return jsonResponse({ success: false, message: 'Silakan login terlebih dahulu.' });
                }

                const subId = Number.parseInt(data.subscription_id ?? '0', 10);
                if (!Number.isInteger(subId) || subId <= 0) {
                    return jsonResponse({ success: false, message: 'ID langganan tidak valid.' });
                }

                const res = await pool.query(
                    "UPDATE subscriptions SET status = 'Dibatalkan' WHERE id = $1 AND user_id = $2",
                    [subId, userId]
                );

                if (res.rowCount > 0) {
                    return jsonResponse({ success: true, message: 'Langganan berhasil dibatalkan.' });
                }
                return jsonResponse({
                    success: false,
                    message: 'Langganan tidak ditemukan atau sudah dibatalkan.',
                });
            }

            case 'delete_subscription': {
                if (!userId) {
                    return jsonResponse({ success: false, message: 'Silakan login terlebih dahulu.' });
                }

                const subId = Number.parseInt(data.subscription_id ?? '0', 10);
                if (!Number.isInteger(subId) || subId <= 0) {
                    return jsonResponse({ success: false, message: 'ID langganan tidak valid.' });
                }

                await pool.query('DELETE FROM subscriptions WHERE id = $1 AND user_id = $2', [
                    subId,
                    userId,
                ]);
                return jsonResponse({ success: true, message: 'Data langganan berhasil dihapus.' });
            }

            default:
                return jsonResponse({ success: false, message: 'Aksi tidak valid.' });
        }
    } catch (err) {
        console.error('Transactions API error:', err);
        return jsonResponse(
            { success: false, message: `Koneksi database gagal: ${err.message}` },
            500
        );
    }
}

export async function GET(request) {
    return handleTransactions(request);
}

export async function POST(request) {
    return handleTransactions(request);
}
