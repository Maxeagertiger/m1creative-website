// M1CREATIVE Client Progress Tracking Page
(function () {
    'use strict';

    const REFRESH_INTERVAL_MS = 60000;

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

    // ── Token Extraction (/track/<token> OR /track.html?id=<token>) ───────
    function getTokenFromUrl() {
        const params = new URLSearchParams(window.location.search);
        const queryToken = params.get('id') || params.get('token');
        if (queryToken && queryToken.trim()) {
            return queryToken.trim();
        }
        const match = window.location.pathname.match(/\/track\/([A-Za-z0-9_-]+)/);
        return match ? match[1] : '';
    }

    // ── DOM Refs ──────────────────────────────────────────────────────────
    const stateLoading = document.getElementById('stateLoading');
    const stateNotFound = document.getElementById('stateNotFound');
    const stateError = document.getElementById('stateError');
    const trackerContent = document.getElementById('trackerContent');
    const errorMessage = document.getElementById('errorMessage');
    const retryBtn = document.getElementById('retryBtn');

    function showState(which) {
        stateLoading.classList.toggle('hidden', which !== 'loading');
        stateNotFound.classList.toggle('hidden', which !== 'notfound');
        stateError.classList.toggle('hidden', which !== 'error');
        trackerContent.classList.toggle('hidden', which !== 'content');
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatDate(iso, includeTime) {
        if (!iso) return '';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '';
        const opts = includeTime
            ? { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
            : { day: 'numeric', month: 'long', year: 'numeric' };
        return d.toLocaleDateString('en-ZA', opts);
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

    function renderClient(data) {
        document.title = data.business_name + ' — Project Progress | M1CREATIVE.';

        document.getElementById('pkgBadge').textContent = data.package + ' Package';
        document.getElementById('businessHeadline').innerHTML =
            escapeHtml(data.business_name) + ' <em class="accent-serif">Build</em>';
        document.getElementById('greetingText').textContent =
            'Hi ' + data.first_name + ', here is the live progress on your website.';

        const pct = computeProgress(data.stages);
        document.getElementById('progressPct').textContent = pct + '%';
        document.getElementById('progressFill').style.width = pct + '%';
        document.getElementById('progressBar').setAttribute('aria-valuenow', String(pct));

        const launchPill = document.getElementById('launchPill');
        if (data.launch_date) {
            document.getElementById('launchDateText').textContent = formatDate(data.launch_date + 'T00:00:00', false);
            launchPill.classList.remove('hidden');
        } else {
            launchPill.classList.add('hidden');
        }

        // Needs from client
        const needsCard = document.getElementById('needsCard');
        if (data.needs_from_client && data.needs_from_client.trim()) {
            document.getElementById('needsText').textContent = data.needs_from_client.trim();
            needsCard.classList.remove('hidden');
        } else {
            needsCard.classList.add('hidden');
        }

        // Latest update
        const noteText = (data.current_note || '').trim();
        document.getElementById('latestNoteText').textContent =
            noteText || 'Your project is queued and we will post your first milestone update here shortly.';
        document.getElementById('latestNoteDate').textContent =
            data.updated_at ? 'Updated ' + formatDate(data.updated_at, true) : '';

        // Stages
        const stagesList = document.getElementById('stagesList');
        stagesList.innerHTML = '';
        (data.stages || []).forEach(function (stage, index) {
            const status = stage.status === 'done' || stage.status === 'active' ? stage.status : 'todo';
            const li = document.createElement('li');
            li.className = 'stage-item ' + status;

            const dotContent = status === 'done' ? '&#10003;' : String(index + 1);
            const tagLabel = status === 'done' ? 'Done' : status === 'active' ? 'In Progress' : 'Upcoming';

            li.innerHTML =
                '<div class="stage-dot">' + dotContent + '</div>' +
                '<div class="stage-body">' +
                '<span class="stage-name">' + escapeHtml(stage.label) + '</span>' +
                '<span class="stage-status-tag">' + tagLabel + '</span>' +
                '</div>';
            stagesList.appendChild(li);
        });

        // Recent updates timeline (last 5)
        const timelineCard = document.getElementById('timelineCard');
        const timelineList = document.getElementById('timelineList');
        const updates = Array.isArray(data.updates) ? data.updates.slice(0, 5) : [];
        if (updates.length > 0) {
            timelineList.innerHTML = '';
            updates.forEach(function (u) {
                const li = document.createElement('li');
                li.className = 'timeline-item';
                li.innerHTML =
                    '<div class="timeline-item-msg">' + escapeHtml(u.message) + '</div>' +
                    '<div class="timeline-item-date">' + escapeHtml(formatDate(u.created_at, true)) + '</div>';
                timelineList.appendChild(li);
            });
            timelineCard.classList.remove('hidden');
        } else {
            timelineCard.classList.add('hidden');
        }

        showState('content');
    }

    let isFetching = false;
    async function loadProgress(isBackgroundRefresh) {
        if (isFetching) return;
        const token = getTokenFromUrl();
        if (!token) {
            showState('notfound');
            return;
        }

        isFetching = true;
        if (!isBackgroundRefresh && trackerContent.classList.contains('hidden')) {
            showState('loading');
        }

        try {
            const res = await fetch('/api/tracker-client?token=' + encodeURIComponent(token), {
                method: 'GET',
                cache: 'no-store'
            });

            if (res.status === 404) {
                showState('notfound');
                return;
            }

            if (!res.ok) {
                const errData = await res.json().catch(function () { return {}; });
                if (!isBackgroundRefresh) {
                    errorMessage.textContent = errData.error || 'Unable to load project status right now.';
                    showState('error');
                }
                return;
            }

            const data = await res.json();
            renderClient(data);
        } catch {
            if (!isBackgroundRefresh) {
                errorMessage.textContent = 'Network error. Please check your connection and try again.';
                showState('error');
            }
        } finally {
            isFetching = false;
        }
    }

    if (retryBtn) {
        retryBtn.addEventListener('click', function () {
            loadProgress(false);
        });
    }

    // Initial load
    loadProgress(false);

    // Auto-refresh every 60s and when tab becomes visible
    setInterval(function () {
        if (document.visibilityState === 'visible') {
            loadProgress(true);
        }
    }, REFRESH_INTERVAL_MS);

    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') {
            loadProgress(true);
        }
    });
})();
