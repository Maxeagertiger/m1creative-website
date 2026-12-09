// Vercel Serverless Function — Admin Authentication
// GET  /api/tracker-auth  -> Check current admin session
// POST /api/tracker-auth  -> { action: 'login' | 'logout', email, password }

const {
    getSupabaseConfig,
    setSecurityHeaders,
    buildSessionCookie,
    supabaseAuth,
    verifyAdminSession,
    checkRateLimit
} = require('./_lib/tracker-supabase');

module.exports = async (req, res) => {
    setSecurityHeaders(res);

    const { url, serviceKey, adminEmail } = getSupabaseConfig();
    if (!url || !serviceKey) {
        return res.status(500).json({ error: 'Tracker service is not configured' });
    }

    if (req.method === 'GET') {
        try {
            const admin = await verifyAdminSession(req);
            if (!admin) {
                return res.status(401).json({ authenticated: false });
            }
            return res.status(200).json({ authenticated: true, email: admin.email });
        } catch {
            return res.status(401).json({ authenticated: false });
        }
    }

    if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const action = body.action || 'login';

    if (action === 'logout') {
        res.setHeader('Set-Cookie', buildSessionCookie(req, '', 0));
        return res.status(200).json({ authenticated: false });
    }

    if (action !== 'login') {
        return res.status(400).json({ error: 'Invalid action' });
    }

    // Rate limit login attempts: 8 per 15 minutes per IP
    const rl = await checkRateLimit(req, 'login', 8, 15 * 60 * 1000);
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfter));
        return res.status(429).json({
            error: `Too many login attempts. Please wait ${rl.retryAfter} seconds and try again.`
        });
    }

    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }

    if (adminEmail && email.toLowerCase() !== adminEmail) {
        return res.status(401).json({ error: 'Invalid email or password' });
    }

    try {
        const authRes = await supabaseAuth('token?grant_type=password', {
            method: 'POST',
            body: { email, password }
        });

        if (!authRes.ok || !authRes.data || !authRes.data.access_token) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        const maxAge = Number(authRes.data.expires_in) || 3600;
        res.setHeader('Set-Cookie', buildSessionCookie(req, authRes.data.access_token, maxAge));

        return res.status(200).json({
            authenticated: true,
            email: authRes.data.user?.email || email
        });
    } catch (error) {
        console.error('Admin login error:', error);
        return res.status(500).json({ error: 'Authentication service unavailable' });
    }
};
