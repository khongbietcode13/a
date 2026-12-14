// ==UserScript==
// @name         Octo All-in-One v16.10 (Strict Article Link Only + Smooth Tab Bounce + Auto Link Goc + OCR)
// @namespace    http://tampermonkey.net/
// @version      16.10
// @description  Gộp 3 trong 1: Chỉ mở đúng link trang-nguon/* (chặn quảng cáo/popunder), tự nhảy tab khi khựng, tự bấm Link Gốc và quét OCR
// @author       You
// @match        *://*/*
// @require      https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_openInTab
// @grant        GM_setClipboard
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @grant        window.close
// @connect      linkhuongdan.online
// @connect      *.linkhuongdan.online
// @connect      *
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';

    if (window.top !== window.self) return;

    const currentUrl = window.location.href;
    const currentHost = window.location.hostname.toLowerCase();
    const isInstructionSite = currentHost.includes('linkhuongdan');
    const isLink999Site = /(^|\.)link999\.(win|app)$/i.test(currentHost);
    const WORKER_TAB_NAME = 'OCTO_BG_WORKER_V14';
    const MAIN_TAB_NAME = 'OCTO_LHD_MAIN_V16';

    // =========================================================================
    // PHẦN A: XỬ LÝ TẠI TRANG LINK999 (FINISHFINISH/* + LƯU LINK + LINK GỐC)
    // =========================================================================
    if (isLink999Site) {
        const isFinishPage = /\/finish/i.test(window.location.pathname);

        if (isFinishPage) {
            GM_setValue('octo_v14_running', false);
            GM_setValue('octo_close_worker_signal', Date.now());

            // Nếu finishfinish/* đang mở trong tab ngầm -> bật sang tab foreground active và đóng tab ngầm
            if (window.name === WORKER_TAB_NAME) {
                window.name = '';
                GM_openInTab(currentUrl, {
                    active: true,
                    insert: true
                });
                setTimeout(() => {
                    window.close();
                }, 150);
                return;
            }
            try { window.focus(); } catch (e) {}
        } else if (/^https?:\/\/(www\.)?link999\.(app|win)\/.+/i.test(currentUrl)) {
            GM_setValue('saved_link999', currentUrl);
            GM_setValue('last_active_time', Date.now());
        }

        let isClicked = false;

        function triggerCloseLinkHuongDan() {
            GM_setValue('close_linkhuongdan_signal', Date.now());
        }

        function isElementVisible(el) {
            if (!el) return false;
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
            const rects = el.getClientRects();
            return rects && rects.length > 0 && rects[0].width > 0 && rects[0].height > 0;
        }

        function autoClickLinkGoc() {
            if (isClicked) return;

            const links = document.querySelectorAll('#link-view a.btn.btn-primary, a.btn.btn-primary, a, button');
            for (const el of links) {
                const text = (el.textContent || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
                if (!text.includes('link gốc')) continue;

                const anchor = el.tagName === 'A' ? el : el.closest('a');
                const href = anchor ? (anchor.getAttribute('href') || '') : '';
                if (anchor && (!href || href === '#' || href.startsWith('javascript:'))) continue;

                if (isElementVisible(el)) {
                    isClicked = true;
                    triggerCloseLinkHuongDan();

                    setTimeout(() => {
                        try { el.click(); } catch (e) {}

                        setTimeout(() => {
                            if (anchor && anchor.href && window.location.href.includes('link999')) {
                                window.location.href = anchor.href;
                            }
                        }, 500);
                    }, 150);
                    return;
                }
            }
        }

        const startLink999Watcher = () => {
            autoClickLinkGoc();
            setInterval(autoClickLinkGoc, 200);
            if (document.body) {
                const observer = new MutationObserver(autoClickLinkGoc);
                observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
            }
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', startLink999Watcher, { once: true });
        } else {
            startLink999Watcher();
        }
        return;
    }

    const lastActive = GM_getValue('last_active_time', 0);
    if (lastActive && Date.now() - lastActive > 1000 * 60 * 60 * 6) {
        GM_deleteValue('saved_link999');
    }

    // =========================================================================
    // PHẦN B: NHỊP TIM LINKHUONGDAN & TÍN HIỆU DỪNG / ĐÓNG TAB TỨC THÌ
    // =========================================================================
    const HEARTBEAT_KEY = 'octo_lhd_heartbeat';
    const HEARTBEAT_TIMEOUT = 6000;

    function isLinkHuongDanAlive() {
        const lastBeat = GM_getValue(HEARTBEAT_KEY, 0);
        return (Date.now() - lastBeat) <= HEARTBEAT_TIMEOUT;
    }

    if (isInstructionSite) {
        window.name = MAIN_TAB_NAME;

        GM_setValue('octo_v14_running', false);
        GM_setValue(HEARTBEAT_KEY, Date.now());

        const initCloseSignal = GM_getValue('close_linkhuongdan_signal', 0);
        let isClosingLHD = false;

        const triggerInstantStop = () => {
            GM_setValue('octo_v14_running', false);
            GM_setValue(HEARTBEAT_KEY, 0);
        };

        const forceCloseInstructionTab = () => {
            if (isClosingLHD) return;
            isClosingLHD = true;
            triggerInstantStop();

            try { window.close(); } catch (e) {}
            try {
                const w = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
                w.open('', '_self');
                w.close();
            } catch (e) {}

            setTimeout(() => {
                if (!window.closed) {
                    window.location.replace('about:blank');
                }
            }, 250);
        };

        window.addEventListener('beforeunload', triggerInstantStop);
        window.addEventListener('pagehide', triggerInstantStop);

        GM_addValueChangeListener('close_linkhuongdan_signal', function (name, oldVal, newVal) {
            if (newVal && newVal > initCloseSignal) {
                forceCloseInstructionTab();
            }
        });

        setInterval(() => {
            const latestSignal = GM_getValue('close_linkhuongdan_signal', 0);
            if (latestSignal > initCloseSignal) {
                forceCloseInstructionTab();
            }
        }, 400);

        try {
            const hbBlob = new Blob([`setInterval(() => postMessage(1), 1200);`], { type: 'application/javascript' });
            const hbWorker = new Worker(URL.createObjectURL(hbBlob));
            hbWorker.onmessage = () => {
                GM_setValue(HEARTBEAT_KEY, Date.now());
            };
        } catch (e) {
            setInterval(() => GM_setValue(HEARTBEAT_KEY, Date.now()), 1200);
        }
    }

    // =========================================================================
    // PHẦN C: NHẬN DIỆN TAB CHẠY NGẦM QUA MỌI LẦN REDIRECT (abc1.com -> abc2.com)
    // =========================================================================
    function detectAndClaimWorkerTab() {
        if (isInstructionSite) return false;
        if (!GM_getValue('octo_v14_running', false) || !isLinkHuongDanAlive()) return false;

        const isGoogleEntry = currentHost.includes('google.') && window.location.hash.includes('octo_bg');
        const hasWorkerName = (window.name === WORKER_TAB_NAME);

        let allowedHosts = GM_getValue('octo_v14_allowed_hosts', []);
        if (!Array.isArray(allowedHosts)) allowedHosts = [];

        let refHost = '';
        try {
            if (document.referrer) {
                refHost = new URL(document.referrer).hostname.toLowerCase();
            }
        } catch (e) {}

        const isHostAllowed = allowedHosts.some(h => h && (currentHost === h || currentHost.endsWith('.' + h) || currentHost.includes(h)));
        const isRefAllowed = refHost && allowedHosts.some(h => h && (refHost === h || refHost.endsWith('.' + h) || refHost.includes(h)));

        const launchTime = GM_getValue('octo_v14_launch_time', 0);
        const lastHopTime = GM_getValue('octo_v14_hop_time', 0);
        const lastWorkerPing = GM_getValue('octo_v14_worker_ping', 0);

        const isFreshLaunch = (Date.now() - launchTime < 20000) && (Date.now() - lastWorkerPing > 1000);
        const isDomainHop = (lastHopTime > 0) && (Date.now() - lastHopTime < 15000);

        if (isGoogleEntry || hasWorkerName || isHostAllowed || isRefAllowed || isFreshLaunch || isDomainHop) {
            window.name = WORKER_TAB_NAME;
            if (!currentHost.includes('google.') && !allowedHosts.includes(currentHost)) {
                allowedHosts.push(currentHost);
                GM_setValue('octo_v14_allowed_hosts', allowedHosts);
            }
            GM_setValue('octo_v14_worker_ping', Date.now());
            GM_setValue('octo_v14_hop_time', 0);

            window.addEventListener('pagehide', () => {
                if (GM_getValue('octo_v14_running', false)) {
                    GM_setValue('octo_v14_hop_time', Date.now());
                }
            });

            return true;
        }

        return false;
    }

    const isWorkerTab = detectAndClaimWorkerTab();

    if (!isInstructionSite && !isWorkerTab) {
        return;
    }

    function reportStatus(msg) {
        GM_setValue('octo_v14_status', {
            text: msg,
            time: Date.now()
        });
    }

    // =========================================================================
    // PHẦN D: CẦU NỐI GOOGLE SEARCH ẨN (MÔ PHỎNG VỪA SEARCH RỒI CLICK VÀO TRANG)
    // =========================================================================
    if (isWorkerTab && currentHost.includes('google.')) {
        if (!isLinkHuongDanAlive() || !GM_getValue('octo_v14_running', false)) {
            window.close();
            return;
        }

        const targetUrl = GM_getValue('octo_v14_url', '');
        reportStatus('Đang mô phỏng tìm kiếm Google & click vào trang...');

        const jumpToTarget = () => {
            if (!targetUrl || !isLinkHuongDanAlive() || !GM_getValue('octo_v14_running', false)) {
                window.close();
                return;
            }
            window.name = WORKER_TAB_NAME;
            GM_setValue('octo_v14_worker_ping', Date.now());
            GM_setValue('octo_v14_hop_time', Date.now());

            const a = document.createElement('a');
            a.href = targetUrl;
            a.rel = 'opener';
            a.referrerPolicy = 'unsafe-url';
            a.textContent = targetUrl;
            a.style.cssText = 'position:fixed;top:10px;left:10px;z-index:999999;opacity:0.01;';
            (document.body || document.documentElement).appendChild(a);
            a.click();

            setTimeout(() => {
                if (window.location.hostname.includes('google.') && isLinkHuongDanAlive() && GM_getValue('octo_v14_running', false)) {
                    GM_setValue('octo_v14_hop_time', Date.now());
                    window.location.href = targetUrl;
                }
            }, 900);
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => setTimeout(jumpToTarget, 300));
        } else {
            setTimeout(jumpToTarget, 300);
        }
        return;
    }

    // =========================================================================
    // PHẦN E: LUỒNG XỬ LÝ TẠI TRANG ĐÍCH (CHỈ MỞ ĐÚNG LINK TRANG-NGUON/*)
    // =========================================================================
    if (isWorkerTab) {
        reportStatus(`Đang xử lý tại (${currentHost})...`);

        const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

        try {
            for (const obj of [win.Document.prototype, win.document]) {
                try {
                    win.Object.defineProperty(obj, 'visibilityState', {
                        get: () => 'visible',
                        configurable: true
                    });
                    win.Object.defineProperty(obj, 'hidden', {
                        get: () => false,
                        configurable: true
                    });
                } catch (e) {}
            }
            win.document.hasFocus = () => true;
        } catch (e) {}

        const blockHiddenEvents = (e) => {
            if (e.type === 'visibilitychange' && !document.hidden) return;
            e.stopImmediatePropagation();
        };
        ['visibilitychange', 'webkitvisibilitychange', 'blur', 'freeze'].forEach(evt => {
            window.addEventListener(evt, blockHiddenEvents, true);
            document.addEventListener(evt, blockHiddenEvents, true);
        });

        let keepAliveAudioCtx = null;
        function ensureAntiThrottleAudio() {
            if (keepAliveAudioCtx) return;
            try {
                const AudioCtx = win.AudioContext || win.webkitAudioContext;
                if (!AudioCtx) return;
                const ctx = new AudioCtx();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                gain.gain.value = 0.00001;
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start();
                if (ctx.state === 'suspended') ctx.resume();
                keepAliveAudioCtx = ctx;
            } catch (e) {}
        }

        let isActionLocked = false;
        let isFinished = false;
        let lastReported = '';
        let mouseAngle = 0;
        let lastCountdownText = '';
        let lastCountdownChangeAt = Date.now();
        let isBouncingTab = false;
        let bounceCooldownUntil = 0;
        const visitedPaths = new Set([window.location.pathname.replace(/\/+$/, '')]);

        function randomBetween(min, max) {
            return Math.floor(Math.random() * (max - min + 1)) + min;
        }

        function reportStepStatus(msg) {
            if (msg === lastReported) return;
            lastReported = msg;
            reportStatus(msg);
        }

        function queryAllDeep(selector, root = document) {
            let results = Array.from(root.querySelectorAll(selector));
            for (const el of root.querySelectorAll('*')) {
                if (el.shadowRoot) {
                    results = results.concat(queryAllDeep(selector, el.shadowRoot));
                }
            }
            return results;
        }

        GM_addValueChangeListener('octo_close_worker_signal', (name, oldVal, newVal, remote) => {
            if (remote && newVal) {
                isFinished = true;
                GM_setValue('octo_v14_running', false);
                window.name = '';
                cleanupWorker();
                window.close();
            }
        });

        function returnFocusToMainTab() {
            try {
                const mainWin = window.open('', MAIN_TAB_NAME);
                if (mainWin) {
                    try {
                        if (mainWin.location && mainWin.location.href === 'about:blank') {
                            mainWin.close();
                            return;
                        }
                    } catch (crossOriginOk) {}
                    mainWin.focus();
                }
            } catch (e) {}
        }

        function bounceToWorkerAndReturn(targetEl, stalledText) {
            if (isBouncingTab || Date.now() < bounceCooldownUntil) return;
            isBouncingTab = true;
            bounceCooldownUntil = Date.now() + 5000;

            simulateAutoActiveMouse(targetEl, true);
            GM_setValue('octo_stall_bounce', { time: Date.now() });
            try { window.focus(); } catch (e) {}

            const bounceStartedAt = Date.now();
            const waitTickAndReturn = () => {
                if (isFinished || !GM_getValue('octo_v14_running', false)) {
                    isBouncingTab = false;
                    return;
                }

                simulateAutoActiveMouse(targetEl, false);
                const elapsed = Date.now() - bounceStartedAt;
                const currentSpan = queryAllDeep('span.octo-button-text')[0];
                const nowText = currentSpan ? currentSpan.textContent.trim() : '';

                if ((nowText && nowText !== stalledText && elapsed >= 600) || elapsed >= 2200) {
                    bgDelay(() => {
                        returnFocusToMainTab();
                        isBouncingTab = false;
                    }, 350);
                } else {
                    bgDelay(waitTickAndReturn, 300);
                }
            };

            bgDelay(waitTickAndReturn, 500);
        }

        function simulateAutoActiveMouse(targetEl = null, forceWakeUp = false) {
            try {
                ensureAntiThrottleAudio();
                mouseAngle += 0.65;

                const vw = Math.max(window.innerWidth || 1280, 800);
                const vh = Math.max(window.innerHeight || 720, 600);

                let clientX = Math.round(vw * 0.5 + Math.cos(mouseAngle) * 180);
                let clientY = Math.round(vh * 0.5 + Math.sin(mouseAngle) * 140);

                let hoverTarget = document.elementFromPoint(clientX, clientY) || document.body || document.documentElement;

                if (targetEl) {
                    const rect = targetEl.getBoundingClientRect();
                    if (rect.width > 0 && rect.height > 0) {
                        clientX = Math.round(rect.left + rect.width / 2 + Math.cos(mouseAngle) * 12);
                        clientY = Math.round(rect.top + rect.height / 2 + Math.sin(mouseAngle) * 6);
                        hoverTarget = targetEl;
                    }
                }

                const moveOpts = {
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                    view: window,
                    clientX: clientX,
                    clientY: clientY,
                    screenX: clientX + 100,
                    screenY: clientY + 100,
                    movementX: Math.round(Math.cos(mouseAngle) * 8),
                    movementY: Math.round(Math.sin(mouseAngle) * 8)
                };

                if (hoverTarget) {
                    hoverTarget.dispatchEvent(new PointerEvent('pointerover', { ...moveOpts, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
                    hoverTarget.dispatchEvent(new PointerEvent('pointermove', { ...moveOpts, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
                    hoverTarget.dispatchEvent(new MouseEvent('mouseover', moveOpts));
                    hoverTarget.dispatchEvent(new MouseEvent('mousemove', moveOpts));
                }

                document.dispatchEvent(new MouseEvent('mousemove', moveOpts));
                window.dispatchEvent(new MouseEvent('mousemove', moveOpts));
                window.dispatchEvent(new Event('focus'));
                document.dispatchEvent(new Event('focus'));

                if (forceWakeUp) {
                    window.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 30 }));
                    window.scrollBy(0, 6);
                    window.scrollBy(0, -6);
                    window.dispatchEvent(new Event('scroll'));
                    document.dispatchEvent(new Event('visibilitychange'));
                }
            } catch (e) {}
        }

        function simulateHumanButtonClick(el, onComplete) {
            if (!el) return;
            window.name = WORKER_TAB_NAME;

            const rect = el.getBoundingClientRect();
            const clientX = rect.width > 0 ? Math.round(rect.left + rect.width * (0.35 + Math.random() * 0.3)) : 200;
            const clientY = rect.height > 0 ? Math.round(rect.top + rect.height * (0.35 + Math.random() * 0.3)) : 500;

            const baseOpts = {
                bubbles: true,
                cancelable: true,
                composed: true,
                view: window,
                clientX: clientX,
                clientY: clientY,
                screenX: clientX + 80,
                screenY: clientY + 90,
                button: 0,
                buttons: 1
            };

            try {
                el.dispatchEvent(new PointerEvent('pointerover', { ...baseOpts, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
                el.dispatchEvent(new MouseEvent('mouseover', { ...baseOpts, buttons: 0 }));
                el.dispatchEvent(new MouseEvent('mousemove', { ...baseOpts, buttons: 0 }));
                el.dispatchEvent(new PointerEvent('pointerdown', { ...baseOpts, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
                el.dispatchEvent(new MouseEvent('mousedown', baseOpts));
            } catch (e) {}

            bgDelay(() => {
                try {
                    const upOpts = { ...baseOpts, buttons: 0 };
                    el.dispatchEvent(new PointerEvent('pointerup', { ...upOpts, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
                    el.dispatchEvent(new MouseEvent('mouseup', upOpts));
                    el.click();
                } catch (e) {
                    try { el.click(); } catch (err) {}
                }
                if (typeof onComplete === 'function') onComplete();
            }, randomBetween(70, 130));
        }

        // Chỉ lấy đúng link bài viết nội bộ dạng https://trang-nguon/slug (loại bỏ hoàn toàn quảng cáo, banner, menu)
        function getRandomArticleLink() {
            const currentOrigin = window.location.origin;
            const currentPath = window.location.pathname.replace(/\/+$/, '');
            const links = Array.from(document.querySelectorAll('a[href]'));

            const adOrLayoutSelector = [
                'ins', 'iframe', 'nav', 'header', 'footer', 'aside',
                '[id*="ad-"]', '[id*="ads"]', '[id*="banner"]', '[id*="popup"]', '[id*="sponsor"]',
                '[class*="ad-"]', '[class*="ads"]', '[class*="banner"]', '[class*="popup"]', '[class*="sponsor"]',
                '[data-ad]', '[data-ad-client]', '[data-ad-slot]'
            ].join(', ');

            const reservedSlugs = new Set([
                'sitemap', 'sitemap_index.xml', 'wp-admin', 'wp-login.php', 'feed', 'rss',
                'tag', 'category', 'author', 'page', 'search', 'cart', 'checkout',
                'my-account', 'privacy-policy', 'terms', 'contact', 'about', 'dmca', 'ads'
            ]);

            const validArticleLinks = links.filter(a => {
                const rawHref = (a.getAttribute('href') || '').trim();
                if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
                    return false;
                }

                // Loại bỏ link quảng cáo / tài trợ / nằm trong khu vực quảng cáo hoặc thanh điều hướng
                const rel = (a.getAttribute('rel') || '').toLowerCase();
                if (rel.includes('sponsored') || rel.includes('nofollow')) return false;
                if (a.closest(adOrLayoutSelector)) return false;

                if (a.offsetParent === null) return false;
                const style = getComputedStyle(a);
                if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;

                const rect = a.getBoundingClientRect();
                if (rect.width < 15 || rect.height < 12) return false;

                try {
                    const urlObj = new URL(a.href);
                    // Phải trùng chính xác domain trang nguồn (không phải link quảng cáo ngoài)
                    if (urlObj.origin !== currentOrigin) return false;
                    // Không chấp nhận link có tham số tracking (?ref=, ?utm_...) hoặc #
                    if (urlObj.search || urlObj.hash) return false;

                    const targetPath = urlObj.pathname.replace(/\/+$/, '');
                    if (!targetPath || targetPath === currentPath || visitedPaths.has(targetPath)) {
                        return false;
                    }

                    // Bắt buộc đúng dạng trang-nguon/* (chỉ 1 cấp slug sau domain)
                    const segments = targetPath.split('/').filter(Boolean);
                    if (segments.length !== 1) return false;

                    const slug = segments[0].toLowerCase();
                    if (reservedSlugs.has(slug) || slug.endsWith('.xml') || slug.endsWith('.php') || slug.endsWith('.html')) {
                        return false;
                    }
                    if (!/^[a-z0-9-]+$/i.test(slug) || slug.length < 4) return false;

                    // Kiểm tra tiêu đề link có nội dung bài viết thật (tránh nút bấm ngắn kiểu "Xem ngay", "Tải về")
                    const linkText = (a.textContent || '').replace(/\s+/g, ' ').trim();
                    if (linkText.length < 10 && !a.querySelector('img')) return false;

                    return true;
                } catch (e) {
                    return false;
                }
            });

            if (validArticleLinks.length === 0) return null;

            // Ưu tiên link nằm trong vùng nội dung chính của bài viết
            const mainContentLinks = validArticleLinks.filter(a =>
                a.closest('article, main, #main, #content, .entry-content, .post-content, .single-post, .post-list, .related-posts')
            );
            const pool = mainContentLinks.length > 0 ? mainContentLinks : validArticleLinks;

            // Loại thêm các phần tử đang bị lớp phủ quảng cáo (z-index cao) đè lên trên
            const unobstructed = pool.filter(a => {
                const r = a.getBoundingClientRect();
                if (r.top < 0 || r.bottom > window.innerHeight) return true;
                const cx = Math.round(r.left + r.width / 2);
                const cy = Math.round(r.top + r.height / 2);
                const topEl = document.elementFromPoint(cx, cy);
                return !topEl || a.contains(topEl) || topEl.contains(a);
            });

            const finalPool = unobstructed.length > 0 ? unobstructed : pool;
            return finalPool[Math.floor(Math.random() * finalPool.length)];
        }

        function humanNavigateToArticle(articleEl, onDone) {
            if (!articleEl) {
                if (onDone) onDone();
                return;
            }

            // Chuẩn hóa URL sạch tuyệt đối dạng https://trang-nguon/slug
            let cleanTargetUrl = '';
            try {
                const u = new URL(articleEl.href);
                cleanTargetUrl = `${u.origin}${u.pathname}`;
                visitedPaths.add(u.pathname.replace(/\/+$/, ''));
            } catch (e) {
                if (onDone) onDone();
                return;
            }

            window.name = WORKER_TAB_NAME;
            articleEl.removeAttribute('target');
            articleEl.href = cleanTargetUrl;

            try {
                articleEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            } catch (e) {
                const rect = articleEl.getBoundingClientRect();
                window.scrollTo(0, Math.max(0, rect.top + window.scrollY - 250));
            }
            window.dispatchEvent(new Event('scroll'));

            // Điều hướng trực tiếp tới URL bài viết sạch để không kích hoạt script popunder quảng cáo khi click chuột
            bgDelay(() => {
                GM_setValue('octo_v14_hop_time', Date.now());
                try {
                    window.location.assign(cleanTargetUrl);
                } catch (e) {
                    window.location.href = cleanTargetUrl;
                }
                bgDelay(() => {
                    if (onDone) onDone();
                }, 1800);
            }, randomBetween(750, 1150));
        }

        const workerBlob = new Blob([`
            setInterval(() => postMessage('tick'), 350);
            setInterval(() => postMessage('mouse_tick'), 800);
            self.onmessage = function(e) {
                if (e.data && e.data.type === 'timeout') {
                    setTimeout(() => postMessage({ id: e.data.id }), e.data.ms);
                }
            };
        `], { type: 'application/javascript' });

        const bgWorker = new Worker(URL.createObjectURL(workerBlob));
        let cbId = 0;
        const cbMap = new Map();
        let activeOctoButton = null;

        function bgDelay(fn, ms) {
            const id = ++cbId;
            cbMap.set(id, fn);
            bgWorker.postMessage({ type: 'timeout', id, ms });
        }

        function cleanupWorker() {
            try { bgWorker.terminate(); } catch (e) {}
            try { if (keepAliveAudioCtx) keepAliveAudioCtx.close(); } catch (e) {}
        }

        function runBackgroundStep() {
            if (isFinished) return;

            if (window.name !== WORKER_TAB_NAME) {
                window.name = WORKER_TAB_NAME;
            }
            GM_setValue('octo_v14_worker_ping', Date.now());

            if (!isLinkHuongDanAlive() || !GM_getValue('octo_v14_running', false)) {
                isFinished = true;
                GM_setValue('octo_v14_running', false);
                window.name = '';
                cleanupWorker();
                window.close();
                return;
            }

            const octoTexts = queryAllDeep('span.octo-button-text');
            if (octoTexts.length === 0) {
                activeOctoButton = null;
                reportStepStatus(`Đang tìm nút lấy mã trên ${currentHost}...`);
                return;
            }

            for (const span of octoTexts) {
                const text = span.textContent.trim();
                const upper = text.toUpperCase();
                const clickableBtn = span.closest('.octo-capsule-container') || span.parentElement || span;

                const style = getComputedStyle(clickableBtn);
                if (style.display === 'none' || style.visibility === 'hidden') continue;

                activeOctoButton = clickableBtn;

                if (
                    /^[A-Za-z0-9_-]{4,16}$/.test(text) &&
                    !upper.includes('STEP') &&
                    !upper.includes('BẤM') &&
                    !upper.includes('CLICK') &&
                    !upper.includes('LẤY') &&
                    !/^\d+S$/i.test(text)
                ) {
                    isFinished = true;
                    try { GM_setClipboard(text); } catch (e) {}
                    GM_setValue('octo_v14_result', { code: text, time: Date.now() });
                    GM_setValue('octo_v14_running', false);
                    reportStepStatus(`Hoàn tất! Mã lấy được: ${text}`);
                    bgDelay(() => {
                        cleanupWorker();
                        window.close();
                    }, 500);
                    return;
                }

                // Đang đếm ngược: nếu đứng yên >= 2.2s thì chuyển sang tab này chờ giảm giây rồi mới quay về
                if (/\d+\s*(S|GIÂY)/i.test(upper) && !upper.includes('STEP')) {
                    if (text !== lastCountdownText) {
                        lastCountdownText = text;
                        lastCountdownChangeAt = Date.now();
                    } else if (Date.now() - lastCountdownChangeAt >= 2200) {
                        lastCountdownChangeAt = Date.now();
                        bounceToWorkerAndReturn(clickableBtn, text);
                    }
                    reportStepStatus(`Web đang đếm ngược: "${text}"`);
                    continue;
                }

                if (isActionLocked) continue;

                if (upper.includes('BẤM VÀO ĐÂY ĐỂ TIẾP TỤC')) {
                    isActionLocked = true;
                    reportStepStatus('Đang bấm: "Bấm vào đây để tiếp tục"...');
                    bgDelay(() => {
                        GM_setValue('octo_v14_hop_time', Date.now());
                        simulateHumanButtonClick(clickableBtn, () => {
                            bgDelay(() => { isActionLocked = false; }, 2000);
                        });
                    }, randomBetween(450, 850));
                    return;
                }

                if (/LẤY MÃ STEP\s*\d+/i.test(upper)) {
                    isActionLocked = true;
                    reportStepStatus(`Đang cuộn & bấm "${text}"...`);

                    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
                    window.dispatchEvent(new Event('scroll'));
                    document.dispatchEvent(new Event('visibilitychange'));

                    bgDelay(() => {
                        GM_setValue('octo_v14_hop_time', Date.now());
                        simulateHumanButtonClick(clickableBtn, () => {
                            bgDelay(() => { isActionLocked = false; }, 2500);
                        });
                    }, randomBetween(900, 1400));
                    return;
                }

                if (upper.includes('CLICK BÀI VIẾT ĐỂ TIẾP TỤC')) {
                    isActionLocked = true;
                    reportStepStatus('Đang tìm link bài viết trang-nguon/*...');

                    window.scrollTo({ top: document.body.scrollHeight * 0.4, behavior: 'smooth' });
                    window.dispatchEvent(new Event('scroll'));

                    bgDelay(() => {
                        const randomArticle = getRandomArticleLink();
                        if (randomArticle) {
                            const slug = randomArticle.pathname.slice(0, 28);
                            reportStepStatus(`Đang mở bài: ${slug}...`);
                            humanNavigateToArticle(randomArticle, () => {
                                bgDelay(() => { isActionLocked = false; }, 2200);
                            });
                        } else {
                            reportStepStatus('Không thấy bài viết hợp lệ dạng trang-nguon/*!');
                            bgDelay(() => { isActionLocked = false; }, 2000);
                        }
                    }, randomBetween(800, 1300));
                    return;
                }
            }
        }

        bgWorker.onmessage = function (e) {
            if (isFinished) return;
            if (e.data && e.data.id) {
                const fn = cbMap.get(e.data.id);
                if (fn) {
                    cbMap.delete(e.data.id);
                    fn();
                }
                return;
            }
            if (e.data === 'mouse_tick') {
                simulateAutoActiveMouse(activeOctoButton, false);
                return;
            }
            if (e.data === 'tick') {
                runBackgroundStep();
            }
        };

        return;
    }

    // =========================================================================
    // PHẦN F: MỘT GIAO DIỆN DUY NHẤT TRÊN LINKHUONGDAN (REQUEST + OCR + BYPASS)
    // =========================================================================
    function initUnifiedUI() {
        if (!isInstructionSite || isWorkerTab) return;
        if (!document.body) return;
        if (document.getElementById('octo-unified-panel')) return;

        if (!document.getElementById('octo-unified-style')) {
            const styleEl = GM_addStyle(`
                #octo-unified-panel {
                    position: fixed;
                    top: 18px;
                    left: 18px;
                    width: 360px;
                    max-height: 92vh;
                    display: flex;
                    flex-direction: column;
                    background: #111315;
                    color: #ffffff;
                    border: 1px solid #2a2e33;
                    border-radius: 12px;
                    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.88);
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                    z-index: 2147483647;
                    overflow: hidden;
                    user-select: none;
                }
                #octo-header {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    padding: 11px 14px;
                    background: #171a1d;
                    border-bottom: 1px solid #262a2f;
                    cursor: move;
                    flex-shrink: 0;
                }
                .octo-title {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    font-weight: 700;
                    font-size: 13.5px;
                }
                .octo-icon {
                    width: 20px;
                    height: 20px;
                    border-radius: 5px;
                    background: #22c55e;
                    color: #052e16;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 11px;
                    font-weight: 900;
                }
                .octo-head-right {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                }
                #octo-timer-badge {
                    background: #1f2937;
                    border: 1px solid #374151;
                    color: #38bdf8;
                    font-family: monospace;
                    font-size: 12px;
                    font-weight: 700;
                    padding: 2px 8px;
                    border-radius: 6px;
                }
                #octo-timer-badge.running {
                    background: #052e16;
                    border-color: #22c55e;
                    color: #4ade80;
                }
                #octo-min-btn {
                    background: transparent;
                    border: none;
                    color: #9ca3af;
                    font-size: 16px;
                    cursor: pointer;
                    padding: 0 4px;
                }
                #octo-min-btn:hover { color: #fff; }
                #octo-body {
                    padding: 12px 14px 14px;
                    display: flex;
                    flex-direction: column;
                    gap: 9px;
                    overflow-y: auto;
                }
                .octo-req-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 8px;
                    background: #161a1d;
                    border: 1px solid #283038;
                    border-radius: 8px;
                    padding: 7px 10px;
                }
                .octo-req-info {
                    display: flex;
                    flex-direction: column;
                    overflow: hidden;
                    flex: 1;
                }
                .octo-req-lbl {
                    font-size: 10.5px;
                    color: #9ca3af;
                    text-transform: uppercase;
                    letter-spacing: 0.4px;
                }
                #octo-req-url {
                    font-family: monospace;
                    font-size: 11.5px;
                    color: #38bdf8;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                #octo-request-btn {
                    background: #2563eb;
                    color: #ffffff;
                    border: none;
                    border-radius: 6px;
                    padding: 7px 12px;
                    font-size: 12px;
                    font-weight: 700;
                    cursor: pointer;
                    flex-shrink: 0;
                    transition: background 0.15s;
                }
                #octo-request-btn:hover:not(:disabled) {
                    background: #1d4ed8;
                }
                #octo-request-btn:disabled {
                    background: #262a2f;
                    color: #6b7280;
                    cursor: not-allowed;
                }
                .octo-ocr-box {
                    background: #0c140e;
                    border: 1px solid #1e4627;
                    border-radius: 8px;
                    padding: 8px 10px;
                    display: flex;
                    flex-direction: column;
                    gap: 6px;
                }
                .octo-ocr-head {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 6px;
                }
                #octo-ocr-status {
                    font-family: monospace;
                    font-size: 11.5px;
                    color: #4ade80;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }
                #octo-rescan-btn {
                    background: #132a18;
                    color: #4ade80;
                    border: 1px solid #22c55e;
                    border-radius: 5px;
                    padding: 3px 8px;
                    font-size: 11px;
                    font-weight: 700;
                    cursor: pointer;
                    flex-shrink: 0;
                }
                #octo-rescan-btn:hover {
                    background: #1b3d22;
                }
                #octo-ocr-results {
                    display: flex;
                    flex-direction: column;
                    gap: 5px;
                    max-height: 120px;
                    overflow-y: auto;
                }
                .octo-ocr-item {
                    background: #112115;
                    border: 1px solid #21572e;
                    border-radius: 5px;
                    padding: 6px 8px;
                    cursor: pointer;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 6px;
                    transition: border-color 0.15s, background 0.15s;
                }
                .octo-ocr-item:hover {
                    background: #17301d;
                    border-color: #4ade80;
                }
                .octo-ocr-link {
                    font-family: monospace;
                    font-size: 12px;
                    color: #4ade80;
                    font-weight: 700;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }
                .octo-ocr-tag {
                    font-size: 10px;
                    color: #86efac;
                    background: #052e16;
                    padding: 2px 5px;
                    border-radius: 4px;
                    flex-shrink: 0;
                }
                #octo-input {
                    width: 100%;
                    box-sizing: border-box;
                    background: #181a1d;
                    border: 1px solid #2b2f36;
                    border-radius: 8px;
                    padding: 9px 11px;
                    color: #e5e7eb;
                    font-family: monospace;
                    font-size: 12.5px;
                    outline: none;
                }
                #octo-input:focus { border-color: #22c55e; }
                .octo-btn-row {
                    display: flex;
                    gap: 8px;
                }
                #octo-start {
                    flex: 2;
                    padding: 9px 10px;
                    border-radius: 8px;
                    border: none;
                    background: #ffffff;
                    color: #0f0f0f;
                    font-weight: 700;
                    font-size: 12.5px;
                    cursor: pointer;
                }
                #octo-start.running {
                    background: #22c55e;
                    color: #052e16;
                }
                #octo-stop {
                    flex: 1;
                    padding: 9px 8px;
                    border-radius: 8px;
                    border: 1px solid #5c2323;
                    background: #2a1212;
                    color: #f87171;
                    font-weight: 600;
                    font-size: 12px;
                    cursor: pointer;
                }
                #octo-code-box {
                    display: none;
                    background: #052e16;
                    border: 1px solid #22c55e;
                    border-radius: 8px;
                    padding: 9px 12px;
                    justify-content: space-between;
                    align-items: center;
                }
                #octo-code-val {
                    font-family: monospace;
                    font-size: 14px;
                    font-weight: 800;
                    color: #4ade80;
                    letter-spacing: 1px;
                }
                #octo-copy-btn {
                    background: #22c55e;
                    color: #052e16;
                    border: none;
                    border-radius: 5px;
                    padding: 4px 10px;
                    font-size: 11.5px;
                    font-weight: 700;
                    cursor: pointer;
                }
                .octo-status {
                    background: #16181b;
                    border: 1px solid #26292e;
                    border-radius: 8px;
                    padding: 8px 11px;
                    font-size: 12px;
                    color: #d4d4d4;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 8px;
                    line-height: 1.35;
                }
                .octo-status-left {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    overflow: hidden;
                }
                #octo-status-text {
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .octo-step-sec {
                    font-family: monospace;
                    font-size: 11.5px;
                    color: #fbbf24;
                    font-weight: 700;
                    flex-shrink: 0;
                }
                .octo-dot {
                    width: 8px;
                    height: 8px;
                    border-radius: 50%;
                    background: #eab308;
                    flex-shrink: 0;
                    box-shadow: 0 0 6px #eab308;
                }
                .octo-dot.active {
                    background: #22c55e;
                    box-shadow: 0 0 6px #22c55e;
                }
                #octo-restore-pill {
                    position: fixed;
                    bottom: 20px;
                    left: 20px;
                    background: #111315;
                    color: #22c55e;
                    border: 1px solid #2a2e33;
                    border-radius: 999px;
                    padding: 8px 14px;
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                    font-size: 12px;
                    font-weight: 700;
                    cursor: pointer;
                    z-index: 2147483647;
                    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.7);
                    display: none;
                }
            `);
            if (styleEl) styleEl.id = 'octo-unified-style';
        }

        const panel = document.createElement('div');
        panel.id = 'octo-unified-panel';
        panel.innerHTML = `
            <div id="octo-header">
                <div class="octo-title">
                    <div class="octo-icon">⚡</div>
                    <span>OCTO All-in-One</span>
                </div>
                <div class="octo-head-right">
                    <span id="octo-timer-badge" title="Tổng thời gian chạy">⏱ 0s</span>
                    <button id="octo-min-btn" title="Thu gọn">_</button>
                </div>
            </div>
            <div id="octo-body">
                <div class="octo-req-row">
                    <div class="octo-req-info">
                        <span class="octo-req-lbl">Link999 Đã Lưu</span>
                        <span id="octo-req-url">Chưa có link999</span>
                    </div>
                    <button id="octo-request-btn" disabled>Request</button>
                </div>

                <div class="octo-ocr-box">
                    <div class="octo-ocr-head">
                        <span id="octo-ocr-status">&gt; OCR: Đang khởi tạo...</span>
                        <button id="octo-rescan-btn">↻ Quét lại</button>
                    </div>
                    <div id="octo-ocr-results"></div>
                </div>

                <input type="text" id="octo-input" placeholder="Dán URL hoặc bấm link OCR ở trên..." />
                <div class="octo-btn-row">
                    <button id="octo-start">▶ Chạy ngầm &amp; Lấy mã</button>
                    <button id="octo-stop">↻ Dừng</button>
                </div>

                <div id="octo-code-box">
                    <span id="octo-code-val">------</span>
                    <button id="octo-copy-btn">Copy mã</button>
                </div>

                <div class="octo-status">
                    <div class="octo-status-left">
                        <span class="octo-dot" id="octo-dot"></span>
                        <span id="octo-status-text">Sẵn sàng. Bấm link OCR hoặc dán URL.</span>
                    </div>
                    <span class="octo-step-sec" id="octo-step-sec"></span>
                </div>
            </div>
        `;
        document.body.appendChild(panel);

        let restorePill = document.getElementById('octo-restore-pill');
        if (!restorePill) {
            restorePill = document.createElement('button');
            restorePill.id = 'octo-restore-pill';
            restorePill.textContent = '⚡ Mở OCTO';
            document.body.appendChild(restorePill);
        }

        const reqUrlEl = document.getElementById('octo-req-url');
        const reqBtn = document.getElementById('octo-request-btn');
        const ocrStatusEl = document.getElementById('octo-ocr-status');
        const ocrResultsEl = document.getElementById('octo-ocr-results');
        const rescanBtn = document.getElementById('octo-rescan-btn');
        const inputEl = document.getElementById('octo-input');
        const startBtn = document.getElementById('octo-start');
        const stopBtn = document.getElementById('octo-stop');
        const statusText = document.getElementById('octo-status-text');
        const statusDot = document.getElementById('octo-dot');
        const timerBadge = document.getElementById('octo-timer-badge');
        const stepSecEl = document.getElementById('octo-step-sec');
        const codeBox = document.getElementById('octo-code-box');
        const codeVal = document.getElementById('octo-code-val');
        const copyBtn = document.getElementById('octo-copy-btn');

        function updateRequestUI(url) {
            if (url) {
                reqUrlEl.textContent = url.replace(/^https?:\/\//, '');
                reqUrlEl.title = url;
                reqBtn.disabled = false;
                reqBtn.title = 'Mở ' + url + ' và đóng tab linkhuongdan';
            } else {
                reqUrlEl.textContent = 'Chưa có link999';
                reqUrlEl.title = '';
                reqBtn.disabled = true;
                reqBtn.title = 'Truy cập link999.win hoặc link999.app để tự động lưu link';
            }
        }

        updateRequestUI(GM_getValue('saved_link999', ''));

        GM_addValueChangeListener('saved_link999', function (name, oldVal, newVal) {
            updateRequestUI(newVal);
        });

        reqBtn.addEventListener('click', function () {
            const targetUrl = GM_getValue('saved_link999', '');
            if (!targetUrl) return;

            GM_setValue('octo_v14_running', false);
            GM_setValue(HEARTBEAT_KEY, 0);
            GM_setValue('close_linkhuongdan_signal', Date.now());

            window.open(targetUrl, '_blank');
            window.close();
            setTimeout(() => {
                window.location.href = 'about:blank';
            }, 200);
        });

        const header = document.getElementById('octo-header');
        let isDragging = false, offsetX = 0, offsetY = 0;
        header.addEventListener('mousedown', (e) => {
            if (e.target.id === 'octo-min-btn') return;
            isDragging = true;
            offsetX = e.clientX - panel.getBoundingClientRect().left;
            offsetY = e.clientY - panel.getBoundingClientRect().top;
        });
        document.addEventListener('mousemove', (e) => {
            if (!isDragging) return;
            const maxX = window.innerWidth - panel.offsetWidth;
            const maxY = window.innerHeight - panel.offsetHeight;
            panel.style.left = `${Math.max(0, Math.min(e.clientX - offsetX, maxX))}px`;
            panel.style.top = `${Math.max(0, Math.min(e.clientY - offsetY, maxY))}px`;
        });
        document.addEventListener('mouseup', () => { isDragging = false; });

        document.getElementById('octo-min-btn').onclick = () => {
            panel.style.display = 'none';
            restorePill.style.display = 'block';
        };
        restorePill.onclick = () => {
            restorePill.style.display = 'none';
            panel.style.display = 'block';
        };

        let activeBgTab = null;
        let timerInterval = null;
        let totalStartTime = 0;
        let stepStartTime = 0;

        function focusWorkerTabSafely() {
            if (!GM_getValue('octo_v14_running', false)) return;
            window.name = MAIN_TAB_NAME;
            try {
                if (activeBgTab && typeof activeBgTab.focus === 'function') {
                    activeBgTab.focus();
                }
            } catch (e) {}
            try {
                const workerWin = window.open('', WORKER_TAB_NAME);
                if (workerWin) {
                    try {
                        if (workerWin.location && workerWin.location.href === 'about:blank') {
                            workerWin.close();
                            return;
                        }
                    } catch (crossOriginOk) {}
                    workerWin.focus();
                }
            } catch (e) {}
        }

        GM_addValueChangeListener('octo_stall_bounce', function (name, oldVal, newVal) {
            if (newVal) {
                focusWorkerTabSafely();
            }
        });

        function startTimers() {
            stopTimers();
            totalStartTime = Date.now();
            stepStartTime = Date.now();
            timerBadge.classList.add('running');
            timerBadge.textContent = '⏱ 0s';
            stepSecEl.textContent = '(0s)';

            timerInterval = setInterval(() => {
                const totalSec = Math.floor((Date.now() - totalStartTime) / 1000);
                const stepSec = Math.floor((Date.now() - stepStartTime) / 1000);
                timerBadge.textContent = `⏱ ${totalSec}s`;
                stepSecEl.textContent = `(${stepSec}s)`;
            }, 250);
        }

        function stopTimers() {
            if (timerInterval) {
                clearInterval(timerInterval);
                timerInterval = null;
            }
            timerBadge.classList.remove('running');
        }

        function setUIStatus(text, isActive = true, resetStepTimer = false) {
            statusText.textContent = text;
            statusDot.classList.toggle('active', isActive);
            if (resetStepTimer) {
                stepStartTime = Date.now();
                stepSecEl.textContent = '(0s)';
            }
        }

        GM_addValueChangeListener('octo_v14_status', (name, oldVal, newVal) => {
            if (newVal && newVal.text) {
                setUIStatus(newVal.text, true, true);
            }
        });

        GM_addValueChangeListener('octo_v14_result', (name, oldVal, newVal) => {
            if (newVal && newVal.code) {
                stopTimers();
                const finalSec = Math.floor((Date.now() - totalStartTime) / 1000);
                stepSecEl.textContent = '';
                startBtn.classList.remove('running');
                startBtn.textContent = '▶ Chạy ngầm & Lấy mã';
                codeBox.style.display = 'flex';
                codeVal.textContent = newVal.code;
                setUIStatus(`Xong sau ${finalSec}s! Mã "${newVal.code}" đã copy.`, false);
            }
        });

        copyBtn.onclick = () => {
            try { GM_setClipboard(codeVal.textContent); } catch (e) {}
            copyBtn.textContent = 'Đã copy!';
            setTimeout(() => { copyBtn.textContent = 'Copy mã'; }, 1500);
        };

        function stopSilentBackground(reasonMsg = 'Đã dừng tiến trình ngầm.') {
            GM_setValue('octo_v14_running', false);
            GM_setValue('octo_v14_hop_time', 0);
            GM_setValue('octo_close_worker_signal', Date.now());
            if (activeBgTab && typeof activeBgTab.close === 'function') {
                try { activeBgTab.close(); } catch (e) {}
                activeBgTab = null;
            }
            stopTimers();
            stepSecEl.textContent = '';
            startBtn.classList.remove('running');
            startBtn.textContent = '▶ Chạy ngầm & Lấy mã';
            setUIStatus(reasonMsg, false);
        }

        function startSilentBackground(customUrl) {
            if (typeof customUrl === 'string' && customUrl.trim()) {
                inputEl.value = customUrl.trim();
            }

            let raw = inputEl.value.trim();
            if (!raw) {
                setUIStatus('Vui lòng dán URL hoặc bấm link OCR trước!', false);
                return;
            }
            if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;

            let initialHost = '';
            try {
                initialHost = new URL(raw).hostname.toLowerCase();
            } catch (e) {
                setUIStatus('URL không hợp lệ!', false);
                return;
            }

            if (activeBgTab && typeof activeBgTab.close === 'function') {
                try { activeBgTab.close(); } catch (e) {}
            }

            window.name = MAIN_TAB_NAME;
            const cleanKeyword = initialHost.replace(/^www\./, '');
            const googleSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(cleanKeyword)}#octo_bg`;

            codeBox.style.display = 'none';
            GM_setValue(HEARTBEAT_KEY, Date.now());
            GM_setValue('octo_v14_url', raw);
            GM_setValue('octo_v14_allowed_hosts', ['google.', initialHost]);
            GM_setValue('octo_v14_launch_time', Date.now());
            GM_setValue('octo_v14_hop_time', 0);
            GM_setValue('octo_v14_worker_ping', 0);
            GM_setValue('octo_v14_running', true);

            startTimers();
            startBtn.classList.add('running');
            startBtn.textContent = '⚡ Đang chạy ngầm...';
            setUIStatus('Đang mở tìm kiếm Google ẩn...', true, true);

            activeBgTab = GM_openInTab(googleSearchUrl, {
                active: false,
                insert: true,
                setParent: true
            });
        }

        startBtn.onclick = () => startSilentBackground();
        stopBtn.onclick = () => stopSilentBackground('Đã dừng thủ công.');
        inputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') startSilentBackground();
        });

        let ocrWorker = null;
        let foundLinks = new Set();
        let ocrBusy = false;
        let hasAutoScrolled = false;

        function findTargetImages() {
            const selectors = [
                '.entry-content img[class*="wp-image-"]',
                'article img[class*="wp-image-"]',
                '.post-content img[class*="wp-image-"]'
            ];

            let images = [];
            selectors.forEach(selector => {
                document.querySelectorAll(selector).forEach(img => {
                    if (!images.includes(img)) images.push(img);
                });
            });

            return images.filter(img => {
                const width = img.naturalWidth || Number(img.getAttribute('width')) || 0;
                const height = img.naturalHeight || Number(img.getAttribute('height')) || 0;
                if (width && width < 250) return false;
                if (height && height < 250) return false;
                return true;
            });
        }

        function scrollToImage(img) {
            if (!img) return;
            const rect = img.getBoundingClientRect();
            const targetY = rect.top + window.scrollY - 20;
            window.scrollTo({
                top: Math.max(0, targetY),
                behavior: 'smooth'
            });
        }

        function getImageURL(img) {
            return img.currentSrc ||
                img.dataset.src ||
                img.dataset.lazySrc ||
                img.getAttribute('data-original') ||
                img.getAttribute('src') ||
                '';
        }

        function loadImage(url) {
            return new Promise((resolve, reject) => {
                GM_xmlhttpRequest({
                    method: 'GET',
                    url: url,
                    responseType: 'blob',
                    timeout: 30000,
                    onload(response) {
                        if (response.status === 200) {
                            resolve(response.response);
                        } else {
                            reject(new Error('HTTP ' + response.status));
                        }
                    },
                    onerror: reject,
                    ontimeout: reject
                });
            });
        }

        function extractURLs(text) {
            const regex = /(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/[a-z0-9._~:/?#[\]@!$&'()*+,;=%-]*)?/gi;
            return (text.match(regex) || []).map(value =>
                value.replace(/[.,;!?)}\]]+$/g, '')
            );
        }

        function normalizeURL(value) {
            try {
                let url = value.trim();
                if (!/^https?:\/\//i.test(url)) {
                    url = 'https://' + url;
                }
                const parsed = new URL(url);
                if (!parsed.hostname.includes('.')) return null;
                if (parsed.hostname === location.hostname) return null;
                return parsed.href;
            } catch {
                return null;
            }
        }

        function renderOCRResults() {
            ocrResultsEl.innerHTML = '';

            foundLinks.forEach(url => {
                const item = document.createElement('div');
                item.className = 'octo-ocr-item';
                item.title = 'Bấm để tự động điền và chạy ngầm:\n' + url;

                const linkSpan = document.createElement('span');
                linkSpan.className = 'octo-ocr-link';
                linkSpan.textContent = '↗ ' + url.replace(/^https?:\/\//, '');

                const tagSpan = document.createElement('span');
                tagSpan.className = 'octo-ocr-tag';
                tagSpan.textContent = 'CHẠY';

                item.onclick = () => startSilentBackground(url);

                item.append(linkSpan, tagSpan);
                ocrResultsEl.appendChild(item);
            });

            ocrStatusEl.textContent = `> OCR: Tìm thấy ${foundLinks.size} link`;
        }

        function waitForImage(img) {
            return new Promise(resolve => {
                if (img.complete && img.naturalWidth > 0) {
                    resolve(true);
                    return;
                }
                const timer = setTimeout(() => resolve(false), 10000);
                img.addEventListener('load', () => { clearTimeout(timer); resolve(true); }, { once: true });
                img.addEventListener('error', () => { clearTimeout(timer); resolve(false); }, { once: true });
            });
        }

        async function scanTargetImages() {
            if (ocrBusy) return;
            ocrBusy = true;
            foundLinks.clear();
            ocrResultsEl.innerHTML = '';

            try {
                ocrStatusEl.textContent = '> OCR: Đang tìm ảnh bài viết...';
                const images = findTargetImages();

                if (!images.length) {
                    ocrStatusEl.textContent = '> OCR: Không thấy ảnh bài viết';
                    return;
                }

                if (!hasAutoScrolled) {
                    scrollToImage(images[0]);
                }

                if (!ocrWorker) {
                    ocrStatusEl.textContent = '> OCR: Đang tải bộ nhận diện...';
                    ocrWorker = await Tesseract.createWorker('eng');
                }

                let scanned = 0;
                for (const img of images) {
                    scanned++;
                    ocrStatusEl.textContent = `> OCR: Quét ảnh ${scanned}/${images.length}...`;

                    await waitForImage(img);

                    if (scanned === 1 && !hasAutoScrolled) {
                        scrollToImage(img);
                        hasAutoScrolled = true;
                    }

                    const imageURL = getImageURL(img);
                    if (!imageURL) continue;

                    try {
                        const blob = await loadImage(imageURL);
                        const result = await ocrWorker.recognize(blob);
                        const text = result.data.text || '';

                        extractURLs(text).forEach(value => {
                            const url = normalizeURL(value);
                            if (url) foundLinks.add(url);
                        });

                        renderOCRResults();
                    } catch (error) {
                        console.warn('[OCTO OCR] Lỗi quét ảnh:', imageURL, error);
                    }
                }

                renderOCRResults();
                ocrStatusEl.textContent = foundLinks.size
                    ? `> OCR: Hoàn tất (${foundLinks.size} link)`
                    : '> OCR: Hoàn tất - Không thấy URL';
            } catch (error) {
                ocrStatusEl.textContent = '> OCR Lỗi: ' + error.message;
            } finally {
                ocrBusy = false;
            }
        }

        rescanBtn.onclick = scanTargetImages;
        scanTargetImages();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initUnifiedUI, { once: true });
    } else {
        initUnifiedUI();
    }
})();
