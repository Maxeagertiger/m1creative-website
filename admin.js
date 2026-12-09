// M1CREATIVE Admin Dashboard for Client Progress Tracker
(function () {
    'use strict';

    // Change this constant (and rename the HTML + vercel.json rewrite) if you ever want a new admin URL
    const ADMIN_ROUTE_SUFFIX = 'm1c7x9k4';

    // ── Header scroll & mobile menu ───────────────────────────────────────
    const nav = document.getElementById('m1Nav');
    const hamburger = document.getElementById('m1Hamburger');
    const mobileMenu = document.getElementById('m1MobileMenu');

    function handleNavScroll() {
        if (!nav) return;
        nav.classList.toggle('scrolled', window.scrollY > 24);
    }
    window.addEventListener('scroll', handleNavScroll, { passive: true });
    handleNavScroll();

    if (hamburger && mobileMenu) {
        hamburger.addEventListener('click', function () {
            const isOpen = mobileMenu.classList.toggle('open');
            hamburger.classList.toggle('open', isOpen);
            hamburger.setAttribute('aria-expanded', String(isOpen));
        });
    }

    // ── State ─────────────────────────────────────────────────────────────
    let allClients = [];
    let activeFilter = 'active';
    let selectedClientId = null;
    let editingStages = [];

    // ── DOM Refs ──────────────────────────────────────────────────────────
    const adminChecking = document.getElementById('adminChecking');
    const loginView = document.getElementById('loginView');
    const dashboardView = document.getElementById('dashboardView');

    const loginForm = document.getElementById('loginForm');
    const loginEmail = document.getElementById('loginEmail');
    const loginPassword = document.getElementById('loginPassword');
    const loginError = document.getElementById('loginError');
    const loginSubmitBtn = document.getElementById('loginSubmitBtn');

    const dashBanner = document.getElementById('dashBanner');
    const logoutBtn = document.getElementById('logoutBtn');
    const refreshClientsBtn = document.getElementById('refreshClientsBtn');

    const openNewClientBtn = document.getElementById('openNewClientBtn');
    const closeNewClientBtn = document.getElementById('closeNewClientBtn');
    const newClientCard = document.getElementById('newClientCard');
    const newClientForm = document.getElementById('newClientForm');
    const createClientBtn = document.getElementById('createClientBtn');
    const createdLinkPanel = document.getElementById('createdLinkPanel');
    const createdLinkText = document.getElementById('createdLinkText');
    const copyCreatedLinkBtn = document.getElementById('copyCreatedLinkBtn');
    const waCreatedLinkBtn = document.getElementById('waCreatedLinkBtn');

    const editClientCard = document.getElementById('editClientCard');
    const closeEditBtn = document.getElementById('closeEditBtn');
    const editClientPkg = document.getElementById('editClientPkg');
    const editClientTitle = document.getElementById('editClientTitle');
    const editClientSub = document.getElementById('editClientSub');
    const editClientLink = document.getElementById('editClientLink');
    const copyEditLinkBtn = document.getElementById('copyEditLinkBtn');
    const waEditLinkBtn = document.getElementById('waEditLinkBtn');
    const openClientPageBtn = document.getElementById('openClientPageBtn');
    const stageTapGrid = document.getElementById('stageTapGrid');
    const editCurrentNote = document.getElementById('editCurrentNote');
    const editNeeds = document.getElementById('editNeeds');
    const editLaunchDate = document.getElementById('editLaunchDate');
    const clearLaunchDateBtn = document.getElementById('clearLaunchDateBtn');
    const saveClientBtn = document.getElementById('saveClientBtn');
    const archiveClientBtn = document.getElementById('archiveClientBtn');
    const deleteClientBtn = document.getElementById('deleteClientBtn');

    const clientGrid = document.getElementById('clientGrid');
    const emptyClientsState = document.getElementById('emptyClientsState');
    const countActive = document.getElementById('countActive');
    const countArchived = document.getElementById('countArchived');

    // ── Helpers ───────────────────────────────────────────────────────────
    function showView(view) {
        adminChecking.classList.toggle('hidden', view !== 'checking');
        loginView.classList.toggle('hidden', view !== 'login');
        dashboardView.classList.toggle('hidden', view !== 'dashboard');
    }

    function showBanner(el, message, type) {
        el.textContent = message;
        el.className = 'msg-banner show ' + (type || 'success');
    }

    function hideBanner(el) {
        el.className = 'msg-banner';
        el.textContent = '';
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function buildClientUrl(token) {
        return window.location.origin + '/track/' + encodeURIComponent(token);
    }

    function buildWhatsAppHref(client) {
        const url = buildClientUrl(client.token);
        const msg =
            'Hi ' + client.first_name + ', here is your private live progress tracker for ' +
            client.business_name + ' with M1CREATIVE: ' + url;
        return 'https://wa.me/?text=' + encodeURIComponent(msg);
    }

    async function copyToClipboard(text, btn) {
        try {
            await navigator.clipboard.writeText(text);
            const orig = btn.textContent;
            btn.textContent = 'Copied!';
            setTimeout(function () {
                btn.textContent = orig;
            }, 1800);
        } catch {
            window.prompt('Copy this link:', text);
        }
    }

    function computeProgress(stages) {
        if (!Array.isArray(stages) || stages.length === 0) return 0;
        let score = 0;
        stages.forEach(function (s) {
            if (s.status === 'done') score += 1;
            else if (s.status === 'active') score += 0.5;
        });
        return Math.round((score / stages.length) * 100);
    }

    function getCurrentStageLabel(stages) {
        if (!Array.isArray(stages) || stages.length === 0) return 'Not started';
        const active = stages.find(function (s) { return s.status === 'active'; });
        if (active) return 'Active: ' + active.label;
        const nextTodo = stages.find(function (s) { return s.status === 'todo'; });
        if (nextTodo) return 'Next: ' + nextTodo.label;
        return 'All stages complete';
    }

    // ── Auth ──────────────────────────────────────────────────────────────
    async function checkSession() {
        showView('checking');
        try {
            const res = await fetch('/api/tracker-auth', { method: 'GET', cache: 'no-store' });
            if (res.ok) {
                await loadClients();
                showView('dashboard');
            } else {
                showView('login');
            }
        } catch {
            showView('login');
        }
    }

    loginForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        hideBanner(loginError);
        loginSubmitBtn.disabled = true;
        loginSubmitBtn.textContent = 'Signing in...';

        try {
            const res = await fetch('/api/tracker-auth', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'login',
                    email: loginEmail.value.trim(),
                    password: loginPassword.value
                })
            });

            const data = await res.json().catch(function () { return {}; });
            if (!res.ok) {
                showBanner(loginError, data.error || 'Invalid email or password', 'error');
                return;
            }

            loginPassword.value = '';
            await loadClients();
            showView('dashboard');
        } catch {
            showBanner(loginError, 'Network error. Please try again.', 'error');
        } finally {
            loginSubmitBtn.disabled = false;
            loginSubmitBtn.textContent = 'Sign in';
        }
    });

    logoutBtn.addEventListener('click', async function () {
        await fetch('/api/tracker-auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'logout' })
        }).catch(function () {});
        allClients = [];
        selectedClientId = null;
        editClientCard.classList.add('hidden');
        newClientCard.classList.add('hidden');
        showView('login');
    });

    // ── Load & Render Clients ─────────────────────────────────────────────
    async function loadClients() {
        hideBanner(dashBanner);
        const res = await fetch('/api/tracker-admin', { method: 'GET', cache: 'no-store' });
        if (res.status === 401) {
            showView('login');
            return;
        }
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
            showBanner(dashBanner, data.error || 'Failed to load clients', 'error');
            return;
        }
        allClients = Array.isArray(data.clients) ? data.clients : [];
        renderClientList();
    }

    function renderClientList() {
        const activeList = allClients.filter(function (c) { return !c.archived; });
        const archivedList = allClients.filter(function (c) { return !!c.archived; });

        countActive.textContent = String(activeList.length);
        countArchived.textContent = String(archivedList.length);

        const list = activeFilter === 'archived' ? archivedList : activeList;
        clientGrid.innerHTML = '';

        if (list.length === 0) {
            emptyClientsState.classList.remove('hidden');
            return;
        }
        emptyClientsState.classList.add('hidden');

        list.forEach(function (client) {
            const pct = computeProgress(client.stages);
            const stageLabel = getCurrentStageLabel(client.stages);

            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'client-card';
            card.innerHTML =
                '<div class="client-card-top">' +
                    '<div>' +
                        '<div class="client-card-biz">' + escapeHtml(client.business_name) + '</div>' +
                        '<div class="client-card-name">' + escapeHtml(client.first_name) + '</div>' +
                    '</div>' +
                    '<span class="pkg-badge">' + escapeHtml(client.package) + '</span>' +
                '</div>' +
                '<div class="client-card-stage">' +
                    '<span class="muted">' + escapeHtml(stageLabel) + '</span>' +
                    '<strong style="color:var(--lime);">' + pct + '%</strong>' +
                '</div>' +
                '<div class="progress-track" style="height:8px;">' +
                    '<div class="progress-fill" style="width:' + pct + '%;"></div>' +
                '</div>';

            card.addEventListener('click', function () {
                openEditor(client.id);
            });
            clientGrid.appendChild(card);
        });
    }

    document.querySelectorAll('.admin-tab').forEach(function (tab) {
        tab.addEventListener('click', function () {
            document.querySelectorAll('.admin-tab').forEach(function (t) { t.classList.remove('active'); });
            tab.classList.add('active');
            activeFilter = tab.dataset.filter || 'active';
            renderClientList();
        });
    });

    refreshClientsBtn.addEventListener('click', loadClients);

    // ── Add Client ────────────────────────────────────────────────────────
    openNewClientBtn.addEventListener('click', function () {
        newClientCard.classList.remove('hidden');
        editClientCard.classList.add('hidden');
        createdLinkPanel.classList.add('hidden');
        newClientForm.reset();
        document.getElementById('newPackage').value = 'Silver';
        document.getElementById('newFirstName').focus();
    });

    closeNewClientBtn.addEventListener('click', function () {
        newClientCard.classList.add('hidden');
    });

    newClientForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        hideBanner(dashBanner);
        createClientBtn.disabled = true;
        createClientBtn.textContent = 'Creating...';

        try {
            const res = await fetch('/api/tracker-admin', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    first_name: document.getElementById('newFirstName').value.trim(),
                    business_name: document.getElementById('newBusinessName').value.trim(),
                    package: document.getElementById('newPackage').value
                })
            });

            if (res.status === 401) {
                showView('login');
                return;
            }

            const data = await res.json().catch(function () { return {}; });
            if (!res.ok || !data.client) {
                showBanner(dashBanner, data.error || 'Could not create client', 'error');
                return;
            }

            const client = data.client;
            const url = buildClientUrl(client.token);
            createdLinkText.textContent = url;
            waCreatedLinkBtn.href = buildWhatsAppHref(client);
            copyCreatedLinkBtn.onclick = function () { copyToClipboard(url, copyCreatedLinkBtn); };
            createdLinkPanel.classList.remove('hidden');

            await loadClients();
            showBanner(dashBanner, 'Client created! Share their private link below.', 'success');
        } catch {
            showBanner(dashBanner, 'Network error while creating client.', 'error');
        } finally {
            createClientBtn.disabled = false;
            createClientBtn.textContent = 'Create client & generate link';
        }
    });

    // ── Edit Client ───────────────────────────────────────────────────────
    function renderStageTapGrid() {
        stageTapGrid.innerHTML = '';
        editingStages.forEach(function (stage, idx) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'stage-tap-btn';
            btn.dataset.status = stage.status;

            const stateText = stage.status === 'done' ? 'Done ✓' : stage.status === 'active' ? 'Active ●' : 'To do';
            btn.innerHTML =
                '<span class="stage-tap-label">' + escapeHtml(stage.label) + '</span>' +
                '<span class="stage-tap-state">' + stateText + '</span>';

            btn.addEventListener('click', function () {
                const order = ['todo', 'active', 'done'];
                const nextStatus = order[(order.indexOf(stage.status) + 1) % order.length];
                editingStages[idx] = { key: stage.key, label: stage.label, status: nextStatus };
                renderStageTapGrid();
            });

            stageTapGrid.appendChild(btn);
        });
    }

    function openEditor(clientId) {
        const client = allClients.find(function (c) { return c.id === clientId; });
        if (!client) return;

        selectedClientId = client.id;
        editingStages = (client.stages || []).map(function (s) {
            return { key: s.key, label: s.label, status: s.status || 'todo' };
        });

        const url = buildClientUrl(client.token);
        editClientPkg.textContent = client.package + ' Package';
        editClientTitle.textContent = client.business_name;
        editClientSub.textContent = 'Client: ' + client.first_name;
        editClientLink.textContent = url;
        openClientPageBtn.href = url;
        waEditLinkBtn.href = buildWhatsAppHref(client);
        copyEditLinkBtn.onclick = function () { copyToClipboard(url, copyEditLinkBtn); };

        editCurrentNote.value = client.current_note || '';
        editNeeds.value = client.needs_from_client || '';
        editLaunchDate.value = client.launch_date || '';
        archiveClientBtn.textContent = client.archived ? 'Unarchive client' : 'Archive client';

        renderStageTapGrid();
        newClientCard.classList.add('hidden');
        editClientCard.classList.remove('hidden');
        editClientCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    closeEditBtn.addEventListener('click', function () {
        selectedClientId = null;
        editClientCard.classList.add('hidden');
    });

    clearLaunchDateBtn.addEventListener('click', function () {
        editLaunchDate.value = '';
    });

    saveClientBtn.addEventListener('click', async function () {
        if (!selectedClientId) return;
        hideBanner(dashBanner);
        saveClientBtn.disabled = true;
        saveClientBtn.textContent = 'Saving...';

        try {
            const res = await fetch('/api/tracker-admin', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: selectedClientId,
                    stages: editingStages,
                    current_note: editCurrentNote.value.trim(),
                    needs_from_client: editNeeds.value.trim(),
                    launch_date: editLaunchDate.value ? editLaunchDate.value : null
                })
            });

            if (res.status === 401) {
                showView('login');
                return;
            }

            const data = await res.json().catch(function () { return {}; });
            if (!res.ok) {
                showBanner(dashBanner, data.error || 'Failed to save changes', 'error');
                return;
            }

            await loadClients();
            showBanner(
                dashBanner,
                data.update_logged ? 'Saved! Update added to client timeline.' : 'Saved!',
                'success'
            );
        } catch {
            showBanner(dashBanner, 'Network error while saving.', 'error');
        } finally {
            saveClientBtn.disabled = false;
            saveClientBtn.textContent = 'Save changes';
        }
    });

    archiveClientBtn.addEventListener('click', async function () {
        const client = allClients.find(function (c) { return c.id === selectedClientId; });
        if (!client) return;

        const nextArchived = !client.archived;
        const promptMsg = nextArchived
            ? 'Archive ' + client.business_name + '? It will move to the Archived tab (their link still works).'
            : 'Restore ' + client.business_name + ' back to Active?';
        if (!window.confirm(promptMsg)) return;

        const res = await fetch('/api/tracker-admin', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: client.id, archived: nextArchived })
        });

        if (res.ok) {
            editClientCard.classList.add('hidden');
            selectedClientId = null;
            await loadClients();
            showBanner(dashBanner, nextArchived ? 'Client archived.' : 'Client restored to Active.', 'success');
        }
    });

    deleteClientBtn.addEventListener('click', async function () {
        const client = allClients.find(function (c) { return c.id === selectedClientId; });
        if (!client) return;

        if (!window.confirm('Permanently delete ' + client.business_name + '? This cannot be undone.')) {
            return;
        }

        const res = await fetch('/api/tracker-admin?id=' + encodeURIComponent(client.id), {
            method: 'DELETE'
        });

        if (res.ok) {
            editClientCard.classList.add('hidden');
            selectedClientId = null;
            await loadClients();
            showBanner(dashBanner, 'Client permanently deleted.', 'success');
        } else {
            showBanner(dashBanner, 'Could not delete client.', 'error');
        }
    });

    // Expose suffix constant on window for debugging if needed
    window.__M1_ADMIN_SUFFIX = ADMIN_ROUTE_SUFFIX;

    checkSession();
})();
