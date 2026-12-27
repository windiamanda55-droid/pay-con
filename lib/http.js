export function jsonResponse(data, status = 200, cookies = []) {
    const headers = new Headers({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
    });

    for (const cookie of cookies) {
        if (cookie) {
            headers.append('Set-Cookie', cookie);
        }
    }

    return new Response(JSON.stringify(data), { status, headers });
}

export function getAction(request, fallback = '') {
    const url = new URL(request.url);
    return url.searchParams.get('action') ?? fallback;
}

export async function parseRequestBody(request) {
    if (request.method === 'GET' || request.method === 'HEAD') {
        return {};
    }

    const contentType = (request.headers.get('content-type') || '').toLowerCase();
    const raw = await request.text();
    if (!raw) return {};

    if (contentType.includes('application/x-www-form-urlencoded')) {
        const params = new URLSearchParams(raw);
        return Object.fromEntries(params.entries());
    }

    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

export function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
