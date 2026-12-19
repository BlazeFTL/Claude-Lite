(() => {
	'use strict';
	if (window.top !== window || window.__ccLite) return;
	window.__ccLite = true;

	const CACHE_MS = 5 * 60 * 1000;
	const CTX = 200000;
	const ROOT_ID = '00000000-0000-4000-8000-000000000000';
	const COMP_RE = /(?:\/(?:retry_)?completion\d*|PerformAction)(?:[?#]|$)/;
	const origFetch = window.fetch ? window.fetch.bind(window) : null;

	const S = {
		conv: null,
		org: null,
		tokens: null,
		cachedUntil: null,
		pending: false,
		session: null,
		weekly: null,
		treeAt: 0,
		streamEnd: 0,
		usageAt: 0,
		usageSse: 0,
		usageBusy: false,
		handled: { s: null, w: null }
	};

	const US_KEY = 'ccLiteUsage';

	const saveUsage = () => {
		try {
			localStorage.setItem(US_KEY, JSON.stringify({ s: S.session, w: S.weekly }));
		} catch {}
	};

	const loadUsage = () => {
		try {
			const raw = JSON.parse(localStorage.getItem(US_KEY) || 'null');
			if (!raw || typeof raw !== 'object') return;
			const ok = (u) =>
				u && typeof u.pct === 'number' && Number.isFinite(u.pct)
					? { pct: Math.max(0, Math.min(100, u.pct)), resets: typeof u.resets === 'number' && Number.isFinite(u.resets) ? u.resets : null }
					: null;
			S.session = ok(raw.s);
			S.weekly = ok(raw.w);
		} catch {}
	};

	loadUsage();

	const cookieOrg = () => {
		try {
			const row = document.cookie.split('; ').find((r) => r.startsWith('lastActiveOrg='));
			return row ? row.split('=')[1] : null;
		} catch {
			return null;
		}
	};

	const convFromUrl = () => {
		const m = location.pathname.match(/\/chat\/([^/?#]+)/);
		return m ? m[1] : null;
	};

	const absUrl = (input) => {
		try {
			if (typeof input === 'string') return new URL(input, location.href).href;
			if (input instanceof URL) return input.href;
			if (input && input.url) return input.url;
		} catch {}
		return '';
	};

	const djb2 = (str) => {
		let h = 5381;
		for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
		return h >>> 0;
	};

	//The tokenizer is a 2 MB library. The app downloads it once, keeps it, and hands it to the page on request, so launch pays nothing for it.
	//Until it arrives the count is an estimate of about 3.5 characters per token.
	let tokAsked = false;
	const askTok = () => {
		if (tokAsked) return;
		tokAsked = true;
		const bridge = window.claudeLiteCounter;
		if (!bridge) return;
		setTimeout(() => {
			try {
				bridge.postMessage('tok');
			} catch {}
		}, 1200);
	};

	const tokenizer = () => {
		const t = globalThis.GPTTokenizer_o200k_base || null;
		if (!t) askTok();
		return t;
	};

	const count = (text) => {
		if (!text) return 0;
		try {
			const t = tokenizer();
			if (t && t.countTokens) return t.countTokens(text);
		} catch {}
		return Math.ceil(text.length / 3.5);
	};

	const stable = (value) => {
		const seen = new WeakSet();
		const norm = (v) => {
			if (v === null || typeof v !== 'object') return v;
			if (seen.has(v)) return '[Circular]';
			seen.add(v);
			if (Array.isArray(v)) return v.map(norm);
			const out = {};
			for (const k of Object.keys(v).sort()) out[k] = norm(v[k]);
			return out;
		};
		try {
			return JSON.stringify(norm(value));
		} catch {
			return '';
		}
	};

	const trunkOf = (conv) => {
		const msgs = Array.isArray(conv && conv.chat_messages) ? conv.chat_messages : [];
		const byId = new Map();
		for (const m of msgs) if (m && m.uuid) byId.set(m.uuid, m);
		let id = conv && conv.current_leaf_message_uuid;
		const out = [];
		while (id && id !== ROOT_ID) {
			const m = byId.get(id);
			if (!m) break;
			out.push(m);
			id = m.parent_message_uuid;
		}
		return out.reverse();
	};

	const itemText = (item) => {
		if (!item || typeof item !== 'object' || typeof item.type !== 'string') return '';
		const t = item.type;
		if (t === 'thinking' || t === 'redacted_thinking' || t === 'image' || t === 'document') return '';
		if (t === 'text' && typeof item.text === 'string') return item.text;
		if (t === 'tool_use') return stable({ id: item.id, name: item.name, input: item.input });
		if (t === 'tool_result') return stable({ tool_use_id: item.tool_use_id, is_error: item.is_error, content: item.content });
		const min = {};
		if (typeof item.text === 'string') min.text = item.text;
		if (typeof item.title === 'string') min.title = item.title;
		if (typeof item.url === 'string') min.url = item.url;
		if (typeof item.content === 'string' || Array.isArray(item.content)) min.content = item.content;
		return Object.keys(min).length ? stable(min) : '';
	};

	const messageText = (m) => {
		const parts = [];
		for (const it of Array.isArray(m && m.content) ? m.content : []) {
			const s = itemText(it);
			if (s) parts.push(s);
		}
		for (const a of Array.isArray(m && m.attachments) ? m.attachments : []) {
			if (a && typeof a.extracted_content === 'string' && a.extracted_content) parts.push(a.extracted_content);
		}
		return parts.join('\n');
	};

	const tokenCache = new Map();

	const metricsOf = (conv) => {
		const trunk = trunkOf(conv);
		const keep = new Set(trunk.map((m) => m.uuid));
		for (const k of tokenCache.keys()) if (!keep.has(k)) tokenCache.delete(k);
		const exact = tokenizer() ? 'x' : 'e';
		let total = 0;
		let last = null;
		for (const m of trunk) {
			if (m.sender === 'assistant' && m.created_at) {
				const t = Date.parse(m.created_at);
				if (!last || t > last) last = t;
			}
			const text = messageText(m);
			const fp = exact + text.length + ':' + djb2(text);
			const c = m.uuid ? tokenCache.get(m.uuid) : null;
			let n;
			if (c && c.fp === fp) n = c.n;
			else {
				n = count(text);
				if (m.uuid) tokenCache.set(m.uuid, { fp, n });
			}
			total += n;
		}
		return { total, cachedUntil: last ? last + CACHE_MS : null };
	};

	const normUsage = (w, scale, resetFn) => {
		if (!w || typeof w !== 'object') return null;
		if (typeof w.utilization !== 'number' || !Number.isFinite(w.utilization)) return null;
		return { pct: Math.max(0, Math.min(100, w.utilization * scale)), resets: resetFn(w.resets_at) };
	};

	const parseUsage = (raw) => {
		if (!raw || typeof raw !== 'object') return null;
		const iso = (v) => (typeof v === 'string' ? Date.parse(v) : null);
		const s = normUsage(raw.five_hour, 1, iso);
		const w = normUsage(raw.seven_day, 1, iso);
		return s || w ? { s, w } : null;
	};

	const parseLimit = (raw) => {
		if (!raw || !raw.windows || typeof raw.windows !== 'object') return null;
		const epoch = (v) => (typeof v === 'number' && Number.isFinite(v) ? v * 1000 : null);
		const s = normUsage(raw.windows['5h'], 100, epoch);
		const w = normUsage(raw.windows['7d'], 100, epoch);
		return s || w ? { s, w } : null;
	};

	const applyUsage = (u, source) => {
		if (!u) return;
		const now = Date.now();
		if (u.s) S.session = u.s;
		if (u.w) S.weekly = u.w;
		saveUsage();
		S.usageAt = now;
		if (source === 'sse') S.usageSse = now;
		render();
	};

	const applyConv = (org, id, data) => {
		if (!data || id !== convFromUrl()) return;
		S.org = org || S.org;
		S.conv = id;
		S.treeAt = Date.now();
		const m = metricsOf(data);
		S.tokens = m.total;
		S.cachedUntil = m.cachedUntil;
		S.pending = false;
		render();
	};

	async function refreshConv() {
		const id = convFromUrl();
		const org = S.org || cookieOrg();
		if (!id || !org || !origFetch) return;
		try {
			const res = await origFetch(
				`https://claude.ai/api/organizations/${org}/chat_conversations/${id}?tree=True&rendering_mode=messages&render_all_tools=true`,
				{ method: 'GET', credentials: 'include' }
			);
			if (!res.ok) return;
			applyConv(org, id, await res.json());
		} catch {}
	}

	//Called by the app once the tokenizer is loaded: counts again, exactly this time
	window.__ccTok = () => {
		tokenCache.clear();
		refreshConv();
	};

	async function refreshUsage() {
		const org = S.org || cookieOrg();
		if (!org || !origFetch || S.usageBusy) return;
		S.usageBusy = true;
		try {
			const res = await origFetch(`https://claude.ai/api/organizations/${org}/usage`, { method: 'GET', credentials: 'include' });
			if (res.ok) applyUsage(parseUsage(await res.json()), 'usage');
		} catch {
		} finally {
			S.usageBusy = false;
		}
	}

	const onGenStart = () => {
		if (!convFromUrl()) return;
		S.pending = true;
		render();
	};

	const onStreamEnd = () => {
		S.streamEnd = Date.now();
		const id = convFromUrl();
		setTimeout(() => {
			if (convFromUrl() !== id) return;
			if (id && S.treeAt < S.streamEnd) refreshConv();
			if (Date.now() - S.usageAt > 30000) refreshUsage();
		}, 1800);
	};

	async function readStream(res, isCompletion) {
		try {
			const rd = res.body && res.body.getReader ? res.body.getReader() : null;
			if (!rd) return;
			const dec = new TextDecoder();
			let buf = '';
			for (;;) {
				const { done, value } = await rd.read();
				if (done) break;
				buf += dec.decode(value, { stream: true });
				const lines = buf.split(/\r\n|\r|\n/);
				buf = lines.pop() || '';
				for (const line of lines) {
					if (!line.startsWith('data:') || line.indexOf('message_limit') === -1) continue;
					try {
						const j = JSON.parse(line.slice(5).trim());
						if (j && j.type === 'message_limit' && j.message_limit) applyUsage(parseLimit(j.message_limit), 'sse');
					} catch {}
				}
			}
		} catch {}
		if (isCompletion) onStreamEnd();
	}

	const inspect = (url, method, res) => {
		const om = url.match(/\/api\/organizations\/([0-9a-f-]{36})\//);
		if (om && om[1] !== S.org) {
			S.org = om[1];
			if (!S.session && !S.weekly) setTimeout(refreshUsage, 500);
		}
		const ct = res.headers.get('content-type') || '';
		const isComp = method === 'POST' && COMP_RE.test(url);
		if (ct.includes('event-stream') || isComp) {
			readStream(res.clone(), isComp);
			return;
		}
		const m = url.match(/\/api\/organizations\/([^/]+)\/chat_conversations\/([^/?]+)\?(?:.*&)?tree=[Tt]rue/);
		if (m && res.ok) {
			res.clone().json().then((data) => applyConv(m[1], m[2], data)).catch(() => {});
		}
	};

	if (origFetch) {
		window.fetch = function (...args) {
			let url = '';
			let method = 'GET';
			try {
				url = absUrl(args[0]);
				method = String((args[1] && args[1].method) || (args[0] && args[0].method) || 'GET').toUpperCase();
				if (method === 'POST' && COMP_RE.test(url)) onGenStart();
			} catch {}
			const p = origFetch(...args);
			p.then((res) => {
				try {
					inspect(url, method, res);
				} catch {}
			}).catch(() => {});
			return p;
		};
	}

	const CSS = `
:host{display:block}
.box{box-sizing:border-box;display:flex;flex-direction:column;gap:5px;padding:6px 10px 6px;border:var(--cc-bw,1px) solid var(--cc-bd,rgba(0,0,0,.12));border-radius:min(var(--cc-rad,16px),16px);box-shadow:var(--cc-sh,none);background:var(--cc-bg,#fff);font:11px/1.2 var(--cc-ff,system-ui,sans-serif);color:#6b6a65;color:color-mix(in srgb,var(--cc-fg,#141413) 65%,transparent);--stroke:#cfcfcb;--fill:#5aa6ff;--mark:#111;--bold:#141413;--warn:#ce2029}
:host([data-mode=dark]) .box{--stroke:#5c5c58;--fill:#2c84db;--mark:#fff;--bold:#faf9f5}
.hide{display:none!important}
.row{display:flex;align-items:stretch;gap:12px;min-width:0}
.usage{pointer-events:auto;cursor:pointer;transition:opacity .15s}
.usage.dim{opacity:.6}
.cell{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:3px}
.head{display:block;font-size:11px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.head b{color:var(--bold);font-weight:600}
.head b.pend{color:inherit}
.cell.warn .head b{color:var(--warn)}
.bar{position:relative;box-sizing:border-box;width:100%;height:8px;border:1px solid var(--stroke);border-radius:4px;overflow:hidden}
.fill{display:block;width:0;height:100%;background:var(--fill);transition:width .3s ease}
.cell.warn .fill{background:var(--warn)}
.mk{position:absolute;top:0;bottom:0;left:0;width:2px;background:var(--mark);opacity:.75}
.foot{display:flex;justify-content:space-between;gap:6px;font-size:10px;line-height:1.2;white-space:nowrap;overflow:hidden;min-height:12px}
.foot span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.tg{pointer-events:auto;cursor:pointer;flex:none;box-sizing:border-box;width:22px;height:22px;padding:0;display:flex;align-items:center;justify-content:center;border:1px solid var(--stroke);border-radius:6px;background:transparent;color:var(--bold);-webkit-tap-highlight-color:transparent}
.tg svg{transition:transform .2s}
.tg.col svg{transform:rotate(180deg)}
.head.hb{display:flex;align-items:center;justify-content:space-between;gap:6px;overflow:visible}
.head.hb>:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis}
.head .tg{width:20px;height:20px;margin:-4px 0}
`;

	const h = (tag, cls, text) => {
		const e = document.createElement(tag);
		if (cls) e.className = cls;
		if (text) e.textContent = text;
		return e;
	};

	const host = h('div');
	host.id = 'cc-host';
	host.style.cssText = 'position:fixed;left:0;top:-9999px;width:0;z-index:40;pointer-events:none;display:none;margin:0;padding:0';
	const shadow = host.attachShadow({ mode: 'open' });
	const styleEl = h('style');
	styleEl.textContent = CSS;
	const box = h('div', 'box hide');

	const mkCell = (mode) => {
		const c = h('div', 'cell');
		const head = h('div', 'head');
		const lab = h('b');
		head.append(lab);
		const bar = h('span', 'bar');
		const fill = h('i', 'fill');
		const mk = h('i', 'mk hide');
		bar.append(fill, mk);
		const foot = mode ? h('div', 'foot') : null;
		let fl = null;
		let fr = null;
		if (mode === 'split') {
			fl = h('span');
			fr = h('span');
			foot.append(fl, fr);
		}
		c.append(head, bar);
		if (foot) c.append(foot);
		return { c, head, lab, fl, fr, fill, mk, foot };
	};

	const tokRow = h('div', 'row hide');
	const gt = mkCell('foot');
	gt.c.title = 'Approximate conversation size against the 200k token context window.';
	const gc = mkCell();
	const cacheT = h('b');
	gc.head.textContent = '';
	const cacheL = h('span');
	cacheL.append('Cached for\u00A0', cacheT);
	gc.head.append(cacheL);
	gc.c.title = 'Prompt cache time remaining.';
	tokRow.append(gt.c, gc.c);

	const usageRow = h('div', 'row usage hide');
	const gs = mkCell('split');
	const gw = mkCell('split');
	usageRow.append(gs.c, gw.c);
	box.append(tokRow, usageRow);
	shadow.append(styleEl, box);

	const LS_KEY = 'ccLiteCol2';
	let collapsed = true;
	try {
		const v = localStorage.getItem(LS_KEY);
		if (v !== null) collapsed = v === '1';
	} catch {}

	const tg = h('button', 'tg hide');
	tg.type = 'button';
	tg.setAttribute('aria-label', 'Collapse or expand');
	const NS = 'http://www.w3.org/2000/svg';
	const svg = document.createElementNS(NS, 'svg');
	svg.setAttribute('viewBox', '0 0 16 16');
	svg.setAttribute('width', '12');
	svg.setAttribute('height', '12');
	const arrow = document.createElementNS(NS, 'path');
	arrow.setAttribute('d', 'M4 6l4 4 4-4');
	arrow.setAttribute('fill', 'none');
	arrow.setAttribute('stroke', 'currentColor');
	arrow.setAttribute('stroke-width', '1.7');
	arrow.setAttribute('stroke-linecap', 'round');
	arrow.setAttribute('stroke-linejoin', 'round');
	svg.append(arrow);
	tg.append(svg);
	tg.addEventListener('click', (e) => {
		e.stopPropagation();
		collapsed = !(collapsed && !!S.session);
		try {
			localStorage.setItem(LS_KEY, collapsed ? '1' : '0');
		} catch {}
		render();
	});

	usageRow.addEventListener('click', async () => {
		if (S.usageBusy) return;
		usageRow.classList.add('dim');
		try {
			await refreshUsage();
		} finally {
			usageRow.classList.remove('dim');
		}
	});

	const fmtClock = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

	const fmtReset = (ms) => {
		const diff = ms - Date.now();
		if (diff <= 0) return '0s';
		const sec = Math.floor(diff / 1000);
		if (sec < 60) return `${sec}s`;
		const min = Math.round(sec / 60);
		if (min < 60) return `${min}m`;
		const hrs = Math.floor(min / 60);
		if (hrs < 24) return `${hrs}h ${min % 60}m`;
		return `${Math.floor(hrs / 24)}d ${hrs % 24}h`;
	};

	const fmtAt = (ms, full) => {
		try {
			const d = new Date(ms);
			const o = { hour: 'numeric', minute: '2-digit' };
			if (full || d.toDateString() !== new Date().toDateString()) o.weekday = 'short';
			return d.toLocaleString('en-US', o).replace(',', '');
		} catch {
			return '';
		}
	};

	const paintGroup = (g, label, u, hours) => {
		g.c.classList.toggle('hide', !u);
		if (!u) return;
		const exp = !!u.resets && u.resets <= Date.now();
		const pct = exp ? 0 : u.pct;
		g.lab.textContent = `${label} ${Math.round(pct * 10) / 10}%`;
		g.c.classList.toggle('warn', pct >= 90);
		g.fill.style.width = `${pct}%`;
		if (u.resets) {
			g.fl.textContent = exp ? 'Reset' : fmtReset(u.resets);
			g.fr.textContent = fmtAt(u.resets);
			g.c.title = `${label} resets in ${fmtReset(u.resets)} (${fmtAt(u.resets, true)})`;
			const total = hours * 3600000;
			const ratio = Math.max(0, Math.min(1, (Date.now() - (u.resets - total)) / total));
			g.mk.style.left = `${ratio * 100}%`;
			g.mk.classList.remove('hide');
		} else {
			g.fl.textContent = '';
			g.fr.textContent = '';
			g.c.title = '';
			g.mk.classList.add('hide');
		}
	};

	function render() {
		const hasTok = typeof S.tokens === 'number';
		const col = collapsed && !!S.session;
		host.dataset.col = col ? '1' : '';
		tokRow.classList.toggle('hide', col || !hasTok);
		if (hasTok) {
			const pct = Math.max(0, Math.min(100, (S.tokens / CTX) * 100));
			gt.lab.textContent = `~${S.tokens.toLocaleString()} tokens`;
			gt.c.classList.toggle('warn', pct >= 90);
			gt.fill.style.width = `${pct}%`;
			gt.fill.style.minWidth = S.tokens > 0 ? '2px' : '0';
			gt.foot.textContent = `${Math.round(pct * 10) / 10}% of ${Math.round(CTX / 1000)}k`;
		}
		const live = hasTok && S.cachedUntil && S.cachedUntil > Date.now();
		gc.c.classList.toggle('hide', !live);
		cacheT.classList.toggle('pend', S.pending);
		if (live) {
			const remMs = Math.max(0, S.cachedUntil - Date.now());
			cacheT.textContent = fmtClock(Math.ceil(remMs / 1000));
			gc.fill.style.width = `${Math.min(100, (remMs / CACHE_MS) * 100)}%`;
		}
		paintGroup(gs, 'Session', S.session, 5);
		paintGroup(gw, 'Weekly', S.weekly, 168);
		if (col) gw.c.classList.add('hide');
		const tgHost = S.session ? (!col && hasTok ? (live ? gc.head : gt.head) : gs.head) : null;
		gs.head.classList.toggle('hb', tgHost === gs.head);
		gc.head.classList.toggle('hb', tgHost === gc.head);
		gt.head.classList.toggle('hb', tgHost === gt.head);
		tg.classList.toggle('col', col);
		tg.classList.toggle('hide', !tgHost);
		if (tgHost && tg.parentNode !== tgHost) tgHost.append(tg);
		const hasUsage = !!(S.session || S.weekly);
		usageRow.classList.toggle('hide', !hasUsage);
		box.classList.toggle('hide', !(hasTok || hasUsage));
		place();
	}

	const anchor = () =>
		document.querySelector('[data-cds-part="composer-card"]') ||
		document.querySelector('form[data-composer-card-holder]') ||
		(document.querySelector('[data-testid="chat-input"]') || { closest: () => null }).closest('fieldset,form');

	//Settings and other full-screen sheets are drawn over the prompt box. The counter would sit on top of them.
	function sheetOpen(a) {
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const l = document.querySelectorAll('[data-cds-mobile-sheet],[role="dialog"]');
		for (let i = 0; i < l.length; i++) {
			const r = l[i].getBoundingClientRect();
			if (r.width < vw * 0.6 || r.height < vh * 0.4 || r.top > 160 || r.bottom < vh * 0.5) continue;
			if (!a || !l[i].contains(a)) return true;
		}
		return false;
	}

	function mount() {
		if (!host.isConnected && document.documentElement) document.documentElement.appendChild(host);
	}

	let styleAt = 0;
	function syncStyle(a) {
		const now = Date.now();
		if (now - styleAt < 1500) return;
		styleAt = now;
		try {
			const cs = getComputedStyle(a);
			const dark = host.dataset.mode === 'dark';
			let bg = cs.backgroundColor;
			if (!bg || bg === 'transparent' || /^rgba\(.*,\s*0\)$/.test(bg)) bg = dark ? '#30302e' : '#ffffff';
			const bw = parseFloat(cs.borderTopWidth) || 0;
			const set = (k, v) => host.style.setProperty(k, v);
			set('--cc-bg', bg);
			set('--cc-bw', `${bw}px`);
			set('--cc-bd', bw ? cs.borderTopColor : 'transparent');
			set('--cc-rad', cs.borderTopLeftRadius || '16px');
			set('--cc-sh', cs.boxShadow && cs.boxShadow !== 'none' ? cs.boxShadow : 'none');
			set('--cc-fg', cs.color);
			set('--cc-ff', cs.fontFamily);
		} catch {}
	}

	function place() {
		mount();
		host.dataset.mode = document.documentElement.dataset.mode === 'dark' ? 'dark' : 'light';
		if (box.classList.contains('hide')) {
			host.style.display = 'none';
			return;
		}
		const a = anchor();
		if (!a || sheetOpen(a)) {
			host.style.display = 'none';
			return;
		}
		const r = a.getBoundingClientRect();
		if (r.width < 80 || r.height < 24 || r.bottom <= 0 || r.top >= window.innerHeight) {
			host.style.display = 'none';
			return;
		}
		syncStyle(a);
		host.style.display = 'block';
		const col = host.dataset.col === '1';
		const w = col ? Math.min(r.width, 190) : r.width;
		host.style.left = `${col ? r.right - w : r.left}px`;
		host.style.width = `${w}px`;
		host.style.top = `${Math.max(0, r.top - host.offsetHeight - 4)}px`;
	}

	let placeQueued = false;
	const placeSoon = () => {
		if (placeQueued) return;
		placeQueued = true;
		requestAnimationFrame(() => {
			placeQueued = false;
			place();
		});
	};

	function tick() {
		if (document.hidden) return;
		const cur = convFromUrl();
		if (cur !== S.conv) {
			S.conv = cur;
			S.tokens = null;
			S.cachedUntil = null;
			S.pending = false;
			if (cur) {
				setTimeout(() => {
					if (convFromUrl() === cur && S.treeAt < Date.now() - 2400) refreshConv();
				}, 2500);
			}
		}
		render();

		const now = Date.now();
		const s = S.session && S.session.resets;
		const w = S.weekly && S.weekly.resets;
		if (s && now >= s && S.handled.s !== s) {
			S.handled.s = s;
			refreshUsage();
		}
		if (w && now >= w && S.handled.w !== w) {
			S.handled.w = w;
			refreshUsage();
		}
		if (now - S.usageSse > 3600000 && now - S.usageAt > 3600000) refreshUsage();
	}

	function start() {
		mount();
		window.addEventListener('resize', placeSoon);
		window.addEventListener('orientationchange', placeSoon);
		window.addEventListener('popstate', () => setTimeout(tick, 0));
		document.addEventListener('input', placeSoon, true);
		document.addEventListener('focusin', placeSoon, true);
		document.addEventListener('visibilitychange', () => {
			if (!document.hidden && Date.now() - S.usageAt > 600000) refreshUsage();
		});
		if (window.visualViewport) {
			window.visualViewport.addEventListener('resize', placeSoon);
			window.visualViewport.addEventListener('scroll', placeSoon);
		}
		S.org = S.org || cookieOrg();
		tick();
		refreshUsage();
		setInterval(tick, 1000);
		setInterval(() => {
			if (!document.hidden) place();
		}, 300);
	}

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
	else start();
})();
