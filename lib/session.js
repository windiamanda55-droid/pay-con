import crypto from 'node:crypto';

export const USER_COOKIE_NAME = 'payconnect_user';
export const ADMIN_COOKIE_NAME = 'payconnect_admin';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

let warnedMissingSecret = false;

function getSecretKey() {
    const explicit = process.env.SESSION_SECRET?.trim();
    if (explicit) {
        return explicit;
    }

    if (!warnedMissingSecret) {
        warnedMissingSecret = true;
        console.warn(
            '[PayConnect] SESSION_SECRET belum diset; menggunakan fallback key turunan. Set SESSION_SECRET di Vercel Environment Variables untuk keamanan produksi.'
        );
    }

    const seed =
        process.env.POSTGRES_URL ||
        process.env.DATABASE_URL ||
        'payconnect-local-development-secret';
    return crypto.createHash('sha256').update(`payconnect-session:${seed}`).digest('hex');
}

function base64UrlEncode(input) {
    return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
    return Buffer.from(input, 'base64url').toString('utf8');
}

function signPayload(payloadObj) {
    const payload = {
        ...payloadObj,
        exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
    };
    const encoded = base64UrlEncode(JSON.stringify(payload));
    const sig = crypto
        .createHmac('sha256', getSecretKey())
        .update(encoded)
        .digest('base64url');
    return `${encoded}.${sig}`;
}

function verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [encoded, providedSig] = parts;
    const expectedSig = crypto
        .createHmac('sha256', getSecretKey())
        .update(encoded)
        .digest('base64url');

    const providedBuf = Buffer.from(providedSig);
    const expectedBuf = Buffer.from(expectedSig);
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    try {
        const parsed = JSON.parse(base64UrlDecode(encoded));
        if (!parsed || typeof parsed.exp !== 'number') return null;
        if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
        return parsed;
    } catch {
        return null;
    }
}

export function parseCookies(request) {
    const header = request.headers.get('cookie');
    if (!header) return {};

    const result = {};
    for (const part of header.split(';')) {
        const eqIdx = part.indexOf('=');
        if (eqIdx === -1) continue;
        const key = part.slice(0, eqIdx).trim();
        const val = part.slice(eqIdx + 1).trim();
        if (key) {
            try {
                result[key] = decodeURIComponent(val);
            } catch {
                result[key] = val;
            }
        }
    }
    return result;
}

function isHttpsRequest(request) {
    const proto = request.headers.get('x-forwarded-proto');
    if (proto) return proto.split(',')[0].trim() === 'https';
    return request.url.startsWith('https://') || process.env.VERCEL === '1';
}

export function buildSessionCookie(request, name, payloadObj) {
    const value = signPayload(payloadObj);
    const secureAttr = isHttpsRequest(request) ? '; Secure' : '';
    return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secureAttr}`;
}

export function clearSessionCookie(request, name) {
    const secureAttr = isHttpsRequest(request) ? '; Secure' : '';
    return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureAttr}`;
}

export function getUserSession(request) {
    const cookies = parseCookies(request);
    const data = verifyToken(cookies[USER_COOKIE_NAME]);
    if (!data || !data.id) return null;
    return data;
}

export function getAdminSession(request) {
    const cookies = parseCookies(request);
    const data = verifyToken(cookies[ADMIN_COOKIE_NAME]);
    if (!data || !data.id || data.role !== 'admin') return null;
    return data;
}
