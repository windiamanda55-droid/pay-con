import bcrypt from 'bcryptjs';
import { ensureDatabase } from '../lib/db.js';
import {
    ADMIN_COOKIE_NAME,
    USER_COOKIE_NAME,
    buildSessionCookie,
    clearSessionCookie,
    getAdminSession,
    getUserSession,
} from '../lib/session.js';
import { escapeHtml, getAction, jsonResponse, parseRequestBody } from '../lib/http.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function handleAuth(request) {
    try {
        const pool = await ensureDatabase();
        const action = getAction(request, '');
        const data = await parseRequestBody(request);

        switch (action) {
            case 'me': {
                const userSession = getUserSession(request);
                const adminSession = getAdminSession(request);

                let user = null;
                let admin = null;

                if (userSession?.id) {
                    const res = await pool.query(
                        'SELECT id, name, email, username, role, balance, status FROM users WHERE id = $1 LIMIT 1',
                        [userSession.id]
                    );
                    if (res.rowCount > 0) {
                        const row = res.rows[0];
                        user = { ...row, balance: Number(row.balance) };
                    }
                }

                if (adminSession?.id) {
                    const res = await pool.query(
                        "SELECT id, name, email, username, role, status FROM users WHERE id = $1 AND role = 'admin' LIMIT 1",
                        [adminSession.id]
                    );
                    if (res.rowCount > 0) {
                        admin = res.rows[0];
                    }
                }

                return jsonResponse({
                    success: true,
                    loggedIn: user !== null,
                    user,
                    isAdmin: admin !== null,
                    admin,
                });
            }

            case 'register': {
                const name = String(data.name ?? '').trim();
                const email = String(data.email ?? '').trim();
                const password = String(data.password ?? '').trim();

                if (!name || !email || !password) {
                    return jsonResponse({ success: false, message: 'Semua bidang wajib diisi.' });
                }

                if (!EMAIL_REGEX.test(email)) {
                    return jsonResponse({ success: false, message: 'Format email tidak valid.' });
                }

                const check = await pool.query('SELECT id FROM users WHERE email = $1 LIMIT 1', [email]);
                if (check.rowCount > 0) {
                    return jsonResponse({
                        success: false,
                        message: 'Email sudah terdaftar. Silakan gunakan email lain.',
                    });
                }

                const hashed = await bcrypt.hash(password, 10);
                const insert = await pool.query(
                    `INSERT INTO users (name, email, password, balance, role, status)
                     VALUES ($1, $2, $3, 0.00, 'user', 'Aktif')
                     RETURNING id`,
                    [name, email, hashed]
                );
                const newId = insert.rows[0].id;
                const cookie = buildSessionCookie(request, USER_COOKIE_NAME, {
                    id: newId,
                    role: 'user',
                });

                return jsonResponse(
                    {
                        success: true,
                        message: 'Pendaftaran berhasil! Selamat datang di PayConnect.',
                        user: {
                            id: newId,
                            name,
                            email,
                            role: 'user',
                            balance: 0,
                        },
                    },
                    200,
                    [cookie]
                );
            }

            case 'login': {
                const email = String(data.email ?? '').trim();
                const password = String(data.password ?? '').trim();

                if (!email || !password) {
                    return jsonResponse({ success: false, message: 'Email dan password wajib diisi.' });
                }

                const res = await pool.query('SELECT * FROM users WHERE email = $1 LIMIT 1', [email]);
                const user = res.rows[0];

                if (!user) {
                    return jsonResponse({ success: false, message: 'Email atau password salah.' });
                }

                if (user.status !== 'Aktif') {
                    return jsonResponse({
                        success: false,
                        message: 'Akun Anda dinonaktifkan. Hubungi admin.',
                    });
                }

                const valid = await bcrypt.compare(password, user.password);
                if (!valid) {
                    return jsonResponse({ success: false, message: 'Email atau password salah.' });
                }

                const cookie = buildSessionCookie(request, USER_COOKIE_NAME, {
                    id: user.id,
                    role: user.role,
                });

                return jsonResponse(
                    {
                        success: true,
                        message: `Login berhasil. Selamat datang kembali, ${escapeHtml(user.name)}!`,
                        user: {
                            id: user.id,
                            name: user.name,
                            email: user.email,
                            role: user.role,
                            balance: Number(user.balance),
                        },
                    },
                    200,
                    [cookie]
                );
            }

            case 'admin_login': {
                const username = String(data.username ?? '').trim();
                const password = String(data.password ?? '').trim();

                if (!username || !password) {
                    return jsonResponse({
                        success: false,
                        message: 'Username dan password admin wajib diisi.',
                    });
                }

                const res = await pool.query(
                    `SELECT * FROM users
                     WHERE (username = $1 OR email = $1 OR name = $1) AND role = 'admin'
                     LIMIT 1`,
                    [username]
                );
                const admin = res.rows[0];
                const valid = admin ? await bcrypt.compare(password, admin.password) : false;

                if (!valid) {
                    return jsonResponse({
                        success: false,
                        message: 'Username atau password admin salah.',
                    });
                }

                const cookie = buildSessionCookie(request, ADMIN_COOKIE_NAME, {
                    id: admin.id,
                    role: 'admin',
                });

                return jsonResponse(
                    {
                        success: true,
                        message: 'Login admin berhasil.',
                        admin: {
                            id: admin.id,
                            name: admin.name,
                            role: 'admin',
                        },
                    },
                    200,
                    [cookie]
                );
            }

            case 'logout': {
                const cookie = clearSessionCookie(request, USER_COOKIE_NAME);
                return jsonResponse({ success: true, message: 'Logout berhasil.' }, 200, [cookie]);
            }

            case 'admin_logout': {
                const cookie = clearSessionCookie(request, ADMIN_COOKIE_NAME);
                return jsonResponse({ success: true, message: 'Admin logout berhasil.' }, 200, [cookie]);
            }

            default:
                return jsonResponse({ success: false, message: 'Aksi tidak valid.' });
        }
    } catch (err) {
        console.error('Auth API error:', err);
        return jsonResponse(
            { success: false, message: `Koneksi database gagal: ${err.message}` },
            500
        );
    }
}

export async function GET(request) {
    return handleAuth(request);
}

export async function POST(request) {
    return handleAuth(request);
}
