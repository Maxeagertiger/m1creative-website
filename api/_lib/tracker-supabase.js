// Shared server-side helper for M1CREATIVE Client Progress Tracker
// Uses Node built-in fetch & crypto; never imported by front-end code.

const crypto = require('crypto');

const ADMIN_COOKIE_NAME = 'm1_admin_session';
const DEFAULT_STAGES = [
    { key: 'deposit', label: 'Deposit', status: 'todo' },
    { key: 'content', label: 'Content', status: 'todo' },
    { key: 'design', label: 'Design', status: 'todo' },
    { key: 'build', label: 'Build', status: 'todo' },
    { key: 'review', label: 'Review', status: 'todo' },
    { key: 'launch', label: 'Launch', status: 'todo' }
];

const memoryRateStore = new Map();

function getSupabaseConfig() {
    const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    return { url, serviceKey, adminEmail };
}

function setSecurityHeaders(res) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
}

function getClientIp(req) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.length > 0) {
        return xff.split(',')[0].trim();
    }
    return req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
}

function parseCookies(req) {
    const header = req.headers.cookie || '';
    const cookies = {};
    header.split(';').forEach((part) => {
        const idx = part.indexOf('=');
        if (idx === -1) return;
        const name = part.slice(0, idx).trim();
        const val = part.slice(idx + 1).trim();
        if (name) {
            try {
                cookies[name] = decodeURIComponent(val);
            } catch {
                cookies[name] = val;
            }
        }
    });
    return cookies;
}

function buildSessionCookie(req, token, maxAgeSeconds) {
    const isHttps = (req.headers['x-forwarded-proto'] || '').includes('https') || process.env.VERCEL === '1';
    const parts = [
        `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
        'Path=/',
        'HttpOnly',
        'SameSite=Strict',
        `Max-Age=${maxAgeSeconds}`
    ];
    if (isHttps) {
        parts.push('Secure');
    }
    return parts.join('; ');
}

function generateClientToken() {
    // 24 random bytes -> 32 URL-safe base64url characters (no + / =)
    return crypto.randomBytes(24).toString('base64url');
}

async function supabaseRest(path, options = {}) {
    const { url, serviceKey } = getSupabaseConfig();
    if (!url || !serviceKey) {
        throw new Error('Supabase environment variables are not configured');
    }

    const headers = {
        'apikey': serviceKey,
        'Authorization': `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        ...(options.headers || {})
    };

    const response = await fetch(`${url}/rest/v1/${path}`, {
        method: options.method || 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });

    const text = await response.text();
    let data = null;
    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            data = text;
        }
    }

    if (!response.ok) {
        const err = new Error((data && data.message) || `Supabase REST error (${response.status})`);
        err.status = response.status;
        err.details = data;
        throw err;
    }

    return data;
}

async function supabaseAuth(path, options = {}) {
    const { url, serviceKey } = getSupabaseConfig();
    if (!url || !serviceKey) {
        throw new Error('Supabase environment variables are not configured');
    }

    const headers = {
        'apikey': serviceKey,
        'Content-Type': 'application/json',
        ...(options.headers || {})
    };

    const response = await fetch(`${url}/auth/v1/${path}`, {
        method: options.method || 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });

    const text = await response.text();
    let data = null;
    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            data = text;
        }
    }

    return { ok: response.ok, status: response.status, data };
}

async function verifyAdminSession(req) {
    const cookies = parseCookies(req);
    let accessToken = cookies[ADMIN_COOKIE_NAME] || '';

    if (!accessToken && typeof req.headers.authorization === 'string') {
        const match = req.headers.authorization.match(/^Bearer\s+(.+)$/i);
        if (match) accessToken = match[1].trim();
    }

    if (!accessToken) {
        return null;
    }

    const { ok, data } = await supabaseAuth('user', {
        method: 'GET',
        headers: {
            'Authorization': `Bearer ${accessToken}`
        }
    });

    if (!ok || !data || !data.id || !data.email) {
        return null;
    }

    const { adminEmail } = getSupabaseConfig();
    if (adminEmail && data.email.toLowerCase() !== adminEmail) {
        return null;
    }

    return {
        id: data.id,
        email: data.email
    };
}

function checkMemoryRateLimit(key, limit, windowMs) {
    const now = Date.now();
    const existing = memoryRateStore.get(key);
    if (!existing || existing.resetAt <= now) {
        memoryRateStore.set(key, { count: 1, resetAt: now + windowMs });
        return { allowed: true, retryAfter: 0 };
    }
    if (existing.count >= limit) {
        return { allowed: false, retryAfter: Math.ceil((existing.resetAt - now) / 1000) };
    }
    existing.count += 1;
    return { allowed: true, retryAfter: 0 };
}

async function checkRateLimit(req, bucket, limit, windowMs) {
    const ip = getClientIp(req);
    const key = `${bucket}:${ip}`;
    const now = Date.now();

    try {
        const rows = await supabaseRest(`rate_limits?key=eq.${encodeURIComponent(key)}&select=key,count,reset_at`);
        const row = Array.isArray(rows) ? rows[0] : null;

        if (!row || new Date(row.reset_at).getTime() <= now) {
            const resetAt = new Date(now + windowMs).toISOString();
            await supabaseRest('rate_limits?on_conflict=key', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates' },
                body: { key, count: 1, reset_at: resetAt }
            });
            return { allowed: true, retryAfter: 0 };
        }

        if (row.count >= limit) {
            const retryAfter = Math.max(1, Math.ceil((new Date(row.reset_at).getTime() - now) / 1000));
            return { allowed: false, retryAfter };
        }

        await supabaseRest(`rate_limits?key=eq.${encodeURIComponent(key)}`, {
            method: 'PATCH',
            body: { count: row.count + 1 }
        });

        return { allowed: true, retryAfter: 0 };
    } catch {
        // Graceful fallback to in-memory limiter if DB rate_limits is unavailable
        return checkMemoryRateLimit(key, limit, windowMs);
    }
}

function sanitizeStages(stages) {
    if (!Array.isArray(stages) || stages.length !== 6) {
        return null;
    }
    const validStatuses = new Set(['todo', 'active', 'done']);
    const cleaned = [];
    for (let i = 0; i < DEFAULT_STAGES.length; i++) {
        const def = DEFAULT_STAGES[i];
        const incoming = stages.find((s) => s && s.key === def.key) || stages[i];
        const status = incoming && validStatuses.has(incoming.status) ? incoming.status : 'todo';
        cleaned.push({
            key: def.key,
            label: def.label,
            status
        });
    }
    return cleaned;
}

module.exports = {
    ADMIN_COOKIE_NAME,
    DEFAULT_STAGES,
    getSupabaseConfig,
    setSecurityHeaders,
    buildSessionCookie,
    generateClientToken,
    supabaseRest,
    supabaseAuth,
    verifyAdminSession,
    checkRateLimit,
    sanitizeStages
};
