// Vercel Serverless Function — Admin Client Management
// GET    /api/tracker-admin         -> List all clients (active + archived)
// POST   /api/tracker-admin         -> Create a new client
// PATCH  /api/tracker-admin         -> Update client stages, notes, needs, launch_date, archived
// DELETE /api/tracker-admin?id=...  -> Permanently delete a client

const {
    DEFAULT_STAGES,
    setSecurityHeaders,
    generateClientToken,
    supabaseRest,
    verifyAdminSession,
    sanitizeStages
} = require('./_lib/tracker-supabase');

const VALID_PACKAGES = new Set(['Bronze', 'Silver', 'Gold']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = async (req, res) => {
    setSecurityHeaders(res);

    let admin = null;
    try {
        admin = await verifyAdminSession(req);
    } catch {
        admin = null;
    }

    if (!admin) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    try {
        // GET: List all clients
        if (req.method === 'GET') {
            const clients = await supabaseRest(
                'clients?select=id,token,first_name,business_name,package,stages,current_note,needs_from_client,launch_date,archived,created_at,updated_at&order=archived.asc,updated_at.desc'
            );
            return res.status(200).json({ clients: Array.isArray(clients) ? clients : [] });
        }

        // POST: Create new client
        if (req.method === 'POST') {
            const body = req.body && typeof req.body === 'object' ? req.body : {};
            const firstName = typeof body.first_name === 'string' ? body.first_name.trim() : '';
            const businessName = typeof body.business_name === 'string' ? body.business_name.trim() : '';
            const pkg = typeof body.package === 'string' ? body.package.trim() : '';

            if (!firstName || !businessName) {
                return res.status(400).json({ error: 'First name and business name are required' });
            }
            if (!VALID_PACKAGES.has(pkg)) {
                return res.status(400).json({ error: 'Package must be Bronze, Silver, or Gold' });
            }

            const token = generateClientToken();
            const created = await supabaseRest('clients', {
                method: 'POST',
                headers: { 'Prefer': 'return=representation' },
                body: {
                    token,
                    first_name: firstName,
                    business_name: businessName,
                    package: pkg,
                    stages: DEFAULT_STAGES,
                    current_note: '',
                    needs_from_client: '',
                    archived: false
                }
            });

            const client = Array.isArray(created) ? created[0] : created;
            return res.status(201).json({ client });
        }

        // PATCH: Update existing client
        if (req.method === 'PATCH') {
            const body = req.body && typeof req.body === 'object' ? req.body : {};
            const id = typeof body.id === 'string' ? body.id.trim() : '';

            if (!UUID_RE.test(id)) {
                return res.status(400).json({ error: 'Valid client id is required' });
            }

            const existingRows = await supabaseRest(
                `clients?id=eq.${encodeURIComponent(id)}&select=id,current_note`
            );
            const existing = Array.isArray(existingRows) ? existingRows[0] : null;
            if (!existing) {
                return res.status(404).json({ error: 'Client not found' });
            }

            const patch = {};

            if (body.stages !== undefined) {
                const cleaned = sanitizeStages(body.stages);
                if (!cleaned) {
                    return res.status(400).json({ error: 'Invalid stages payload' });
                }
                patch.stages = cleaned;
            }

            let noteChanged = false;
            let newNoteValue = '';
            if (typeof body.current_note === 'string') {
                newNoteValue = body.current_note.trim();
                patch.current_note = newNoteValue;
                if (newNoteValue && newNoteValue !== (existing.current_note || '').trim()) {
                    noteChanged = true;
                }
            }

            if (typeof body.needs_from_client === 'string') {
                patch.needs_from_client = body.needs_from_client.trim();
            }

            if (body.launch_date !== undefined) {
                if (body.launch_date === null || body.launch_date === '') {
                    patch.launch_date = null;
                } else if (typeof body.launch_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.launch_date)) {
                    patch.launch_date = body.launch_date;
                } else {
                    return res.status(400).json({ error: 'Invalid launch_date format (YYYY-MM-DD)' });
                }
            }

            if (typeof body.archived === 'boolean') {
                patch.archived = body.archived;
            }

            if (typeof body.first_name === 'string' && body.first_name.trim()) {
                patch.first_name = body.first_name.trim();
            }
            if (typeof body.business_name === 'string' && body.business_name.trim()) {
                patch.business_name = body.business_name.trim();
            }
            if (typeof body.package === 'string' && VALID_PACKAGES.has(body.package.trim())) {
                patch.package = body.package.trim();
            }

            if (Object.keys(patch).length === 0) {
                return res.status(400).json({ error: 'No valid fields provided for update' });
            }

            const updatedRows = await supabaseRest(`clients?id=eq.${encodeURIComponent(id)}`, {
                method: 'PATCH',
                headers: { 'Prefer': 'return=representation' },
                body: patch
            });

            if (noteChanged) {
                await supabaseRest('updates', {
                    method: 'POST',
                    body: {
                        client_id: id,
                        message: newNoteValue
                    }
                });
            }

            const client = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
            return res.status(200).json({ client, update_logged: noteChanged });
        }

        // DELETE: Permanently delete a client
        if (req.method === 'DELETE') {
            const id = (req.query?.id || req.body?.id || '').toString().trim();
            if (!UUID_RE.test(id)) {
                return res.status(400).json({ error: 'Valid client id is required' });
            }

            await supabaseRest(`clients?id=eq.${encodeURIComponent(id)}`, {
                method: 'DELETE'
            });

            return res.status(200).json({ deleted: true });
        }

        res.setHeader('Allow', 'GET, POST, PATCH, DELETE');
        return res.status(405).json({ error: 'Method not allowed' });
    } catch (error) {
        console.error('Admin API error:', error);
        return res.status(500).json({ error: 'Server error while processing request' });
    }
};
