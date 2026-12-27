// ==UserScript==
// @name         OCTO All-in-One (Layma Helper)
// @namespace    http://tampermonkey.net/
// @version      1.8.1
// @description  OCR link bước 01 trên layma.net, bắt chuẩn giây trên nút "LẤY MÃ SAU XXs" / "Vui lòng đợi XX" (tránh đọc nhầm chữ bài viết), auto kéo nút LẤY MÃ lên góc phải, auto copy mã gửi về layma & đóng tab, tự chuyển thẳng bài viết a/* tránh sitemap.
// @author       OCTO Helper
// @match        *://*/*
// @require      https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @grant        GM_openInTab
// @grant        GM_setClipboard
// @grant        GM_addStyle
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';

    const RANDOM_POST_TRIGGERS = [
        'vui lòng nhấn bài viết bất kỳ',
        'nhấn bài viết bất kỳ',
        'bài viết bất kỳ',
        'chỉ cần click 1 lần bài viết sẽ có mã',
        'click 1 lần bài viết sẽ có mã'
    ];

    const EXCLUDED_PATH_REGEX = /sitemap|robots\.txt|\/feed\b|\/rss\b|wp-admin|wp-login|wp-json|wp-content|xmlrpc|\/login\b|\/register\b|\/signup\b|\/signin\b|\/logout\b|\/cart\b|\/checkout\b|\/account\b|privacy|terms|chinh-sach|dieu-khoan|lien-he|contact|\/tag\/|\/author\/|\/search\b|\.(xml|json|pdf|zip|rar|7z|png|jpe?g|gif|webp|svg|ico|css|js|mp4|mp3)$/i;

    const HOST = location.hostname.toLowerCase();
    const IS_TOP = window.top === window.self;
    const IS_LAYMA = HOST === 'layma.net' || HOST.endsWith('.layma.net');
    const IS_GOOGLE = HOST.includes('google.') && location.pathname.startsWith('/search');
    const IS_CAPTCHA_FRAME = !IS_TOP && (
        HOST.includes('sslip.io') || HOST.includes('hcaptcha') ||
        HOST.includes('qcaptcha') || location.pathname.includes('frame.html')
    );

    const STORE_KEYS = {
        SESSION: 'octo_active_session',
        CODE_RESULT: 'octo_code_result',
        CLOSE_SIGNAL: 'octo_close_tab_signal',
        CHANGE_MISSION: 'octo_change_mission_signal',
        OPEN_POST_SIGNAL: 'octo_open_post_signal',
        CLICK_GETCODE_SIGNAL: 'octo_click_getcode_signal',
        SITE_SEC_SIGNAL: 'octo_site_sec_signal',
        LINK999: 'octo_link999_saved',
    };

    const IGNORED_DOMAINS = [
        'layma.net', 'google.com', 'google.com.vn', 'googleapis.com', 'gstatic.com',
        'facebook.com', 'fb.com', 'youtube.com', 'youtu.be', 'cloudflare.com',
        'hcaptcha.com', 'recaptcha.net', 'what-on.com', 'zalo.me', 't.me', 'telegram.org',
        'w3.org', 'schema.org', 'fontawesome.com', 'jsdelivr.net', 'cdnjs.cloudflare.com',
        'sslip.io'
    ];

    // =========================================================================
    // 0. HOOK addEventListener Ở DOCUMENT-START ĐỂ SPOOF isTrusted = true
    // =========================================================================
    function injectTrustedEventHook() {
        if (IS_LAYMA || IS_GOOGLE || IS_CAPTCHA_FRAME) return;
        const code = `
            (function() {
                if (window.__OCTO_TRUST_HOOK__) return;
                window.__OCTO_TRUST_HOOK__ = true;
                const TRUST_TYPES = new Set(['click','mousedown','mouseup','pointerdown','pointerup','touchstart','touchend','touchmove','dblclick']);
                const origAdd = EventTarget.prototype.addEventListener;
                const origRemove = EventTarget.prototype.removeEventListener;
                const wrappedMap = new WeakMap();
                function makeTrustedEvent(ev) {
                    if (!ev || ev.isTrusted === true) return ev;
                    try {
                        return new Proxy(ev, {
                            get(target, prop) {
                                if (prop === 'isTrusted') return true;
                                const val = target[prop];
                                return typeof val === 'function' ? val.bind(target) : val;
                            }
                        });
                    } catch { return ev; }
                }
                EventTarget.prototype.addEventListener = function(type, listener, options) {
                    if (listener && TRUST_TYPES.has(String(type).toLowerCase())) {
                        let byType = wrappedMap.get(listener);
                        if (!byType) { byType = new Map(); wrappedMap.set(listener, byType); }
                        if (!byType.has(type)) {
                            const wrapper = function(ev) {
                                const fakeEv = makeTrustedEvent(ev);
                                if (typeof listener === 'function') return listener.call(this, fakeEv);
                                if (listener && typeof listener.handleEvent === 'function') return listener.handleEvent(fakeEv);
                            };
                            byType.set(type, wrapper);
                        }
                        return origAdd.call(this, type, byType.get(type), options);
                    }
                    return origAdd.call(this, type, listener, options);
                };
                EventTarget.prototype.removeEventListener = function(type, listener, options) {
                    const byType = listener && wrappedMap.get(listener);
                    if (byType && byType.has(type)) return origRemove.call(this, type, byType.get(type), options);
                    return origRemove.call(this, type, listener, options);
                };
                ['onclick','onmousedown','onmouseup','ontouchstart','ontouchend','onpointerdown','onpointerup'].forEach(prop => {
                    const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop);
                    if (!desc || !desc.set || !desc.get) return;
                    Object.defineProperty(HTMLElement.prototype, prop, {
                        configurable: true,
                        get() { return desc.get.call(this); },
                        set(fn) {
                            desc.set.call(this, typeof fn === 'function' ? function(ev) { return fn.call(this, makeTrustedEvent(ev)); } : fn);
                        }
                    });
                });
            })();
        `;
        try {
            const s = document.createElement('script');
            s.textContent = code;
            (document.head || document.documentElement).appendChild(s);
            s.remove();
        } catch {}
    }

    const activeSessionEarly = GM_getValue(STORE_KEYS.SESSION, null);
    if (activeSessionEarly && activeSessionEarly.active) injectTrustedEventHook();

    function onReady(fn) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
        else fn();
    }

    function normalizeDomain(urlOrDomain) {
        try {
            const u = new URL(urlOrDomain.startsWith('http') ? urlOrDomain : 'https://' + urlOrDomain);
            return u.hostname.replace(/^www\./, '').toLowerCase();
        } catch {
            return String(urlOrDomain).replace(/^https?:\/\/(www\.)?/, '').split('/')[0].toLowerCase();
        }
    }

    function normalizeUrl(urlOrDomain) {
        const clean = String(urlOrDomain || '').trim();
        if (!clean) return '';
        return /^https?:\/\//i.test(clean) ? clean : 'https://' + clean;
    }

    function normalizeText(str) {
        return String(str || '').normalize('NFC').replace(/\s+/g, ' ').trim();
    }

    function isIgnoredDomain(domain) {
        return IGNORED_DOMAINS.some(d => domain === d || domain.endsWith('.' + d));
    }

    function isVisibleElement(el) {
        if (!el || el.nodeType !== 1) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function queryAllDeep(selector, root = document, results = []) {
        if (!root || !root.querySelectorAll) return results;
        root.querySelectorAll(selector).forEach(el => results.push(el));
        root.querySelectorAll('*').forEach(el => {
            if (el.shadowRoot) queryAllDeep(selector, el.shadowRoot, results);
        });
        return results;
    }

    function dispatchTrustedLikeClick(el, skipScroll = false) {
        if (!el) return;
        if (!skipScroll) {
            try { el.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch {}
        }
        const rect = el.getBoundingClientRect();
        const x = Math.round(rect.left + rect.width / 2);
        const y = Math.round(rect.top + rect.height / 2);
        const opts = {
            bubbles: true, cancelable: true, composed: true,
            view: window, clientX: x, clientY: y,
            screenX: x + (window.screenX || 0), screenY: y + (window.screenY || 0),
            button: 0, buttons: 1
        };
        try { el.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
        el.dispatchEvent(new MouseEvent('mousedown', opts));
        try { el.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0 })); } catch {}
        el.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
        el.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0 }));
    }

    function dispatchTrustedLikeTap() {
        const x = Math.floor(window.innerWidth * (0.35 + Math.random() * 0.3));
        const y = Math.floor(window.innerHeight * (0.35 + Math.random() * 0.3));
        const target = document.elementFromPoint(x, y) || document.body;
        if (!target) return;
        const mOpts = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: 1 };
        try { target.dispatchEvent(new PointerEvent('pointerdown', mOpts)); } catch {}
        target.dispatchEvent(new MouseEvent('mousedown', mOpts));
        try { target.dispatchEvent(new PointerEvent('pointerup', { ...mOpts, buttons: 0 })); } catch {}
        target.dispatchEvent(new MouseEvent('mouseup', { ...mOpts, buttons: 0 }));
        target.dispatchEvent(new MouseEvent('click', { ...mOpts, buttons: 0 }));
        try {
            const touch = new Touch({
                identifier: Date.now(), target, clientX: x, clientY: y,
                pageX: x + window.scrollX, pageY: y + window.scrollY, radiusX: 4, radiusY: 4, force: 0.6
            });
            target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, composed: true, touches: [touch], targetTouches: [touch], changedTouches: [touch] }));
            target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, composed: true, touches: [], targetTouches: [], changedTouches: [touch] }));
        } catch {}
    }

    function pickRandomInternalUrl() {
        const curDomain = normalizeDomain(location.href);
        const curPath = location.pathname.replace(/\/+$/, '') || '/';
        const seen = new Set();
        const articleUrls = [];
        const otherUrls = [];

        document.querySelectorAll('a[href]').forEach(a => {
            const rawHref = (a.getAttribute('href') || '').trim();
            if (!rawHref || rawHref.startsWith('#') || /^(javascript|mailto|tel):/i.test(rawHref)) return;
            let u;
            try { u = new URL(a.href, location.href); } catch { return; }
            if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
            if (normalizeDomain(u.href) !== curDomain) return;

            const cleanPath = u.pathname.replace(/\/+$/, '');
            if (!cleanPath || cleanPath === '/' || cleanPath === curPath) return;
            if (EXCLUDED_PATH_REGEX.test((u.pathname + u.search).toLowerCase())) return;
            if (seen.has(cleanPath)) return;
            seen.add(cleanPath);

            const inMain = Boolean(a.closest('article, main, .post, .entry, .blog, h2, h3'));
            const inNav = Boolean(a.closest('header, nav, footer, .menu, .navbar, .footer'));
            if (inMain || (!inNav && cleanPath.length >= 12)) articleUrls.push(u.href);
            else otherUrls.push(u.href);
        });

        const pool = articleUrls.length > 0 ? articleUrls : otherUrls;
        return pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : '';
    }

    // Bắt chuẩn: "LẤY MÃ SAU 21s", "Lấy mã sau 21", "Vui lòng đợi 32", "32 giây", "32s"
    function extractCountdownSeconds(text, allowBareNumber = false) {
        const str = normalizeText(text);
        if (!str) return null;

        let m = str.match(/lấy\s*mã\s*sau\D{0,8}(\d{1,3})\s*(?:giây|s\b)?/i);
        if (!m) {
            m = str.match(/(?:vui\s*lòng\s*(?:đợi|chờ)|đang\s*đợi|đợi|chờ|còn|wait)\D{0,10}(\d{1,3})\s*(?:giây|s\b)?/i);
        }
        if (!m) {
            m = str.match(/\b(\d{1,3})\s*(?:giây|s\b)/i);
        }
        if (!m && allowBareNumber) {
            m = str.match(/^\s*(\d{1,3})\s*$/);
        }
        if (!m) return null;
        const val = parseInt(m[1], 10);
        return Number.isFinite(val) && val <= 300 ? val : null;
    }

    function setNativeInputValue(input, value) {
        if (!input) return;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(input, value);
        else input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function highlightElement(el, color = '#f97316') {
        if (!el || el.dataset.octoHighlighted) return;
        el.dataset.octoHighlighted = '1';
        el.style.outline = `3px solid ${color}`;
        el.style.outlineOffset = '3px';
        el.style.boxShadow = `0 0 18px ${color}`;
    }

    function waitForImage(img, timeoutMs = 8000) {
        if (img.complete && img.naturalWidth > 0) return Promise.resolve(img);
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Image load timeout')), timeoutMs);
            img.addEventListener('load', () => { clearTimeout(timer); resolve(img); }, { once: true });
            img.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Image load error')); }, { once: true });
        });
    }

    function preprocessImageForOCR(img) {
        const scale = 3, pad = 20;
        const w = (img.naturalWidth || img.width || 300) * scale;
        const h = (img.naturalHeight || img.height || 80) * scale;
        const canvas = document.createElement('canvas');
        canvas.width = w + pad * 2;
        canvas.height = h + pad * 2;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(img, pad, pad, w, h);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
            const val = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) < 165 ? 0 : 255;
            d[i] = val; d[i + 1] = val; d[i + 2] = val; d[i + 3] = 255;
        }
        ctx.putImageData(imgData, 0, 0);
        return canvas;
    }

    function extractDomainsFromText(text) {
        const clean = String(text || '').replace(/\s*\.\s*/g, '.').replace(/[\r\n]+/g, ' ').replace(/[|,;:!?'"`~()[\]{}]+/g, ' ');
        const regex = /(?:https?:\/\/)?(?:www\.)?([a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\.[a-zA-Z]{2,})?(?:\/[^\s]*)?)/g;
        const results = [];
        let m;
        while ((m = regex.exec(clean)) !== null) {
            const raw = m[0].replace(/\.+$/, '');
            const domain = normalizeDomain(raw);
            if (!domain || !domain.includes('.') || domain.length < 4) continue;
            if (/^\d+\.\d+/.test(domain) || isIgnoredDomain(domain)) continue;
            results.push([domain, normalizeUrl(raw)]);
        }
        return results;
    }

    if (IS_CAPTCHA_FRAME) return;

    onReady(() => {
        // =====================================================================
        // 1. GIAO DIỆN & LOGIC TRÊN LAYMA.NET/* (GỌN 2/3)
        // =====================================================================
        if (IS_LAYMA && IS_TOP) {
            let openedTabRef = null, isMinimized = false, isScanning = false;

            GM_addStyle(`
                #octo-panel{position:fixed;top:14px;right:14px;width:265px;background:#14171a;color:#f3f4f6;border:1px solid #2a3036;border-radius:12px;box-shadow:0 14px 36px rgba(0,0,0,.55);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;z-index:2147483647;overflow:hidden;user-select:none}
                #octo-header{display:flex;align-items:center;justify-content:space-between;padding:9px 11px;border-bottom:1px solid #24292e;cursor:move}
                #octo-brand{display:flex;align-items:center;gap:7px;font-weight:700;font-size:12.5px;color:#fff}
                #octo-logo{width:20px;height:20px;border-radius:6px;background:linear-gradient(135deg,#22c55e,#10b981);display:flex;align-items:center;justify-content:center;font-size:11px;color:#0b140d;font-weight:900}
                #octo-header-right{display:flex;align-items:center;gap:6px}
                #octo-timer-badge{background:#0d2b1d;border:1px solid #16a34a;color:#4ade80;padding:2px 7px;border-radius:6px;font-size:10.5px;font-weight:700;min-width:44px;text-align:center}
                #octo-min-btn{background:transparent;border:none;color:#9ca3af;font-size:14px;cursor:pointer;padding:0 3px;line-height:1}
                #octo-min-btn:hover{color:#fff}
                #octo-body{padding:9px 11px 11px;display:flex;flex-direction:column;gap:8px}
                .octo-card{background:#1a1f24;border:1px solid #2c333a;border-radius:9px;padding:8px 9px}
                .octo-link999-row{display:flex;align-items:center;justify-content:space-between;gap:6px}
                .octo-link999-title{font-size:9.5px;color:#9ca3af;font-weight:600;letter-spacing:.3px;margin-bottom:2px}
                .octo-link999-val{font-size:10.5px;color:#38bdf8;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all}
                #octo-req-btn{background:#2f363d;color:#9ca3af;border:1px solid #3f4750;border-radius:6px;padding:5px 8px;font-size:10.5px;font-weight:600;cursor:pointer;white-space:nowrap}
                #octo-req-btn:hover{background:#3b434b;color:#fff}
                #octo-ocr-box{background:#0d1d14;border:1px solid #166534;border-radius:9px;padding:8px;display:flex;flex-direction:column;gap:6px}
                .octo-ocr-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
                #octo-ocr-status{color:#4ade80;font-size:10.5px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
                #octo-rescan-btn{background:#0f291c;color:#4ade80;border:1px solid #22c55e;border-radius:6px;padding:3px 7px;font-size:10px;font-weight:600;cursor:pointer;white-space:nowrap}
                #octo-rescan-btn:hover{background:#14532d;color:#fff}
                #octo-links-list{display:flex;flex-direction:column;gap:5px;max-height:105px;overflow-y:auto}
                .octo-link-item{background:#102418;border:1px solid #1e462d;border-radius:6px;padding:5px 7px;display:flex;align-items:center;justify-content:space-between;gap:5px}
                .octo-link-domain{color:#4ade80;font-size:10.5px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
                .octo-link-actions{display:flex;gap:4px;flex-shrink:0}
                .octo-btn-mini{border:1px solid #22c55e;background:#0d2b1d;color:#4ade80;border-radius:5px;padding:3px 5px;font-size:9.5px;font-weight:700;cursor:pointer;white-space:nowrap}
                .octo-btn-mini:hover{background:#16a34a;color:#052e16}
                .octo-btn-gg{border-color:#38bdf8;background:#0c2333;color:#7dd3fc}
                .octo-btn-gg:hover{background:#0284c7;color:#fff}
                #octo-url-input{width:100%;box-sizing:border-box;background:#14171a;border:1px solid #2c333a;border-radius:7px;padding:7px 9px;color:#f3f4f6;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;outline:none}
                #octo-url-input:focus{border-color:#22c55e}
                .octo-main-btns{display:flex;gap:5px}
                #octo-run-btn{flex:1.3;background:#34d058;color:#06210d;border:none;border-radius:7px;padding:7px 6px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap}
                #octo-run-btn:hover{background:#28a745;color:#fff}
                #octo-change-btn{flex:1.1;background:#1e293b;color:#38bdf8;border:1px solid #0284c7;border-radius:7px;padding:7px 6px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap}
                #octo-change-btn:hover{background:#0284c7;color:#fff}
                #octo-stop-btn{flex:.8;background:#2c1414;color:#f87171;border:1px solid #7f1d1d;border-radius:7px;padding:7px 6px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap}
                #octo-stop-btn:hover{background:#450a0a;color:#fecaca}
                #octo-footer{background:#1a1f24;border:1px solid #2c333a;border-radius:7px;padding:6px 8px;display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10.5px}
                #octo-status-left{display:flex;align-items:center;gap:6px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#d1d5db}
                #octo-status-dot{width:7px;height:7px;border-radius:50%;background:#22c55e;flex-shrink:0}
            `);

            const panel = document.createElement('div');
            panel.id = 'octo-panel';
            panel.innerHTML = `
                <div id="octo-header">
                    <div id="octo-brand"><div id="octo-logo">⚡</div><span>OCTO All-in-One</span></div>
                    <div id="octo-header-right">
                        <span id="octo-timer-badge">⏱ --s</span>
                        <button id="octo-min-btn" title="Thu gọn / Mở rộng">_</button>
                    </div>
                </div>
                <div id="octo-body">
                    <div class="octo-card">
                        <div class="octo-link999-row">
                            <div>
                                <div class="octo-link999-title">LINK999 ĐÃ LƯU</div>
                                <div class="octo-link999-val" id="octo-link999-val">Chưa có link999</div>
                            </div>
                            <button id="octo-req-btn">Request</button>
                        </div>
                    </div>
                    <div id="octo-ocr-box">
                        <div class="octo-ocr-head">
                            <span id="octo-ocr-status">&gt; OCR: Đang chuẩn bị...</span>
                            <button id="octo-rescan-btn">↻ Quét lại</button>
                        </div>
                        <div id="octo-links-list"></div>
                    </div>
                    <input id="octo-url-input" type="text" placeholder="https://example.com/" />
                    <div class="octo-main-btns">
                        <button id="octo-run-btn">⚡ Chạy</button>
                        <button id="octo-change-btn">⟳ Đổi NV</button>
                        <button id="octo-stop-btn">■ Dừng</button>
                    </div>
                    <div id="octo-footer">
                        <div id="octo-status-left">
                            <span id="octo-status-dot"></span>
                            <span id="octo-status-text">Sẵn sàng trên layma.net</span>
                        </div>
                    </div>
                </div>
            `;
            document.body.appendChild(panel);

            const header = panel.querySelector('#octo-header');
            let dragging = false, offsetX = 0, offsetY = 0;
            header.addEventListener('mousedown', (e) => {
                if (e.target.id === 'octo-min-btn') return;
                dragging = true;
                offsetX = e.clientX - panel.getBoundingClientRect().left;
                offsetY = e.clientY - panel.getBoundingClientRect().top;
            });
            document.addEventListener('mousemove', (e) => {
                if (!dragging) return;
                panel.style.left = Math.max(0, e.clientX - offsetX) + 'px';
                panel.style.top = Math.max(0, e.clientY - offsetY) + 'px';
                panel.style.right = 'auto';
            });
            document.addEventListener('mouseup', () => { dragging = false; });

            const bodyEl = panel.querySelector('#octo-body');
            const minBtn = panel.querySelector('#octo-min-btn');
            const timerBadge = panel.querySelector('#octo-timer-badge');
            const statusTextEl = panel.querySelector('#octo-status-text');
            const ocrStatusEl = panel.querySelector('#octo-ocr-status');
            const linksListEl = panel.querySelector('#octo-links-list');
            const urlInputEl = panel.querySelector('#octo-url-input');
            const runBtnEl = panel.querySelector('#octo-run-btn');
            const changeBtnEl = panel.querySelector('#octo-change-btn');
            const stopBtnEl = panel.querySelector('#octo-stop-btn');
            const rescanBtnEl = panel.querySelector('#octo-rescan-btn');
            const reqBtnEl = panel.querySelector('#octo-req-btn');
            const link999ValEl = panel.querySelector('#octo-link999-val');

            const saved999 = GM_getValue(STORE_KEYS.LINK999, '');
            if (saved999) link999ValEl.textContent = saved999;

            minBtn.addEventListener('click', () => {
                isMinimized = !isMinimized;
                bodyEl.style.display = isMinimized ? 'none' : 'flex';
            });

            reqBtnEl.addEventListener('click', () => {
                const val = urlInputEl.value.trim();
                if (val) {
                    GM_setValue(STORE_KEYS.LINK999, val);
                    link999ValEl.textContent = val;
                    setStatus('Đã lưu vào LINK999');
                } else setStatus('Chưa có link để lưu');
            });

            function setStatus(text) { statusTextEl.textContent = text; }
            function closeOpenedTab() {
                if (openedTabRef && typeof openedTabRef.close === 'function') {
                    try { openedTabRef.close(); } catch {}
                    openedTabRef = null;
                }
            }
            function stopSession(msg = 'Đã dừng thao tác') {
                GM_setValue(STORE_KEYS.SESSION, { active: false, ts: Date.now() });
                runBtnEl.textContent = '⚡ Chạy';
                timerBadge.textContent = '⏱ --s';
                setStatus(msg);
            }

            function triggerAutoChangeMission() {
                stopSession('Đang đổi nhiệm vụ...');
                closeOpenedTab();
                try { window.focus(); } catch {}
                const doiBtn = document.querySelector('#btn-baoloi');
                if (!doiBtn) { setStatus('Không thấy #btn-baoloi'); return; }
                doiBtn.click();
                setStatus('Đã bấm Đổi NV -> chờ Xác nhận...');
                let attempts = 0;
                const pollConfirm = setInterval(() => {
                    attempts++;
                    const confirmBtn = document.querySelector('#btnXacNhanDoiNhiemVu');
                    if (confirmBtn && (isVisibleElement(confirmBtn) || attempts >= 25)) {
                        clearInterval(pollConfirm);
                        confirmBtn.click();
                        setStatus('Đã xác nhận đổi NV!');
                        setTimeout(scanLinks, 2500);
                    } else if (attempts >= 25) {
                        clearInterval(pollConfirm);
                        setStatus('Không thấy #btnXacNhanDoiNhiemVu');
                    }
                }, 200);
            }

            function startTask(rawUrl, mode) {
                const fullUrl = normalizeUrl(rawUrl);
                if (!fullUrl) { setStatus('Nhập hoặc chọn link hợp lệ'); return; }
                const domain = normalizeDomain(fullUrl);
                urlInputEl.value = fullUrl;
                timerBadge.textContent = '⏱ --s';
                runBtnEl.textContent = '⚡ Chạy...';

                GM_setValue(STORE_KEYS.SESSION, {
                    active: true, mode, targetUrl: fullUrl, targetDomain: domain,
                    openedPostUrl: '', ts: Date.now()
                });

                const openUrl = mode === 'google' ? `https://www.google.com/search?q=${encodeURIComponent(domain)}` : fullUrl;
                setStatus((mode === 'google' ? 'Google: ' : 'Mở: ') + domain);
                openedTabRef = GM_openInTab(openUrl, { active: true, insert: true, setParent: true });
            }

            function renderLinks(entries) {
                linksListEl.innerHTML = '';
                ocrStatusEl.textContent = `> OCR: Xong (${entries.length} link)`;
                if (entries.length === 0) {
                    linksListEl.innerHTML = `<div class="octo-link-item"><span class="octo-link-domain" style="color:#9ca3af;">Không đọc được link</span></div>`;
                    return;
                }
                urlInputEl.value = entries[0][1];
                entries.forEach(([domain, url]) => {
                    const item = document.createElement('div');
                    item.className = 'octo-link-item';
                    const label = document.createElement('span');
                    label.className = 'octo-link-domain';
                    label.title = url;
                    label.textContent = `↗ ${domain}/`;
                    const actions = document.createElement('div');
                    actions.className = 'octo-link-actions';

                    const btnGG = document.createElement('button');
                    btnGG.className = 'octo-btn-mini octo-btn-gg';
                    btnGG.textContent = 'GG';
                    btnGG.addEventListener('click', () => startTask(url, 'google'));

                    const btnDirect = document.createElement('button');
                    btnDirect.className = 'octo-btn-mini';
                    btnDirect.textContent = 'Vào';
                    btnDirect.addEventListener('click', () => startTask(url, 'direct'));

                    actions.append(btnGG, btnDirect);
                    item.append(label, actions);
                    linksListEl.appendChild(item);
                });
            }

            async function scanLinks() {
                if (isScanning) return;
                isScanning = true;
                const found = new Map();
                try {
                    const stepOne = document.querySelector('section.step.step-one') || document.querySelector('.step-one');
                    if (!stepOne) { ocrStatusEl.textContent = '> OCR: Chưa thấy .step-one'; renderLinks([]); return; }
                    stepOne.querySelectorAll('a[href]').forEach(a => {
                        if (!/^https?:\/\//i.test(a.href || '')) return;
                        const domain = normalizeDomain(a.href);
                        if (domain && !isIgnoredDomain(domain) && !found.has(domain)) found.set(domain, a.href);
                    });
                    extractDomainsFromText(stepOne.innerText).forEach(([domain, url]) => {
                        if (!found.has(domain)) found.set(domain, url);
                    });
                    const linkImg = stepOne.querySelector('img#linkWeb, img.url-hint-image');
                    if (linkImg && typeof Tesseract !== 'undefined') {
                        ocrStatusEl.textContent = '> OCR: Đang đọc ảnh...';
                        setStatus('Đang OCR ảnh bước 01...');
                        try {
                            await waitForImage(linkImg);
                            const result = await Tesseract.recognize(preprocessImageForOCR(linkImg), 'eng', {
                                tessedit_char_whitelist: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-/:_'
                            });
                            extractDomainsFromText(result?.data?.text || '').forEach(([domain, url]) => {
                                if (!found.has(domain)) found.set(domain, url);
                            });
                        } catch (err) { setStatus('Lỗi OCR: ' + (err.message || err)); }
                    }
                    const entries = Array.from(found.entries()).slice(0, 10);
                    renderLinks(entries);
                    setStatus(entries.length > 0 ? `Quét được ${entries[0][0]}` : 'Thử bấm Quét lại');
                } finally { isScanning = false; }
            }

            rescanBtnEl.addEventListener('click', scanLinks);
            runBtnEl.addEventListener('click', () => startTask(urlInputEl.value, 'direct'));
            changeBtnEl.addEventListener('click', triggerAutoChangeMission);
            stopBtnEl.addEventListener('click', () => stopSession());

            function applyReturnedCode(code) {
                if (!code) return;
                const input = document.querySelector('#codeInput, input[name="code"][placeholder*="Nhập mã"]');
                if (input) {
                    setNativeInputValue(input, code);
                    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    setStatus(`Đã tự dán ${code} — tích Captcha!`);
                } else setStatus(`Nhận mã ${code} (chưa thấy #codeInput)`);
                const captchaBox = document.querySelector('.captcha-slot, #qcaptcha-checkcode');
                if (captchaBox) highlightElement(captchaBox, '#22c55e');
                timerBadge.textContent = '⏱ 0s';
                runBtnEl.textContent = '⚡ Đã dán!';
                closeOpenedTab();
            }

            GM_addValueChangeListener(STORE_KEYS.CODE_RESULT, (n, o, v, r) => { if (r && v?.code) applyReturnedCode(v.code); });
            GM_addValueChangeListener(STORE_KEYS.CLOSE_SIGNAL, (n, o, v, r) => { if (r && v) closeOpenedTab(); });
            GM_addValueChangeListener(STORE_KEYS.CHANGE_MISSION, (n, o, v, r) => { if (r && v) triggerAutoChangeMission(); });
            GM_addValueChangeListener(STORE_KEYS.SITE_SEC_SIGNAL, (n, o, v, r) => {
                if (r && v && Number.isFinite(v.sec)) timerBadge.textContent = `⏱ ${v.sec}s`;
            });

            setTimeout(scanLinks, 1000);
            return;
        }

        // =====================================================================
        // 2. GOOGLE SEARCH: TỰ MỞ KẾT QUẢ KHỚP
        // =====================================================================
        if (IS_GOOGLE && IS_TOP) {
            const session = GM_getValue(STORE_KEYS.SESSION, null);
            if (!session || !session.active || session.mode !== 'google') return;
            const targetDomain = session.targetDomain;
            let clicked = false;
            const tryOpen = () => {
                if (clicked) return;
                const match = Array.from(document.querySelectorAll('#search a[href], #rso a[href]')).find(a => {
                    const href = a.href || '';
                    return href.startsWith('http') && !href.includes('google.') &&
                        (normalizeDomain(href) === targetDomain || href.toLowerCase().includes(targetDomain));
                });
                if (match) {
                    clicked = true;
                    location.assign(match.href);
                }
            };
            setTimeout(tryOpen, 1200);
            new MutationObserver(tryOpen).observe(document.documentElement, { childList: true, subtree: true });
            return;
        }

        // =====================================================================
        // 3. TRANG NHIỆM VỤ: BẮT CHUẨN GIÂY NÚT LẤY MÃ SAU XXs + AUTO COPY & ĐÓNG
        // =====================================================================
        const session = GM_getValue(STORE_KEYS.SESSION, null);
        if (!session || !session.active) return;

        const currentDomain = normalizeDomain(location.href);
        const targetDomain = session.targetDomain || '';
        const targetRoot = targetDomain.split('.')[0] || '';
        const isTargetContext = !IS_TOP || currentDomain === targetDomain ||
            currentDomain.endsWith('.' + targetDomain) || targetDomain.endsWith('.' + currentDomain) ||
            (targetRoot.length >= 4 && currentDomain.includes(targetRoot));
        if (!isTargetContext) return;

        let barEl = null, secSpanEl = null, statusSpanEl = null, copyBtnEl = null, pinBtnEl = null;
        let currentFoundCode = '', autoCopiedCode = '';
        let pinnedBtn = null, pinnedOrigStyle = '', pinnedOrigParent = null, pinnedOrigNext = null;
        let userUnpinned = false, lastSentSec = -1;

        function findGetCodeButton() {
            const candidates = queryAllDeep('button, a, div[role="button"], span, div')
                .filter(e => !e.closest('#octo-mission-bar') && e.children.length <= 2)
                .filter(e => {
                    if (!isVisibleElement(e)) return false;
                    const txt = normalizeText(e.textContent).toUpperCase();
                    // Không bấm nhầm nút đang đếm ngược kiểu "LẤY MÃ SAU 21S"
                    if (/(?:SAU|ĐỢI|CHỜ)\s*\d+/i.test(txt) || /\d+\s*(?:S|GIÂY)/i.test(txt)) return false;
                    if (!(txt === 'LẤY MÃ' || (txt.includes('LẤY MÃ') && txt.length <= 14))) return false;
                    const r = e.getBoundingClientRect();
                    return r.width >= 30 && r.width <= 420 && r.height >= 16 && r.height <= 120;
                });

            if (candidates.length === 0) return null;
            const el = candidates[0];
            const clickable = el.closest('button, a, div[role="button"]');
            let target = el;
            if (clickable) {
                const cr = clickable.getBoundingClientRect();
                if (cr.width <= 420 && cr.height <= 120) target = clickable;
            }
            return { el, target };
        }

        // Bắt đúng giây từ nút "LẤY MÃ SAU 21s" / "Vui lòng đợi 32" — KHÔNG đọc nhầm văn bản bài viết
        function findCountdownSecondsOnPage() {
            // 1. Ưu tiên nút đã kéo lên góc phải
            if (pinnedBtn && pinnedBtn.isConnected) {
                const s = extractCountdownSeconds(pinnedBtn.innerText || pinnedBtn.textContent, true);
                if (s !== null) return s;
            }

            const els = queryAllDeep('button, a, div[role="button"], span, div')
                .filter(e => !e.closest('#octo-mission-bar') && !e.closest('p, li, td, th, h1, h2, h3, h4, h5, h6') && e.children.length <= 3);

            let fallbackSec = null;

            for (const el of els) {
                if (!isVisibleElement(el)) continue;
                const r = el.getBoundingClientRect();
                if (r.width < 24 || r.width > 420 || r.height < 14 || r.height > 120) continue;

                const txt = normalizeText(el.innerText || el.textContent);
                if (!txt || txt.length > 42) continue;

                // Ưu tiên cao nhất: đúng mẫu "LẤY MÃ SAU 21s" hoặc "Vui lòng đợi 32"
                if (/lấy\s*mã\s*sau\D{0,8}\d+/i.test(txt) || /vui\s*lòng\s*(?:đợi|chờ)\D{0,10}\d+/i.test(txt)) {
                    const s = extractCountdownSeconds(txt, false);
                    if (s !== null) return s;
                }

                // Dự phòng: chỉ lấy từ thẻ button / a / role="button" có chữ đợi/chờ/wait
                const isBtnLike = el.matches('button, a, [role="button"]') || Boolean(el.closest('button, a, [role="button"]'));
                if (fallbackSec === null && isBtnLike && /(?:đợi|chờ|wait|giây|\ds\b)/i.test(txt)) {
                    const s = extractCountdownSeconds(txt, false);
                    if (s !== null) fallbackSec = s;
                }
            }
            return fallbackSec;
        }

        function fireGetCodeClickLocal() {
            const found = findGetCodeButton();
            if (!found) return false;
            const skipScroll = found.target === pinnedBtn;
            dispatchTrustedLikeClick(found.target, skipScroll);
            try { found.target.click(); } catch {}
            if (found.target !== found.el) {
                setTimeout(() => {
                    dispatchTrustedLikeClick(found.el, skipScroll);
                    try { found.el.click(); } catch {}
                }, 80);
            }
            return true;
        }

        function applyPinnedStyles(el) {
            const styles = {
                position: 'fixed',
                top: '56px',
                right: '12px',
                left: 'auto',
                bottom: 'auto',
                margin: '0',
                transform: 'none',
                'z-index': '2147483646',
                width: 'auto',
                'max-width': '260px',
                visibility: 'visible',
                opacity: '1',
                'pointer-events': 'auto',
                'box-shadow': '0 0 18px #f97316',
                outline: '2px solid #f97316',
                cursor: 'pointer'
            };
            Object.entries(styles).forEach(([k, v]) => el.style.setProperty(k, v, 'important'));
        }

        function isPinnedVisibleInCorner(el) {
            const r = el.getBoundingClientRect();
            return (
                r.width >= 24 && r.height >= 16 &&
                r.top >= 0 && r.top <= 160 &&
                r.right >= 24 && r.right <= window.innerWidth + 12
            );
        }

        function unpinRealGetCodeButton() {
            if (!pinnedBtn) return;
            try {
                if (pinnedOrigStyle) pinnedBtn.setAttribute('style', pinnedOrigStyle);
                else pinnedBtn.removeAttribute('style');
                if (pinnedOrigParent && pinnedBtn.parentNode !== pinnedOrigParent) {
                    if (pinnedOrigNext && pinnedOrigNext.parentNode === pinnedOrigParent) {
                        pinnedOrigParent.insertBefore(pinnedBtn, pinnedOrigNext);
                    } else {
                        pinnedOrigParent.appendChild(pinnedBtn);
                    }
                }
            } catch {}
            pinnedBtn = null;
            pinnedOrigStyle = '';
            pinnedOrigParent = null;
            pinnedOrigNext = null;
            if (pinBtnEl) pinBtnEl.textContent = '📌';
        }

        function pinRealGetCodeButton(silent = false) {
            if (!IS_TOP) return false;
            if (pinnedBtn && pinnedBtn.isConnected) {
                if (!isPinnedVisibleInCorner(pinnedBtn)) {
                    unpinRealGetCodeButton();
                    userUnpinned = true;
                    return false;
                }
                return true;
            }

            const found = findGetCodeButton();
            if (!found) {
                if (!silent) setBadge('Chưa thấy nút LẤY MÃ để kéo', '#f87171');
                return false;
            }

            const target = found.target;
            pinnedBtn = target;
            pinnedOrigStyle = target.getAttribute('style') || '';
            pinnedOrigParent = target.parentNode;
            pinnedOrigNext = target.nextSibling;

            applyPinnedStyles(target);

            if (!isPinnedVisibleInCorner(target) && target.getRootNode() === document && document.body) {
                document.body.appendChild(target);
                applyPinnedStyles(target);
            }

            if (!isPinnedVisibleInCorner(target)) {
                unpinRealGetCodeButton();
                userUnpinned = true;
                if (!silent) setBadge('Web khóa nút — giữ nguyên vị trí gốc', '#facc15');
                return false;
            }

            if (pinBtnEl) pinBtnEl.textContent = '📍';
            if (!silent) setBadge('Đã kéo nút LẤY MÃ lên góc phải!', '#fb923c');
            return true;
        }

        function togglePinRealGetCodeButton() {
            if (!IS_TOP) return;
            if (pinnedBtn) {
                userUnpinned = true;
                unpinRealGetCodeButton();
                setBadge('Đã trả nút LẤY MÃ về chỗ cũ', '#4ade80');
            } else {
                userUnpinned = false;
                pinRealGetCodeButton(false);
            }
        }

        function completeAndCloseWithCode(code) {
            if (!code) return;
            currentFoundCode = code;
            try { GM_setClipboard(code, 'text'); } catch { navigator.clipboard?.writeText(code).catch(() => {}); }
            GM_setValue(STORE_KEYS.CODE_RESULT, { code, ts: Date.now() });
            GM_setValue(STORE_KEYS.CLOSE_SIGNAL, Date.now());
            GM_setValue(STORE_KEYS.SESSION, { active: false, ts: Date.now() });

            if (IS_TOP) {
                setBadge(`Tự copy ${code} & đóng...`, '#fb923c');
                updateSecBadge(0);
                if (copyBtnEl) {
                    copyBtnEl.textContent = `📋 ${code} (Đóng)`;
                    copyBtnEl.style.display = 'inline-block';
                }
                setTimeout(() => { try { window.close(); } catch {} }, 180);
            }
        }

        function ensureMissionBar() {
            if (!IS_TOP || barEl) return;
            GM_addStyle(`
                #octo-mission-bar{position:fixed;top:12px;right:12px;z-index:2147483647;display:flex;align-items:center;gap:6px;background:rgba(20,23,26,.94);color:#4ade80;border:1.5px solid #4ade80;border-radius:10px;padding:6px 10px;font-size:12px;font-weight:700;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;box-shadow:0 6px 20px rgba(0,0,0,.45);max-width:92vw}
                #octo-bar-sec{background:#0d2b1d;color:#facc15;border:1px solid #16a34a;border-radius:6px;padding:2px 7px;font-size:11.5px;font-weight:800;white-space:nowrap}
                #octo-mission-text{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px;cursor:pointer;padding:2px 4px;border-radius:5px}
                #octo-mission-text:hover{background:rgba(74,222,128,.16)}
                #octo-bar-copy-btn{display:none;background:#f97316;color:#fff;border:1px solid #ffedd5;border-radius:7px;padding:4px 9px;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap}
                #octo-bar-copy-btn:hover{background:#ea580c}
                #octo-bar-pin-btn{background:#292524;color:#fb923c;border:1px solid #f97316;border-radius:7px;padding:4px 7px;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap}
                #octo-bar-pin-btn:hover{background:#f97316;color:#fff}
                #octo-bar-change-btn{background:#1e293b;color:#38bdf8;border:1px solid #0284c7;border-radius:7px;padding:4px 8px;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap}
                #octo-bar-change-btn:hover{background:#0284c7;color:#fff}
            `);
            barEl = document.createElement('div');
            barEl.id = 'octo-mission-bar';
            barEl.innerHTML = `
                <span id="octo-bar-sec">⏱ --s</span>
                <span id="octo-mission-text" title="Bấm vào đây để nối dây bấm nút LẤY MÃ">OCTO: Đang tìm nút LẤY MÃ...</span>
                <button id="octo-bar-copy-btn" type="button"></button>
                <button id="octo-bar-pin-btn" type="button" title="Kéo / Trả nút LẤY MÃ thật">📌</button>
                <button id="octo-bar-change-btn" type="button" title="Quay về layma.net và đổi nhiệm vụ">⟳ Đổi NV</button>
            `;
            (document.documentElement || document.body).appendChild(barEl);

            secSpanEl = barEl.querySelector('#octo-bar-sec');
            statusSpanEl = barEl.querySelector('#octo-mission-text');
            copyBtnEl = barEl.querySelector('#octo-bar-copy-btn');
            pinBtnEl = barEl.querySelector('#octo-bar-pin-btn');

            statusSpanEl.addEventListener('click', () => {
                const hitLocal = fireGetCodeClickLocal();
                GM_setValue(STORE_KEYS.CLICK_GETCODE_SIGNAL, Date.now());
                setBadge(hitLocal ? 'Đã nối dây -> bấm LẤY MÃ!' : 'Đã gửi lệnh bấm LẤY MÃ...', '#facc15');
            });

            pinBtnEl.addEventListener('click', togglePinRealGetCodeButton);

            barEl.querySelector('#octo-bar-change-btn').addEventListener('click', () => {
                setBadge('Đang về layma đổi NV...', '#38bdf8');
                GM_setValue(STORE_KEYS.SESSION, { active: false, ts: Date.now() });
                GM_setValue(STORE_KEYS.CHANGE_MISSION, Date.now());
                GM_setValue(STORE_KEYS.CLOSE_SIGNAL, Date.now());
                setTimeout(() => window.close(), 180);
            });

            copyBtnEl.addEventListener('click', () => {
                if (currentFoundCode) completeAndCloseWithCode(currentFoundCode);
            });
        }

        function updateSecBadge(sec) {
            if (!IS_TOP) return;
            ensureMissionBar();
            if (secSpanEl) secSpanEl.textContent = Number.isFinite(sec) ? `⏱ ${sec}s` : '⏱ --s';
        }

        function reportSiteSeconds(sec) {
            if (!Number.isFinite(sec)) return;
            if (IS_TOP) updateSecBadge(sec);
            if (sec !== lastSentSec) {
                lastSentSec = sec;
                GM_setValue(STORE_KEYS.SITE_SEC_SIGNAL, { sec, ts: Date.now() });
            }
        }

        function setBadge(text, color = '#4ade80') {
            if (!IS_TOP) return;
            ensureMissionBar();
            if (statusSpanEl) { statusSpanEl.style.color = color; statusSpanEl.textContent = `OCTO: ${text}`; }
            if (barEl) barEl.style.borderColor = color;
        }

        if (!IS_TOP) {
            GM_addValueChangeListener(STORE_KEYS.CLICK_GETCODE_SIGNAL, (n, o, v) => {
                if (v) fireGetCodeClickLocal();
            });
        }

        if (IS_TOP) {
            GM_addValueChangeListener(STORE_KEYS.SITE_SEC_SIGNAL, (n, o, v) => {
                if (v && Number.isFinite(v.sec)) updateSecBadge(v.sec);
            });
        }

        let isNavigatingToPost = false;
        function navigateToRandomPost() {
            if (!IS_TOP || isNavigatingToPost) return;
            const liveSession = GM_getValue(STORE_KEYS.SESSION, session) || session;
            if (!liveSession.active || liveSession.openedPostUrl) return;

            const nextUrl = pickRandomInternalUrl();
            if (!nextUrl) {
                setBadge('Không thấy link a/* hợp lệ', '#f87171');
                return;
            }
            isNavigatingToPost = true;
            GM_setValue(STORE_KEYS.SESSION, { ...liveSession, openedPostUrl: nextUrl });
            setBadge('Chuyển sang bài viết mới...', '#a855f7');
            location.assign(nextUrl);
        }

        if (IS_TOP) {
            GM_addValueChangeListener(STORE_KEYS.OPEN_POST_SIGNAL, (n, o, v) => {
                if (v) navigateToRandomPost();
            });
        }

        let lastGetCodeAt = 0, lastTapAt = 0, lastScrollAt = 0, lastPostSignalAt = 0;
        let didPostLoadScroll = false, clickedVerifySubmit = false;

        function hasRandomPostPrompt(msgLower) {
            if (RANDOM_POST_TRIGGERS.some(t => msgLower.includes(t))) return true;
            const bodyText = normalizeText(document.body?.innerText || '').toLowerCase();
            return RANDOM_POST_TRIGGERS.some(t => bodyText.includes(t));
        }

        function runMissionTick() {
            const now = Date.now();
            const liveSession = GM_getValue(STORE_KEYS.SESSION, session) || session;

            if (pinnedBtn && !pinnedBtn.isConnected) {
                pinnedBtn = null;
                pinnedOrigStyle = '';
                pinnedOrigParent = null;
                pinnedOrigNext = null;
                if (pinBtnEl) pinBtnEl.textContent = '📌';
            }

            if (IS_TOP && !pinnedBtn && !userUnpinned) {
                pinRealGetCodeButton(true);
            }

            if (IS_TOP && liveSession.openedPostUrl && !didPostLoadScroll) {
                didPostLoadScroll = true;
                setBadge('Đã vào bài -> kéo xuống cuối...', '#38bdf8');
                setTimeout(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }), 900);
            }

            const msgEl = queryAllDeep('#message')[0] || document.querySelector('#message');
            const msgText = normalizeText(msgEl?.innerText || msgEl?.textContent || '');
            const msgLower = msgText.toLowerCase();

            // Đọc đúng giây từ nút "LẤY MÃ SAU XXs" / "Vui lòng đợi XX" trước, rồi mới tới #message
            let siteSec = findCountdownSecondsOnPage();
            if (siteSec === null && msgText) siteSec = extractCountdownSeconds(msgText, false);
            if (siteSec !== null) reportSiteSeconds(siteSec);

            // Kiểm tra mã ở cả #message và nút đã kéo
            const pinnedText = (pinnedBtn && pinnedBtn.isConnected) ? normalizeText(pinnedBtn.innerText || pinnedBtn.textContent) : '';
            const codeMatch = (msgText + ' ' + pinnedText).match(/Mã\s*Code\s*:\s*([A-Za-z0-9]+)/i);
            if (codeMatch && codeMatch[1]) {
                const code = codeMatch[1].trim();
                if (autoCopiedCode !== code) {
                    autoCopiedCode = code;
                    completeAndCloseWithCode(code);
                }
                return;
            }

            // 0. Thấy thông báo nhấn bài viết bất kỳ -> chuyển thẳng URL a/*
            if (!liveSession.openedPostUrl && now - lastPostSignalAt > 4000 && hasRandomPostPrompt(msgLower)) {
                lastPostSignalAt = now;
                if (IS_TOP) navigateToRandomPost();
                else GM_setValue(STORE_KEYS.OPEN_POST_SIGNAL, now);
                return;
            }

            // 1. Chưa thấy #message
            if (!msgEl || !msgText) {
                if (siteSec !== null) {
                    setBadge(`Lấy mã sau ${siteSec}s...`, '#facc15');
                    return;
                }
                if (now - lastGetCodeAt >= 2800) {
                    const hit = fireGetCodeClickLocal();
                    if (hit) {
                        lastGetCodeAt = now;
                        setBadge(pinnedBtn ? 'Đã kéo & bấm LẤY MÃ...' : 'Đang bấm LẤY MÃ...', '#4ade80');
                    } else {
                        setBadge('Đang tìm nút LẤY MÃ...', '#4ade80');
                    }
                }
                return;
            }

            // 2. Xử lý #message
            if (msgLower.includes('chạm vào màn hình để lấy mã')) {
                setBadge('Giả lập chạm màn hình...', '#facc15');
                if (now - lastTapAt > 1800) { lastTapAt = now; dispatchTrustedLikeTap(); }
            } else if (msgLower.includes('cuộn xuống') || msgLower.includes('kéo xuống dưới cùng')) {
                setBadge('Đang cuộn xuống cuối...', '#38bdf8');
                if (now - lastScrollAt > 1500) {
                    lastScrollAt = now;
                    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
                }
            } else if (msgLower.includes('cuộn lên')) {
                setBadge('Đang cuộn lên đầu...', '#38bdf8');
                if (now - lastScrollAt > 1500) {
                    lastScrollAt = now;
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                }
            } else {
                setBadge(msgText.slice(0, 36), '#4ade80');
            }

            // 3. Thấy "Đã xác minh" -> bấm "Xác thực và lấy mã"
            const verifiedLabel = queryAllDeep('span.label').find(el => normalizeText(el.textContent) === 'Đã xác minh');
            if (verifiedLabel && !clickedVerifySubmit) {
                const submitBtn = queryAllDeep('button').find(b =>
                    normalizeText(b.textContent).toLowerCase().includes('xác thực và lấy mã') && isVisibleElement(b)
                );
                if (submitBtn) {
                    clickedVerifySubmit = true;
                    setBadge('Bấm Xác thực và lấy mã...', '#22c55e');
                    dispatchTrustedLikeClick(submitBtn);
                }
            }
        }

        ensureMissionBar();
        setBadge('Đang tìm & auto kéo nút LẤY MÃ...');
        setInterval(runMissionTick, 500);
        runMissionTick();
    });
})();
