// Vercel Serverless Function — Public Client Progress Lookup (Token-Scoped)
// GET /api/tracker-client?token=<token>
// Returns ONLY safe display fields for a single matching client. Never lists clients or leaks IDs/emails/prices.

const {
    setSecurityHeaders,
    supabaseRest,
    checkRateLimit
} = require('./_lib/tracker-supabase');

const TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;

module.exports = async (req, res) => {
    setSecurityHeaders(res);

    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return res.status(405).json({ error: 'Method not allowed' });
    }

    // Rate limit public token lookups: 40 per minute per IP
    const rl = await checkRateLimit(req, 'track', 40, 60 * 1000);
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfter));
        return res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
    }

    const token = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
    if (!TOKEN_RE.test(token)) {
        return res.status(404).json({ error: 'Not found' });
    }

    try {
        const rows = await supabaseRest(
            `clients?token=eq.${encodeURIComponent(token)}&select=id,first_name,business_name,package,stages,current_note,needs_from_client,launch_date,updated_at&limit=1`
        );
        const client = Array.isArray(rows) ? rows[0] : null;

        if (!client) {
            return res.status(404).json({ error: 'Not found' });
        }

        const updatesRows = await supabaseRest(
            `updates?client_id=eq.${encodeURIComponent(client.id)}&select=message,created_at&order=created_at.desc&limit=5`
        );

        // Explicitly construct response with ONLY allowlisted fields (no internal id, no token, no emails, no prices)
        return res.status(200).json({
            first_name: client.first_name,
            business_name: client.business_name,
            package: client.package,
            stages: Array.isArray(client.stages) ? client.stages : [],
            current_note: client.current_note || '',
            needs_from_client: client.needs_from_client || '',
            launch_date: client.launch_date || null,
            updated_at: client.updated_at || null,
            updates: Array.isArray(updatesRows)
                ? updatesRows.map((u) => ({
                      message: u.message,
                      created_at: u.created_at
                  }))
                : []
        });
    } catch (error) {
        console.error('Client lookup error:', error);
        return res.status(500).json({ error: 'Unable to load project status right now.' });
    }
};
