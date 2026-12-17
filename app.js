(function () {
    'use strict';

    const SCHEDULE_API = 'https://flyembed-panel.pages.dev/flyembed/matches';
    const CACHE_KEY = 'se_flyembed_cache_v1';
    const WATCH_BASE_URL = 'https://fmsports.universaltokenforall.st/watch/watch.html';

    const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const LEAGUE_TAGS = {
        'nfl': ['NFL', '#ef4444'], 'ncaaf': ['NCAAF', '#14b8a6'], 'college football': ['NCAAF', '#14b8a6'],
        'cfb': ['CFB', '#14b8a6'], 'nba': ['NBA', '#3b82f6'], 'wnba': ['WNBA', '#f97316'],
        'ncaab': ['NCAAB', '#8b5cf6'], 'nhl': ['NHL', '#64748b'], 'mlb': ['MLB', '#2563eb'],
        'ufc': ['UFC', '#ef4444'], 'mma': ['MMA', '#ef4444'], 'boxing': ['BOX', '#dc2626'],
        'formula 1': ['F1', '#ef4444'], 'f1': ['F1', '#ef4444'], 'motorsports': ['RACE', '#ef4444'],
        'english premier league': ['EPL', '#a855f7'], 'premier league': ['EPL', '#a855f7'],
        'english fa cup': ['FAC', '#e11d48'], 'fa cup': ['FAC', '#e11d48'],
        'champions league': ['UCL', '#3b82f6'], 'europa league': ['UEL', '#f59e0b'],
        'laliga': ['LIGA', '#f59e0b'], 'la liga': ['LIGA', '#f59e0b'],
        'serie a': ['SA', '#0ea5e9'], 'bundesliga': ['BUN', '#ef4444'],
        '2. bundesliga': ['BUN2', '#dc2626'], 'championship': ['EFL', '#0284c7'],
        'ligue 1': ['L1', '#38bdf8'], 'eredivisie': ['ERE', '#f97316'],
        'mls': ['MLS', '#3b82f6'], 'saudi pro league': ['SPL', '#10b981']
    };

    function resolveTag(m) {
        const low = (m.league || '').toLowerCase();
        if (LEAGUE_TAGS[low]) return LEAGUE_TAGS[low];
        for (const [k, v] of Object.entries(LEAGUE_TAGS)) {
            if (low.includes(k)) return v;
        }
        const initials = (m.league || 'LIVE').split(/\s+/).filter(w => /^[A-Za-z0-9]/.test(w))
            .map(w => w[0]).join('').toUpperCase().slice(0, 4);
        return [initials || 'LIVE', '#10b981'];
    }

    function classifyBucket(m) {
        const league = (m.league || '').toLowerCase();
        const title = `${m.teamOne || ''} ${m.teamTwo || ''}`.toLowerCase();
        if (league.includes('nfl')) return { group: 'us', bucket: 'nfl' };
        if (league.includes('ncaaf') || league.includes('cfb') || league.includes('college football')) return { group: 'us', bucket: 'cfb' };
        if (league.includes('nba') || league.includes('ncaab')) return { group: 'us', bucket: 'nba' };
        if (league.includes('nhl')) return { group: 'us', bucket: 'nhl' };
        if (league.includes('mlb')) return { group: 'us', bucket: 'mlb' };
        if (/\b(ufc|mma|boxing)\b/i.test(league) || /\b(ufc|mma|boxing)\b/i.test(title)) return { group: 'us', bucket: 'ufc' };
        if (league.includes('formula 1') || league === 'f1' || league.includes('motor') || /\b(f1|formula 1|grand prix|motogp|nascar)\b/i.test(title)) return { group: 'motor', bucket: 'motor' };
        return { group: 'soc', bucket: 'soccer' };
    }

    function getChannelId(url) {
        if (!url) return '';
        const m = String(url).match(/\/(\d+)\.php/);
        if (m && m[1]) return m[1];
        const nums = String(url).match(/\d+/g);
        return nums ? nums[nums.length - 1] : '';
    }

    function parseStartDate(m) {
        if (!m.date || !m.time) return null;
        const d = new Date(`${m.date}T${m.time}:00+05:00`);
        if (!Number.isNaN(d.getTime())) return d;
        const fallback = new Date(`${m.date}T${m.time}:00`);
        return Number.isNaN(fallback.getTime()) ? null : fallback;
    }

    function fmtCountdown(startDate) {
        if (!startDate) return 'Soon';
        const diff = startDate.getTime() - Date.now();
        if (diff <= 0) return 'Live';
        const mins = Math.round(diff / 60000);
        if (mins < 60) return `In ${Math.max(1, mins)}m`;
        const hrs = Math.round(diff / 3600000);
        if (hrs < 24) return startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        return startDate.toLocaleDateString([], { weekday: 'short' }) + ' ' +
               startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    function getStatusInfo(m) {
        const startDate = parseStartDate(m);
        if (!startDate) return { cls: '', text: m.time || 'Scheduled', isLive: false, startMs: 0 };
        const nowMs = Date.now(), startMs = startDate.getTime();
        const liveStartMs = startMs - 5 * 60 * 1000;
        const endMs = startMs + 2 * 60 * 60 * 1000;
        if (nowMs >= liveStartMs && nowMs <= endMs) return { cls: 'live', text: 'Live', isLive: true, startMs };
        if (nowMs > endMs) return { cls: 'finished', text: 'Ended', isLive: false, startMs };
        const diff = startMs - nowMs;
        return { cls: diff < 3600000 ? 'soon' : '', text: fmtCountdown(startDate), isLive: false, startMs };
    }

    function formatMatchName(m) {
        const t1 = m.teamOne || '', t2 = m.teamTwo || '';
        if (t1 && t2) return `${t1} vs ${t2}`;
        return t1 || t2 || m.league || 'Live Event';
    }

    function getWatchHref(m) {
        if (m.id) return `${WATCH_BASE_URL}?id=${encodeURIComponent(m.id)}`;
        return m.iframeUrl || '#';
    }

    function buildRow(m, statusInfo) {
        const [tag, color] = resolveTag(m);
        const name = formatMatchName(m);
        const href = getWatchHref(m);
        const chId = getChannelId(m.iframeUrl);
        const subParts = [m.league || ''];
        if (m.date && m.time) {
            const startDate = parseStartDate(m);
            const localStr = startDate ? startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : m.time;
            subParts.push(`${m.date} · ${localStr}`);
        }
        if (chId) subParts.push(`ch-${chId}`);
        const subText = subParts.filter(Boolean).join(' · ');

        const linkHtml = href !== '#' ? `<a class="us-row-link" href="${esc(href)}" aria-label="Watch ${esc(name)}"></a>` : '';
        const statusHtml = `<span class="us-status${statusInfo.cls ? ' ' + statusInfo.cls : ''}">${esc(statusInfo.text)}</span>`;

        return `<div class="us-row${statusInfo.isLive ? ' is-live' : ''}">
            ${linkHtml}
            <span class="us-bar" style="background:${esc(color)}"></span>
            <span class="us-tag">${esc(tag)}</span>
            <span class="us-name-wrap">
                <span class="us-name">${esc(name)}</span>
                ${subText ? `<span class="us-sub">${esc(subText)}</span>` : ''}
            </span>
            ${statusHtml}
        </div>`;
    }

    function readCache() {
        try {
            const raw = localStorage.getItem(CACHE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed?.matches) ? parsed : null;
        } catch (_) { return null; }
    }

    function writeCache(data) {
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (_) {}
    }

    async function fetchScheduleData() {
        let data;
        try {
            const res = await fetch(`${SCHEDULE_API}?t=${Date.now()}`, { cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            data = await res.json();
            if (data && Array.isArray(data.matches)) writeCache(data);
        } catch (err) {
            const cached = readCache();
            if (!cached) throw err;
            data = cached;
        }

        const rawMatches = Array.isArray(data) ? data : (data?.matches || []);
        const normalized = rawMatches.map(m => {
            const { group, bucket } = classifyBucket(m);
            const statusInfo = getStatusInfo(m);
            return {
                raw: m, group, bucket, isLive: statusInfo.isLive, statusInfo,
                searchText: `${m.teamOne || ''} ${m.teamTwo || ''} ${m.league || ''} ${m.date || ''}`.toLowerCase(),
                _row: buildRow(m, statusInfo)
            };
        }).sort((a, b) => {
            if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
            const aEnded = a.statusInfo.cls === 'finished', bEnded = b.statusInfo.cls === 'finished';
            if (aEnded !== bEnded) return aEnded ? 1 : -1;
            return (a.statusInfo.startMs || 0) - (b.statusInfo.startMs || 0);
        });

        const badge = document.getElementById('topbarLiveBadge');
        if (badge) {
            const liveCount = normalized.filter(e => e.isLive).length;
            badge.textContent = liveCount > 0 ? `${liveCount} Live` : `${normalized.length} Matches`;
        }
        return { data, events: normalized };
    }

    /* ═══ Home Page Controller ═══ */
    function initHomePage() {
        const matchesBox = document.getElementById('all-matches-box');
        const chipsBox = document.getElementById('allChips');
        if (!matchesBox || !chipsBox) return;

        const searchInput = document.getElementById('matchSearch');
        const FILTERS = [
            { key: '', label: 'All', test: () => true },
            { key: 'live', label: 'Live', test: m => m.isLive },
            { key: 'soccer', label: 'Soccer', test: m => m.bucket === 'soccer' },
            { key: 'nfl', label: 'NFL', test: m => m.bucket === 'nfl' },
            { key: 'cfb', label: 'NCAAF', test: m => m.bucket === 'cfb' },
            { key: 'nba', label: 'NBA', test: m => m.bucket === 'nba' },
            { key: 'nhl', label: 'NHL', test: m => m.bucket === 'nhl' },
            { key: 'mlb', label: 'MLB', test: m => m.bucket === 'mlb' },
            { key: 'ufc', label: 'MMA/UFC', test: m => m.bucket === 'ufc' },
            { key: 'motor', label: 'F1 & Racing', test: m => m.bucket === 'motor' }
        ];

        const urlParams = new URLSearchParams(window.location.search);
        let activeFilter = urlParams.get('filter') || '';
        let searchQuery = '', allEvents = [];

        function syncTopNav() {
            document.querySelectorAll('[data-nav-filter]').forEach(link => {
                link.classList.toggle('is-active', link.dataset.navFilter === activeFilter);
            });
        }

        function renderChips() {
            const visible = FILTERS.filter(f => !f.key || f.key === 'live' || f.key === activeFilter || allEvents.some(f.test));
            chipsBox.innerHTML = visible.map(f => {
                const count = allEvents.filter(f.test).length;
                return `<button type="button" class="us-chip${f.key === activeFilter ? ' is-active' : ''}" data-all-filter="${esc(f.key)}">${esc(f.label)} (${count})</button>`;
            }).join('');
        }

        function renderAll() {
            syncTopNav(); renderChips();
            const currentFilter = FILTERS.find(f => f.key === activeFilter) || FILTERS[0];
            const q = searchQuery.trim().toLowerCase();
            const list = allEvents.filter(m => currentFilter.test(m) && (!q || m.searchText.includes(q)));
            if (!list.length) {
                matchesBox.innerHTML = '<div class="us-empty"><b>No matches found</b>Try clearing the search or picking another sport.</div>';
                return;
            }
            if (!activeFilter && !q) {
                const liveList = list.filter(m => m.isLive);
                const usList = list.filter(m => !m.isLive && m.group === 'us');
                const socList = list.filter(m => !m.isLive && m.group === 'soc');
                const motorList = list.filter(m => !m.isLive && m.group === 'motor');
                let html = '';
                if (liveList.length) html += `<div class="us-list-head">Live Now <span class="us-lh-count">${liveList.length}</span></div>` + liveList.map(m => m._row).join('');
                if (usList.length) html += `<div class="us-list-head">US Sports <span class="us-lh-count">${usList.length}</span></div>` + usList.map(m => m._row).join('');
                if (socList.length) html += `<div class="us-list-head">Soccer <span class="us-lh-count">${socList.length}</span></div>` + socList.map(m => m._row).join('');
                if (motorList.length) html += `<div class="us-list-head">Motorsports <span class="us-lh-count">${motorList.length}</span></div>` + motorList.map(m => m._row).join('');
                matchesBox.innerHTML = html;
            } else {
                matchesBox.innerHTML = list.map(m => m._row).join('');
            }
        }

        async function refreshHome() {
            try {
                const { events } = await fetchScheduleData();
                allEvents = events; renderAll();
            } catch (err) {
                console.error('FlyEmbed API error:', err);
                if (!allEvents.length) {
                    matchesBox.innerHTML = '<div class="us-empty"><b>Could not load live schedule</b>Unable to reach the FlyEmbed API right now. Please refresh shortly.</div>';
                }
            }
        }

        document.addEventListener('click', e => {
            const chip = e.target.closest('[data-all-filter]');
            if (chip) { activeFilter = chip.dataset.allFilter; renderAll(); return; }
            const nav = e.target.closest('[data-nav-filter]');
            if (nav) { e.preventDefault(); activeFilter = nav.dataset.navFilter; renderAll(); }
        });

        if (searchInput) searchInput.addEventListener('input', e => { searchQuery = e.target.value || ''; renderAll(); });
        refreshHome();
        setInterval(refreshHome, 60000);
    }

    /* ═══ Watch Page Controller + Dynamic Article ═══ */
    function initWatchPage() {
        const playerBox = document.getElementById('watch-player-box');
        if (!playerBox) return;

        const leagueIconEl = document.getElementById('watchLeagueIcon');
        const leagueNameEl = document.getElementById('watchLeagueName');
        const titleEl = document.getElementById('watchTitle');
        const teamsEl = document.getElementById('watchTeams');
        const statusBadgeEl = document.getElementById('watchStatusBadge');
        const sourcesEl = document.getElementById('watchSources');
        const reloadBtn = document.getElementById('watchReloadBtn');
        const externalBtn = document.getElementById('watchExternalBtn');
        const frameEl = document.getElementById('watchFrame');
        const placeholderEl = document.getElementById('watchPlaceholder');
        const relatedBox = document.getElementById('watch-related-box');
        const articleBox = document.getElementById('watchDynamicArticle');

        const params = new URLSearchParams(window.location.search);
        const requestedId = params.get('id') || '';
        let currentSourceUrl = '';

        function selectSource(url) {
            currentSourceUrl = url;
            if (url) {
                placeholderEl.hidden = true;
                frameEl.src = url;
                externalBtn.href = url;
                externalBtn.style.display = 'inline-flex';
            } else {
                frameEl.src = 'about:blank';
                placeholderEl.hidden = false;
                externalBtn.style.display = 'none';
            }
        }

        function renderDynamicArticle(item) {
            if (!articleBox) return;
            const m = item.raw;
            const league = m.league || 'Live Sports';
            const t1 = m.teamOne || '', t2 = m.teamTwo || '';
            const matchName = formatMatchName(m);
            const bucket = item.bucket;
            const dateStr = m.date || '', timeStr = m.time || '';

            const leagueIntro = {
                nfl: 'NFL action brings hard-hitting football, intense rivalries, and playoff implications every week.',
                cfb: 'College football delivers electric atmospheres, conference battles, and bowl-season drama.',
                nba: 'NBA basketball features elite scoring, high-flying dunks, and playoff chase intensity.',
                nhl: 'NHL hockey offers fast-paced ice action, power plays, and overtime thrillers.',
                mlb: 'MLB baseball brings nine innings of strategy, pitching duels, and home-run moments.',
                ufc: 'MMA and UFC events deliver championship-level combat sports with knockout finishes.',
                motor: 'Formula 1 and motorsports weekends feature high-speed racing and strategic pit battles.',
                soccer: 'Global soccer fixtures bring top-flight league clashes, derbies, and continental drama.'
            };
            const sportBlurb = leagueIntro[bucket] || leagueIntro.soccer;

            articleBox.innerHTML = `
                <h2>${esc(matchName)} — Live Stream Guide</h2>
                <p>
                    ${esc(matchName)} is part of today's <strong>${esc(league)}</strong> schedule on StreamEast.
                    ${t1 && t2 ? `The matchup between <strong>${esc(t1)}</strong> and <strong>${esc(t2)}</strong> promises plenty of action.` : ''}
                    ${dateStr && timeStr ? `Kickoff is scheduled for <strong>${esc(dateStr)} at ${esc(timeStr)}</strong> (local time adjusted automatically).` : ''}
                    ${esc(sportBlurb)}
                </p>
                <h3>How to Watch ${esc(matchName)} Online</h3>
                <p>
                    Use the player above to stream ${esc(matchName)} in HD. If the stream is not active yet, it will open approximately
                    one hour before the scheduled start time. You can also click <strong>Reload Player</strong> to refresh the feed,
                    or <strong>Open Tab</strong> to launch the stream in a separate browser window.
                </p>
                <h3>More ${esc(league)} Action on StreamEast</h3>
                <p>
                    Browse the related matches below to find more live and upcoming ${esc(league)} games.
                    StreamEast updates its schedule every 60 seconds so you never miss a kickoff, tip-off, or race start.
                    Bookmark this page and return anytime for live sports streams across NFL, NBA, NHL, MLB, UFC, soccer, and Formula 1.
                </p>
                <h3>Alternative Live Sports Streaming Sites</h3>
                <p>
                    Looking for more options? Explore similar platforms like MethStreams, CrackStreams, BuffStreams,
                    NFLBite, NFLWebcast, NBABite, and CFBStreams for additional schedules and streams.
                </p>
                <div class="brand-links-grid">
                    <a href="https://estreameast.xyz" class="brand-link-card" target="_blank" rel="nofollow noopener"><span class="brand-link-icon">📡</span><span class="brand-link-body"><b>MethStreams</b><span>General live sports streams across NFL, NBA, soccer, and more.</span></span></a>
                    <a href="https://estreameast.xyz" class="brand-link-card" target="_blank" rel="nofollow noopener"><span class="brand-link-icon">🔥</span><span class="brand-link-body"><b>CrackStreams</b><span>Popular multi-sport streaming hub with NFL, NBA, UFC, and boxing.</span></span></a>
                    <a href="https://estreameast.xyz" class="brand-link-card" target="_blank" rel="nofollow noopener"><span class="brand-link-icon">📺</span><span class="brand-link-body"><b>BuffStreams</b><span>Widely used live stream aggregator for major US and global sports.</span></span></a>
                    <a href="https://estreameast.xyz" class="brand-link-card" target="_blank" rel="nofollow noopener"><span class="brand-link-icon">🏈</span><span class="brand-link-body"><b>NFLBite</b><span>Dedicated NFL live streams, weekly slates, and playoff coverage.</span></span></a>
                    <a href="https://estreameast.xyz" class="brand-link-card" target="_blank" rel="nofollow noopener"><span class="brand-link-icon">🎙️</span><span class="brand-link-body"><b>NFLWebcast</b><span>Alternate NFL webcast feeds and game-day schedules.</span></span></a>
                    <a href="https://estreameast.xyz" class="brand-link-card" target="_blank" rel="nofollow noopener"><span class="brand-link-icon">🏀</span><span class="brand-link-body"><b>NBABite</b><span>NBA regular season, playoffs, and Finals streams in HD.</span></span></a>
                    <a href="https://estreameast.xyz" class="brand-link-card" target="_blank" rel="nofollow noopener"><span class="brand-link-icon">🏟️</span><span class="brand-link-body"><b>CFBStreams</b><span>College football streams, bowl games, and conference championships.</span></span></a>
                </div>
            `;
        }

        function renderWatchEvent(item) {
            const m = item.raw;
            const matchName = formatMatchName(m);
            document.title = `${matchName} — Watch Live | StreamEast`;

            if (m.leagueLogo) { leagueIconEl.src = m.leagueLogo; leagueIconEl.alt = m.league || ''; leagueIconEl.hidden = false; }
            else leagueIconEl.hidden = true;

            leagueNameEl.textContent = m.league || 'Live Sports';
            titleEl.textContent = matchName;

            if (m.teamOne && m.teamTwo) {
                teamsEl.hidden = false;
                teamsEl.innerHTML = `
                    <span class="watch-team">${m.teamOneLogo ? `<img class="watch-badge-img" src="${esc(m.teamOneLogo)}" alt="${esc(m.teamOne)}" onerror="this.style.display='none'">` : ''}<span>${esc(m.teamOne)}</span></span>
                    <span class="watch-vs">vs</span>
                    <span class="watch-team">${m.teamTwoLogo ? `<img class="watch-badge-img" src="${esc(m.teamTwoLogo)}" alt="${esc(m.teamTwo)}" onerror="this.style.display='none'">` : ''}<span>${esc(m.teamTwo)}</span></span>
                `;
            } else teamsEl.hidden = true;

            const st = item.statusInfo;
            statusBadgeEl.className = 'us-status' + (st.cls ? ' ' + st.cls : '');
            statusBadgeEl.textContent = st.text;

            const streamUrl = m.iframeUrl || '';
            const chId = getChannelId(streamUrl);
            if (!streamUrl) {
                sourcesEl.innerHTML = '<span class="us-sub">Stream opens ~1 hour before match start</span>';
                placeholderEl.innerHTML = '<b>Stream not active yet</b><span>Streams become active approximately 1 hour before kickoff.</span>';
                selectSource('');
            } else {
                const label = chId ? `Channel ${chId} (HD)` : 'Primary Stream';
                sourcesEl.innerHTML = `<button type="button" class="watch-btn is-active">${esc(label)}</button>`;
                selectSource(streamUrl);
            }

            renderDynamicArticle(item);
        }

        reloadBtn.addEventListener('click', () => {
            if (!currentSourceUrl) return;
            frameEl.src = 'about:blank';
            setTimeout(() => { frameEl.src = currentSourceUrl; }, 60);
        });

        async function loadWatchPage() {
            try {
                const { events } = await fetchScheduleData();
                if (!events.length) {
                    titleEl.textContent = 'No Events Available';
                    placeholderEl.innerHTML = '<b>No scheduled events found</b><span>Check back soon for upcoming live games.</span>';
                    if (relatedBox) relatedBox.innerHTML = '<div class="us-empty"><b>No matches right now</b>Check back soon.</div>';
                    return;
                }
                const matched = (requestedId && events.find(e => String(e.raw.id) === requestedId)) || events.find(e => e.isLive) || events[0];
                renderWatchEvent(matched);
                if (relatedBox) {
                    const others = events.filter(e => String(e.raw.id) !== String(matched.raw.id)).slice(0, 12);
                    relatedBox.innerHTML = others.length ? others.map(m => m._row).join('') : '<div class="us-empty"><b>No other matches listed</b>Check back soon.</div>';
                }
            } catch (err) {
                console.error('Watch FlyEmbed API error:', err);
                titleEl.textContent = 'Unable to Load Stream';
                leagueNameEl.textContent = 'Schedule Error';
                statusBadgeEl.textContent = 'Offline';
                placeholderEl.innerHTML = '<b>Could not reach FlyEmbed API</b><span>Please check your connection and refresh the page.</span>';
                if (relatedBox) relatedBox.innerHTML = '<div class="us-empty"><b>Schedule unavailable</b>Please refresh shortly.</div>';
            }
        }
        loadWatchPage();
    }

    function initAds() {
        const bar = document.getElementById('floatingAd'), closeBtn = document.getElementById('floatingAdClose');
        if (bar && closeBtn) closeBtn.addEventListener('click', () => { bar.classList.add('is-hidden'); document.body.classList.add('ad-floating-dismissed'); });
        document.addEventListener('click', e => {
            const btn = e.target.closest('[data-close-ad]');
            if (!btn) return;
            const container = btn.closest('[data-ad-dismissible]');
            if (container) container.classList.add('ad-block-hidden');
        });
    }

    function setHeaderDate() {
        const el = document.getElementById('sectionDate');
        if (!el) return;
        el.textContent = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }

    function boot() {
        setHeaderDate();
        initAds();
        initHomePage();
        initWatchPage();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
