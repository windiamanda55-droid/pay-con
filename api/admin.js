import { ensureDatabase } from '../lib/db.js';
import { ADMIN_COOKIE_NAME, clearSessionCookie, getAdminSession } from '../lib/session.js';
import { getAction, jsonResponse, parseRequestBody } from '../lib/http.js';

async function verifyAdmin(request, pool, adminSession) {
    const authCheck = await pool.query(
        "SELECT id FROM users WHERE id = $1 AND role = 'admin' LIMIT 1",
        [adminSession.id]
    );
    if (authCheck.rowCount === 0) {
        const cleared = clearSessionCookie(request, ADMIN_COOKIE_NAME);
        return {
            ok: false,
            response: jsonResponse(
                { success: false, message: 'Sesi admin tidak valid. Silakan login ulang.' },
                401,
                [cleared]
            ),
        };
    }

    return { ok: true, adminId: adminSession.id };
}

async function handleAdmin(request) {
    try {
        const adminSession = getAdminSession(request);
        if (!adminSession?.id) {
            return jsonResponse(
                { success: false, message: 'Akses ditolak. Silakan login sebagai admin.' },
                401
            );
        }

        const pool = await ensureDatabase();
        const auth = await verifyAdmin(request, pool, adminSession);
        if (!auth.ok) {
            return auth.response;
        }

        const action = getAction(request, 'dashboard');
        const data = await parseRequestBody(request);

        switch (action) {
            case 'dashboard': {
                const [uRes, tRes, rRes, sRes, rtRes, usersRes, prodRes, subsRes] =
                    await Promise.all([
                        pool.query("SELECT COUNT(*)::int AS count FROM users WHERE role = 'user'"),
                        pool.query('SELECT COUNT(*)::int AS count FROM transactions'),
                        pool.query(
                            "SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'purchase' AND status = 'success'"
                        ),
                        pool.query(
                            "SELECT COUNT(*)::int AS count FROM subscriptions WHERE status = 'Aktif'"
                        ),
                        pool.query(
                            `SELECT t.id, t.product, t.detail, t.amount, t.type,
                                    TO_CHAR(t.created_at AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY, HH24.MI.SS') AS time,
                                    COALESCE(u.name, 'User') AS user_name
                             FROM transactions t
                             LEFT JOIN users u ON t.user_id = u.id
                             ORDER BY t.id DESC
                             LIMIT 50`
                        ),
                        pool.query(
                            `SELECT id, name, email, role, balance, status,
                                    TO_CHAR(created_at AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY') AS created_at
                             FROM users
                             ORDER BY id ASC`
                        ),
                        pool.query(
                            'SELECT id, name, category, price, status FROM products ORDER BY id ASC'
                        ),
                        pool.query(
                            `SELECT s.id, s.service_name, s.account_email, s.duration, s.price, s.status,
                                    TO_CHAR(s.created_at AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY, HH24.MI') AS created_at,
                                    COALESCE(u.name, 'User') AS user_name
                             FROM subscriptions s
                             LEFT JOIN users u ON s.user_id = u.id
                             ORDER BY s.id DESC`
                        ),
                    ]);

                return jsonResponse({
                    success: true,
                    stats: {
                        users: uRes.rows[0].count,
                        transactions: tRes.rows[0].count,
                        revenue: Number(rRes.rows[0].total),
                        subscriptions: sRes.rows[0].count,
                    },
                    transactions: rtRes.rows.map((row) => ({
                        ...row,
                        amount: Number(row.amount),
                    })),
                    users: usersRes.rows.map((row) => ({
                        ...row,
                        balance: Number(row.balance),
                    })),
                    products: prodRes.rows.map((row) => ({
                        ...row,
                        price: Number(row.price),
                    })),
                    subscriptions: subsRes.rows.map((row) => ({
                        ...row,
                        price: Number(row.price),
                    })),
                });
            }

            case 'add_product': {
                const name = String(data.name ?? '').trim();
                const category = String(data.category ?? 'Payment').trim() || 'Payment';
                const price = Number(data.price ?? 0) || 0;
                const status = String(data.status ?? 'Aktif').trim() || 'Aktif';

                if (!name) {
                    return jsonResponse({ success: false, message: 'Nama produk wajib diisi.' });
                }

                await pool.query(
                    'INSERT INTO products (name, category, price, status) VALUES ($1, $2, $3, $4)',
                    [name, category, price, status]
                );
                return jsonResponse({ success: true, message: 'Produk berhasil ditambahkan.' });
            }

            case 'edit_product': {
                const id = Number.parseInt(data.id ?? '0', 10);
                const name = String(data.name ?? '').trim();
                const category = String(data.category ?? 'Payment').trim() || 'Payment';
                const price = Number(data.price ?? 0) || 0;
                const status = String(data.status ?? 'Aktif').trim() || 'Aktif';

                if (!Number.isInteger(id) || id <= 0 || !name) {
                    return jsonResponse({ success: false, message: 'Data produk tidak lengkap.' });
                }

                await pool.query(
                    'UPDATE products SET name = $1, category = $2, price = $3, status = $4 WHERE id = $5',
                    [name, category, price, status, id]
                );
                return jsonResponse({ success: true, message: 'Produk berhasil diperbarui.' });
            }

            case 'delete_product': {
                const id = Number.parseInt(data.id ?? '0', 10);
                if (!Number.isInteger(id) || id <= 0) {
                    return jsonResponse({ success: false, message: 'ID produk tidak valid.' });
                }

                await pool.query('DELETE FROM products WHERE id = $1', [id]);
                return jsonResponse({ success: true, message: 'Produk berhasil dihapus.' });
            }

            case 'edit_user': {
                const id = Number.parseInt(data.id ?? '0', 10);
                const name = String(data.name ?? '').trim();
                const email = String(data.email ?? '').trim();
                const balance = Number(data.balance ?? 0) || 0;
                const status = String(data.status ?? 'Aktif').trim() || 'Aktif';
                const role = String(data.role ?? 'user').trim() || 'user';

                if (!Number.isInteger(id) || id <= 0 || !name || !email) {
                    return jsonResponse({ success: false, message: 'Data pengguna tidak lengkap.' });
                }

                await pool.query(
                    'UPDATE users SET name = $1, email = $2, balance = $3, status = $4, role = $5 WHERE id = $6',
                    [name, email, balance, status, role, id]
                );
                return jsonResponse({ success: true, message: 'Data user berhasil disimpan.' });
            }

            case 'delete_user': {
                const id = Number.parseInt(data.id ?? '0', 10);
                if (!Number.isInteger(id) || id <= 0) {
                    return jsonResponse({ success: false, message: 'ID user tidak valid.' });
                }

                const check = await pool.query('SELECT role FROM users WHERE id = $1 LIMIT 1', [id]);
                if (check.rows[0]?.role === 'admin') {
                    return jsonResponse({
                        success: false,
                        message: 'Akun administrator tidak boleh dihapus.',
                    });
                }

                await pool.query('DELETE FROM users WHERE id = $1', [id]);
                return jsonResponse({ success: true, message: 'User berhasil dihapus.' });
            }

            case 'toggle_user_status': {
                const userId = Number.parseInt(data.user_id ?? '0', 10);
                if (!Number.isInteger(userId) || userId <= 0) {
                    return jsonResponse({ success: false, message: 'User ID tidak valid.' });
                }

                const res = await pool.query('SELECT status FROM users WHERE id = $1 LIMIT 1', [userId]);
                if (res.rowCount === 0) {
                    return jsonResponse({ success: false, message: 'User tidak ditemukan.' });
                }

                const newStatus = res.rows[0].status === 'Aktif' ? 'Nonaktif' : 'Aktif';
                await pool.query('UPDATE users SET status = $1 WHERE id = $2', [newStatus, userId]);
                return jsonResponse({
                    success: true,
                    newStatus,
                    message: `Status user diubah menjadi ${newStatus}.`,
                });
            }

            case 'toggle_product_status': {
                const productId = Number.parseInt(data.product_id ?? '0', 10);
                if (!Number.isInteger(productId) || productId <= 0) {
                    return jsonResponse({ success: false, message: 'Product ID tidak valid.' });
                }

                const res = await pool.query('SELECT status FROM products WHERE id = $1 LIMIT 1', [
                    productId,
                ]);
                if (res.rowCount === 0) {
                    return jsonResponse({ success: false, message: 'Produk tidak ditemukan.' });
                }

                const newStatus = res.rows[0].status === 'Aktif' ? 'Nonaktif' : 'Aktif';
                await pool.query('UPDATE products SET status = $1 WHERE id = $2', [newStatus, productId]);
                return jsonResponse({
                    success: true,
                    newStatus,
                    message: `Status produk diubah menjadi ${newStatus}.`,
                });
            }

            case 'cancel_subscription': {
                const subId = Number.parseInt(data.subscription_id ?? '0', 10);
                if (!Number.isInteger(subId) || subId <= 0) {
                    return jsonResponse({ success: false, message: 'ID langganan tidak valid.' });
                }

                await pool.query("UPDATE subscriptions SET status = 'Dibatalkan' WHERE id = $1", [
                    subId,
                ]);
                return jsonResponse({
                    success: true,
                    message: 'Langganan berhasil dibatalkan oleh admin.',
                });
            }

            case 'delete_subscription': {
                const subId = Number.parseInt(data.subscription_id ?? '0', 10);
                if (!Number.isInteger(subId) || subId <= 0) {
                    return jsonResponse({ success: false, message: 'ID langganan tidak valid.' });
                }

                await pool.query('DELETE FROM subscriptions WHERE id = $1', [subId]);
                return jsonResponse({ success: true, message: 'Data langganan berhasil dihapus.' });
            }

            default:
                return jsonResponse({ success: false, message: 'Aksi tidak valid.' });
        }
    } catch (err) {
        console.error('Admin API error:', err);
        return jsonResponse(
            { success: false, message: `Koneksi database gagal: ${err.message}` },
            500
        );
    }
}

export async function GET(request) {
    return handleAdmin(request);
}

export async function POST(request) {
    return handleAdmin(request);
}
