// ==UserScript==
// @name         Azlink & Xseo Universal Shortlink Auto-Bypass
// @namespace    https://azlink.io/
// @version      1.5.0
// @description  Tự động xử lý shortlink azlink.io (Direct, Search, Social), đồng bộ 2 chặng (Trang 1 -> Trang 2) chuẩn xác theo widget Xseo, giải thử thách cuộn/chạm, hỗ trợ Turnstile và tự điền mã xác nhận.
// @author       quan2111
// @match        *://azlink.io/s/*
// @match        *://*.azlink.io/s/*
// @icon         https://azlink.io/azlink-icon.svg
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @connect      *
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';

    // =========================================================================
    // 0. HẰNG SỐ & CẤU HÌNH HỆ THỐNG
    // =========================================================================
    const SCRIPT_NAME = 'Azlink Bypass';
    const VERSION = '1.5.0';
    const TARGET_DEST_PATTERN = /^https:\/\/pub\.cryptolinkforearn\.com\/finish\/\?code=[a-zA-Z0-9_\-]+/i;
    const FATAL_ERROR_CODES = new Set([
        'TASK_NOT_ACTIVE',
        'TASK_SESSION_INVALID',
        'WIDGET_SESSION_INVALID',
        'COUNTRY_NOT_ALLOWED',
        'NETWORK_TYPE_DENIED',
        'PRIVATE_MODE_DENIED'
    ]);

    const urlMatch = location.pathname.match(/\/s\/([a-zA-Z0-9_\-]+)/);
    const CURRENT_ALIAS = urlMatch ? urlMatch[1] : '';
    const targetWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    // =========================================================================
    // 1. TRẠNG THÁI HOẠT ĐỘNG
    // =========================================================================
    const state = {
        alias: CURRENT_ALIAS,
        task: null,
        trafficType: 'unknown',
        keyword: '',
        targetUrl: '',
        activeUrl: '',
        stage2Url: '',
        secondPageMode: 'fixed_url',
        cachedHtml: '',
        cachedHtmlUrl: '',
        widgetKey: '',
        apiHost: 'https://linkxzx.online',
        turnstileRequired: false,
        turnstileSiteKey: '',
        turnstileOrigin: '',
        turnstileToken: '',
        page1Seconds: 90,
        page2Seconds: 0,
        remainingSeconds: 90,
        totalSeconds: 90,
        serverRemainingSeconds: null,
        stageRemainingSeconds: null,
        currentStage: 1,
        isTwoPage: false,
        challengePassed: false,
        heartbeatSeq: 0,
        isStarting: false,
        isCounting: false,
        isTransitioningStage: false,
        isSendingHeartbeat: false,
        isCompleted: false,
        retrievedCode: '',
        destinationUrl: '',
        autoSubmit: true,
        autoStart: true
    };

    let countdownTargetTime = 0;
    let stage1EndTime = 0;
    let lastHeartbeatTime = 0;
    let currentScrollY = 4000;
    let pendingChallenge = null;
    let timerFallback = null;
    let submitWatchInterval = null;
    let turnstileMsgHandler = null;
    let worker = null;

    // =========================================================================
    // 2. WEB WORKER ĐẾM NGƯỢC NỀN (TRÁNH THROTTLE KHI TAB ẨN)
    // =========================================================================
    function initWorker() {
        try {
            const blobCode = `
                let intervalId = null;
                self.onmessage = function(e) {
                    if (e.data === 'start') {
                        if (intervalId) clearInterval(intervalId);
                        intervalId = setInterval(function() {
                            self.postMessage('tick');
                        }, 500);
                    } else if (e.data === 'stop') {
                        if (intervalId) clearInterval(intervalId);
                        intervalId = null;
                    }
                };
            `;
            const blob = new Blob([blobCode], { type: 'application/javascript' });
            const blobUrl = URL.createObjectURL(blob);
            worker = new Worker(blobUrl);
            URL.revokeObjectURL(blobUrl);
            worker.onmessage = function (e) {
                if (e.data === 'tick') {
                    onTimerTick();
                }
            };
        } catch (err) {
            console.warn(`[${SCRIPT_NAME}] Không thể khởi tạo Web Worker, dùng setInterval dự phòng:`, err);
        }
    }
    initWorker();

    function stopTimers() {
        if (worker) {
            worker.postMessage('stop');
        }
        if (timerFallback) {
            clearInterval(timerFallback);
            timerFallback = null;
        }
    }

    function startTimers() {
        stopTimers();
        if (worker) {
            worker.postMessage('start');
        } else {
            timerFallback = setInterval(onTimerTick, 500);
        }
    }

    function stopSubmitWatcher() {
        if (submitWatchInterval) {
            clearInterval(submitWatchInterval);
            submitWatchInterval = null;
        }
    }

    // =========================================================================
    // 3. GIẢ LẬP TRẠNG THÁI HIỂN THỊ TAB (PAGE VISIBILITY)
    // =========================================================================
    try {
        Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
        Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true });
        window.addEventListener('visibilitychange', (e) => e.stopImmediatePropagation(), true);
    } catch (e) {}

    // =========================================================================
    // 4. MẠNG HTTP (GM_xmlhttpRequest & FETCH DỰ PHÒNG)
    // =========================================================================
    function http(method, url, headers = {}, data = null) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== 'undefined') {
                GM_xmlhttpRequest({
                    method: method.toUpperCase(),
                    url: url,
                    headers: headers,
                    data: data,
                    timeout: 25000,
                    onload: function (res) {
                        try {
                            const json = JSON.parse(res.responseText);
                            resolve({ status: res.status, data: json, raw: res.responseText });
                        } catch (e) {
                            resolve({ status: res.status, data: null, raw: res.responseText });
                        }
                    },
                    onerror: function (err) {
                        reject(err instanceof Error ? err : new Error('Lỗi kết nối GM_xmlhttpRequest'));
                    },
                    ontimeout: function () {
                        reject(new Error('Yêu cầu quá thời gian chờ (Timeout)'));
                    }
                });
            } else {
                fetch(url, {
                    method: method.toUpperCase(),
                    headers: headers,
                    body: data,
                    credentials: 'omit',
                    cache: 'no-store'
                }).then(async (res) => {
                    const text = await res.text();
                    try {
                        resolve({ status: res.status, data: JSON.parse(text), raw: text });
                    } catch (e) {
                        resolve({ status: res.status, data: null, raw: text });
                    }
                }).catch(reject);
            }
        });
    }

    // =========================================================================
    // 5. NHẬN DIỆN WIDGET XSEO & TÌM LINK TRANG 2 NỘI BỘ
    // =========================================================================
    function normalizePageUrl(rawUrl, baseOrigin) {
        try {
            const u = new URL(rawUrl, baseOrigin);
            u.hash = '';
            u.pathname = u.pathname.replace(/\/+$/, '') || '/';
            for (const key of [...u.searchParams.keys()]) {
                if (
                    key.startsWith('utm_') ||
                    ['tb_session', 'tb_task', 'xseo_session', 'xseo_task', 'sessionToken', 'gclid', 'fbclid'].includes(key)
                ) {
                    u.searchParams.delete(key);
                }
            }
            u.searchParams.sort();
            return u.toString();
        } catch (e) {
            return String(rawUrl || '').trim();
        }
    }

    function extractSecondaryUrlFromHtml(html, baseUrl) {
        if (!html || !baseUrl) return '';
        let base;
        try {
            base = new URL(baseUrl);
        } catch (e) {
            return '';
        }

        const normalizedBase = normalizePageUrl(base.href, base.origin);
        const candidates = [];
        const seen = new Set();
        const anchorRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi;
        const skipExts = /\.(?:css|js|png|jpe?g|gif|svg|webp|ico|pdf|zip|rar|mp4|mp3|woff2?)(?:[?#]|$)/i;
        const skipPaths = /\/(?:wp-admin|wp-login|wp-json|feed|xmlrpc|cdn-cgi|login|logout|register|cart|checkout)/i;

        let match;
        while ((match = anchorRegex.exec(html)) !== null) {
            const rawHref = (match[1] || '').trim();
            if (!rawHref || rawHref.startsWith('#') || /^(?:javascript|mailto|tel|data):/i.test(rawHref)) {
                continue;
            }
            try {
                const resolved = new URL(rawHref, base.href);
                if (resolved.origin !== base.origin) continue;
                if (skipExts.test(resolved.pathname) || skipPaths.test(resolved.pathname)) continue;
                const normalized = normalizePageUrl(resolved.href, base.origin);
                if (normalized === normalizedBase || seen.has(normalized)) continue;
                seen.add(normalized);
                candidates.push(resolved.href);
            } catch (e) {}
        }

        if (candidates.length > 0) {
            // Ưu tiên đường dẫn bài viết/trang con có slug dài hơn trang chủ
            candidates.sort((a, b) => {
                const pa = new URL(a).pathname.length;
                const pb = new URL(b).pathname.length;
                return pb - pa;
            });
            return candidates[0];
        }

        return '';
    }

    async function fetchTargetHtml(targetUrl) {
        if (state.cachedHtml && state.cachedHtmlUrl === targetUrl) {
            return state.cachedHtml;
        }
        const res = await http('GET', targetUrl, {
            'User-Agent': navigator.userAgent,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        });
        if (res.status >= 400 || !res.raw) {
            throw new Error(`Không thể kết nối website nhiệm vụ (HTTP ${res.status})`);
        }
        state.cachedHtml = res.raw;
        state.cachedHtmlUrl = targetUrl;
        return res.raw;
    }

    async function resolveSecondaryUrl(targetUrl) {
        if (state.stage2Url) {
            return state.stage2Url;
        }
        const fromTask = state.task?.instructions?.targetSecondaryUrl || state.task?.targetSecondaryUrl || '';
        if (fromTask) {
            state.stage2Url = fromTask;
            return fromTask;
        }
        try {
            const html = await fetchTargetHtml(targetUrl);
            const picked = extractSecondaryUrlFromHtml(html, targetUrl);
            if (picked) {
                state.stage2Url = picked;
                return picked;
            }
        } catch (e) {}

        const u = new URL(targetUrl);
        u.searchParams.set('page', '2');
        state.stage2Url = u.toString();
        return state.stage2Url;
    }

    function parseXseoWidgetFromHtml(html, targetUrl) {
        let detectedKey = '';
        let detectedHost = 'https://linkxzx.online';
        const scriptTags = html.match(/<script\b[^>]*>/gi) || [];

        for (const tag of scriptTags) {
            const isXseoScript = /service-v2\.js|linkxzx\.online|xseo/i.test(tag);
            const keyMatch = tag.match(/data-key=["']([^"']+)["']/i);
            const apiMatch = tag.match(/data-api=["']([^"']+)["']/i);
            const srcMatch = tag.match(/(?:data-)?src=["']([^"']+)["']/i);

            if (isXseoScript && keyMatch) {
                detectedKey = keyMatch[1];
                if (apiMatch) {
                    detectedHost = apiMatch[1];
                } else if (srcMatch) {
                    try {
                        detectedHost = new URL(srcMatch[1], targetUrl).origin;
                    } catch (e) {}
                }
                break;
            }
        }

        if (!detectedKey) {
            const inlineMatch = html.match(/XSEO_WIDGET_KEY\s*=\s*['"]([a-zA-Z0-9_\-]+)['"]/i);
            if (inlineMatch) detectedKey = inlineMatch[1];
        }

        if (!detectedKey) {
            const containerMatch =
                html.match(/id=["']xseo-widget["'][^>]*data-key=["']([^"']+)["']/i) ||
                html.match(/data-key=["']([^"']+)["'][^>]*id=["']xseo-widget["']/i);
            if (containerMatch) detectedKey = containerMatch[1];
        }

        if (!detectedKey) {
            for (const tag of scriptTags) {
                const skMatch = tag.match(/data-key=["']((?:sk|wk)_[a-zA-Z0-9_\-]+)["']/i);
                if (skMatch) {
                    detectedKey = skMatch[1];
                    break;
                }
            }
        }

        return { widgetKey: detectedKey, apiHost: detectedHost };
    }

    async function loadWidgetConfig(apiHost, widgetKey, targetUrl) {
        try {
            const cfg = await http('GET', `${apiHost}/api/v1/widget/${widgetKey}/config`, {
                'Origin': new URL(targetUrl).origin,
                'Referer': targetUrl
            });
            if (cfg.status === 200 && cfg.data) {
                state.turnstileRequired = Boolean(cfg.data.turnstileRequired);
                state.turnstileSiteKey = String(cfg.data.turnstileSiteKey || '');
                state.turnstileOrigin = String(cfg.data.turnstileOrigin || apiHost);
                log(`Cấu hình Widget hợp lệ (turnstileRequired=${state.turnstileRequired}).`);
            }
        } catch (e) {}
    }

    // =========================================================================
    // 6. TIẾN TRÌNH BYPASS, CHUYỂN CHẶNG (TRANG 1 -> TRANG 2) & LẤY MÃ
    // =========================================================================
    function resetRunState() {
        stopTimers();
        stopSubmitWatcher();
        state.activeUrl = '';
        state.stage2Url = '';
        state.secondPageMode = 'fixed_url';
        state.turnstileToken = '';
        state.serverRemainingSeconds = null;
        state.stageRemainingSeconds = null;
        state.currentStage = 1;
        state.isTwoPage = false;
        state.challengePassed = false;
        state.heartbeatSeq = 0;
        state.isTransitioningStage = false;
        state.isSendingHeartbeat = false;
        state.isCompleted = false;
        state.retrievedCode = '';
        countdownTargetTime = 0;
        stage1EndTime = 0;
        lastHeartbeatTime = 0;
        currentScrollY = 4000;
        pendingChallenge = null;
        if (elements.turnstileBox) {
            elements.turnstileBox.style.display = 'none';
            elements.turnstileWrap.innerHTML = '';
        }
    }

    async function callWidgetContextAndStart(pageUrl, entryReferrer) {
        const targetOrigin = new URL(pageUrl).origin;
        await http('POST', `${state.apiHost}/api/v1/widget/${state.widgetKey}/context`, {
            'Content-Type': 'application/json',
            'Origin': targetOrigin,
            'Referer': pageUrl
        }, JSON.stringify({
            sessionToken: state.task.sessionToken,
            url: pageUrl
        }));

        const startPayload = {
            sessionToken: state.task.sessionToken,
            taskId: state.task.taskId,
            url: pageUrl,
            entryReferrer: entryReferrer || 'https://www.google.com/'
        };

        const startRes = await http('POST', `${state.apiHost}/api/v1/widget/${state.widgetKey}/start`, {
            'Content-Type': 'application/json',
            'Origin': targetOrigin,
            'Referer': pageUrl
        }, JSON.stringify(startPayload));

        if (startRes.status >= 400 || !startRes.data) {
            const err = new Error(startRes.data?.message || `Không thể bắt đầu phiên (HTTP ${startRes.status})`);
            err.code = startRes.data?.code;
            throw err;
        }
        return startRes.data;
    }

    function applyServerTimingFromStart(startData) {
        const p1 = Number(startData.page1Seconds ?? state.task?.instructions?.page1Seconds ?? 90);
        const p2 = Number(startData.page2Seconds ?? state.task?.instructions?.page2Seconds ?? 0);

        state.page1Seconds = Number.isFinite(p1) && p1 > 0 ? p1 : 90;
        state.page2Seconds = Number.isFinite(p2) && p2 >= 0 ? p2 : 0;
        state.isTwoPage = Boolean(startData.hasPage2 || state.page2Seconds > 0);
        state.secondPageMode = startData.secondPageMode || state.secondPageMode || 'fixed_url';

        if (startData.targetSecondaryUrl) {
            state.stage2Url = startData.targetSecondaryUrl;
        }
        if (Number.isFinite(Number(startData.currentStage)) && Number(startData.currentStage) >= 1) {
            state.currentStage = Number(startData.currentStage);
        }

        state.heartbeatSeq = Math.max(state.heartbeatSeq, Number(startData.lastHeartbeatSeq || 0));
        state.totalSeconds = state.isTwoPage ? (state.page1Seconds + state.page2Seconds) : state.page1Seconds;

        const serverRem = Number(startData.remaining ?? startData.remainingSeconds);
        const initialRem = (Number.isFinite(serverRem) && serverRem > 0)
            ? (state.isTwoPage && state.currentStage === 1 && serverRem < state.totalSeconds ? state.totalSeconds : serverRem)
            : state.totalSeconds;

        state.remainingSeconds = initialRem;
        state.serverRemainingSeconds = Number.isFinite(serverRem) ? serverRem : null;

        const stageRem = Number(
            startData.stageRemainingSeconds ??
            (state.currentStage === 2 ? startData.stage2RemainingSeconds : startData.stage1RemainingSeconds)
        );
        state.stageRemainingSeconds = Number.isFinite(stageRem)
            ? stageRem
            : (state.currentStage === 2 ? state.page2Seconds : state.page1Seconds);

        const now = Date.now();
        countdownTargetTime = now + (state.remainingSeconds * 1000);
        if (state.isTwoPage && state.currentStage === 1) {
            stage1EndTime = now + (state.stageRemainingSeconds * 1000);
        }
    }

    async function transitionToStage2() {
        if (!state.isTwoPage || state.currentStage === 2 || state.isTransitioningStage) return;
        state.isTransitioningStage = true;

        try {
            const nextUrl = await resolveSecondaryUrl(state.targetUrl);
            state.currentStage = 2;
            state.activeUrl = nextUrl;
            pendingChallenge = null;

            log(`Hoàn tất Trang 1. Đang chuyển sang Trang 2: ${nextUrl}`);
            setStatus('Đang chuyển sang giai đoạn Trang 2...', 'processing');

            const s2Data = await callWidgetContextAndStart(nextUrl, state.targetUrl);
            state.heartbeatSeq = Math.max(state.heartbeatSeq, Number(s2Data.lastHeartbeatSeq || 0));

            const s2StageRem = Number(s2Data.stageRemainingSeconds ?? s2Data.stage2RemainingSeconds ?? state.page2Seconds);
            const s2TotalRem = Number(s2Data.remaining ?? s2Data.remainingSeconds ?? s2StageRem);

            if (Number.isFinite(s2StageRem) && s2StageRem >= 0) {
                state.stageRemainingSeconds = s2StageRem;
            }
            if (Number.isFinite(s2TotalRem) && s2TotalRem >= 0) {
                state.serverRemainingSeconds = s2TotalRem;
                state.remainingSeconds = s2TotalRem;
                countdownTargetTime = Date.now() + (s2TotalRem * 1000);
            } else {
                const fallbackRem = Math.max(1, state.page2Seconds || 30);
                state.remainingSeconds = fallbackRem;
                countdownTargetTime = Date.now() + (fallbackRem * 1000);
            }

            updateTimerUI();
            await sendHeartbeat(true);
            setStatus(`Đang giữ kết nối Trang 2 (${state.remainingSeconds}s)...`, 'processing');
        } catch (err) {
            log(`Cảnh báo khi chuyển Trang 2: ${err.message || err}`);
            // Giữ stage 2 với URL dự phòng để heartbeat tiếp tục đếm chặng 2
            state.currentStage = 2;
            if (!state.activeUrl || state.activeUrl === state.targetUrl) {
                state.activeUrl = await resolveSecondaryUrl(state.targetUrl);
            }
            await sendHeartbeat(true);
        } finally {
            state.isTransitioningStage = false;
        }
    }

    async function startBypassProcess() {
        if (state.isStarting || state.isCounting) return;

        if (!state.task || !state.task.sessionToken) {
            scanAndSyncTaskState();
        }

        const targetUrl = (elements.inputUrl.value || '').trim();
        if (!targetUrl) {
            alert('Vui lòng nhập hoặc kiểm tra link web nhiệm vụ trước khi bắt đầu!');
            elements.inputUrl.focus();
            return;
        }

        if (!state.task || !state.task.sessionToken) {
            const warningMsg = 'Chưa nhận diện được phiên nhiệm vụ (TaskId & SessionToken). Hãy hoàn tất xác minh Turnstile trên trang hoặc bấm [Đổi] để lấy task mới.';
            log(`Cảnh báo: ${warningMsg}`);
            setStatus(warningMsg, 'error');
            return;
        }

        state.isStarting = true;
        resetRunState();
        state.targetUrl = targetUrl;
        state.activeUrl = targetUrl;
        state.isCounting = true;

        elements.btnStart.disabled = true;
        elements.progressContainer.style.display = 'block';
        elements.codeBox.style.display = 'none';
        setStatus('Đang phân tích cấu hình widget & cấu trúc trang...', 'processing');

        try {
            // Bước 1: Đồng bộ widgetKey từ task / same-origin API / HTML trang đích
            let detectedKey = state.task?.instructions?.widgetKey || state.task?.widgetKey || '';
            let detectedHost = 'https://linkxzx.online';

            if (!detectedKey && state.task?.sessionToken) {
                try {
                    const goRes = await fetch(`/api/v1/public/go/${state.task.sessionToken}`).then((r) => r.json());
                    if (goRes) {
                        const wk = goRes.campaign?.widgetKey || goRes.instructions?.widgetKey;
                        const sec = goRes.campaign?.targetSecondaryUrl || goRes.instructions?.targetSecondaryUrl;
                        if (wk) {
                            detectedKey = wk;
                            log(`Đã đồng bộ widgetKey chuẩn từ chiến dịch: ${detectedKey}`);
                        }
                        if (sec) {
                            state.stage2Url = sec;
                        }
                    }
                } catch (e) {}
            }

            // Luôn tải HTML trang đích (non-fatal nếu có widgetKey rồi) để thu thập link nội bộ cho Trang 2
            try {
                const html = await fetchTargetHtml(targetUrl);
                const parsed = parseXseoWidgetFromHtml(html, targetUrl);
                if (!detectedKey && parsed.widgetKey) {
                    detectedKey = parsed.widgetKey;
                    log(`Đã phát hiện Widget Xseo từ HTML: key=${detectedKey}`);
                }
                if (parsed.apiHost) {
                    detectedHost = parsed.apiHost;
                }
                const prePickedStage2 = extractSecondaryUrlFromHtml(html, targetUrl);
                if (prePickedStage2 && !state.stage2Url) {
                    log(`Đã quét sẵn link nội bộ dự phòng cho Trang 2: ${prePickedStage2}`);
                }
            } catch (e) {
                if (!detectedKey) {
                    log('Không quét được HTML trang đích, sử dụng widget key dự phòng...');
                }
            }

            state.widgetKey = detectedKey || 'wk_b03d125c4cce54f208096e53432a0436';
            state.apiHost = detectedHost;
            log(`Đã kích hoạt Widget Xseo: key=${state.widgetKey}, host=${state.apiHost}`);

            await loadWidgetConfig(state.apiHost, state.widgetKey, targetUrl);

            // Bước 2 & 3: Context + Start cho Trang 1
            log(`Gửi lệnh khởi tạo phiên đếm giờ lên máy chủ Xseo (TaskId=${state.task.taskId})...`);
            const startData = await callWidgetContextAndStart(targetUrl, 'https://www.google.com/');
            log('Máy chủ xác nhận phiên thành công!');

            applyServerTimingFromStart(startData);

            // Nếu đã có hasPage2 mà chưa có targetSecondaryUrl, chuẩn bị sẵn URL Trang 2
            if (state.isTwoPage && !state.stage2Url && state.cachedHtml) {
                state.stage2Url = extractSecondaryUrlFromHtml(state.cachedHtml, targetUrl);
            }

            log(
                `Tổng thời gian đếm ngược: ${state.totalSeconds}s ` +
                `(Trang 1: ${state.page1Seconds}s` +
                `${state.isTwoPage ? ', Trang 2: ' + state.page2Seconds + 's, Mode=' + state.secondPageMode : ''})`
            );

            if (Array.isArray(startData.challenges)) {
                const activeCh = startData.challenges.find((c) => c.stage === state.currentStage && !c.passed);
                if (startData.timerPaused && activeCh) {
                    pendingChallenge = activeCh;
                }
            }

            updateTimerUI();
            startTimers();
            lastHeartbeatTime = Date.now();
            await sendHeartbeat(true);
        } catch (err) {
            log(`Lỗi trong tiến trình: ${err.message || err}`);
            setStatus(`Lỗi: ${err.message || err}`, 'error');
            elements.btnStart.disabled = false;
            state.isCounting = false;
            stopTimers();
        } finally {
            state.isStarting = false;
        }
    }

    // =========================================================================
    // 7. ĐỒNG HỒ & NHỊP TIM (HEARTBEAT) ĐỒNG BỘ 2 CHẶNG
    // =========================================================================
    async function onTimerTick() {
        if (!state.isCounting || state.isCompleted) return;

        const now = Date.now();
        const diffMs = Math.max(0, countdownTargetTime - now);
        state.remainingSeconds = Math.ceil(diffMs / 1000);
        updateTimerUI();

        // Tự động chuyển sang Trang 2 khi hết thời gian Trang 1
        if (
            state.isTwoPage &&
            state.currentStage === 1 &&
            !state.isTransitioningStage &&
            !pendingChallenge &&
            stage1EndTime > 0 &&
            now >= stage1EndTime &&
            (state.stageRemainingSeconds === null || state.stageRemainingSeconds <= 0)
        ) {
            await transitionToStage2();
            return;
        }

        if (now - lastHeartbeatTime >= 1500 && !state.isSendingHeartbeat) {
            lastHeartbeatTime = now;
            await sendHeartbeat(false);
        }

        // Kiểm tra điều kiện hoàn tất cả 2 chặng (nếu có) trước khi gọi /code
        if (diffMs <= 0 && !state.isTransitioningStage) {
            if (state.isTwoPage && state.currentStage === 1) {
                await transitionToStage2();
                return;
            }
            if (pendingChallenge) {
                setStatus('Đang hoàn tất thử thách tương tác trên máy chủ...', 'processing');
                return;
            }
            if (typeof state.serverRemainingSeconds === 'number' && state.serverRemainingSeconds > 0) {
                setStatus(`Đang hoàn tất đồng bộ với máy chủ (${state.serverRemainingSeconds}s)...`, 'processing');
                return;
            }

            state.isCounting = false;
            stopTimers();

            setStatus('Thời gian hoàn tất. Đang gọi API lấy mã xác nhận...', 'processing');
            log('Đã hoàn thành thời gian đếm ngược. Đang lấy mã xác nhận...');
            await claimConfirmationCode();
        }
    }

    async function sendHeartbeat(isPageActive = false, isSeqRetry = false) {
        if (!state.widgetKey || !state.task) return null;
        if (state.isSendingHeartbeat && !isSeqRetry) return null;
        state.isSendingHeartbeat = true;

        try {
            state.heartbeatSeq++;
            const activeUrl = state.activeUrl || state.targetUrl;
            const targetOrigin = new URL(activeUrl).origin;

            let interaction = 'page_active';
            let challengeNonce;
            let isTrusted = false;

            if (pendingChallenge) {
                const cType = pendingChallenge.type || pendingChallenge.challengeType || pendingChallenge.pausedReason || 'scroll_up';
                challengeNonce = pendingChallenge.nonce || pendingChallenge.challengeNonce;
                interaction = cType;
                isTrusted = true;

                if (cType === 'scroll_up') {
                    if (currentScrollY <= 350) {
                        currentScrollY = 4500;
                    } else {
                        currentScrollY -= 250;
                    }
                } else if (cType === 'scroll_down') {
                    if (currentScrollY >= 9000) {
                        currentScrollY = 400;
                    } else {
                        currentScrollY += 250;
                    }
                }
                log(`Đang tự động xử lý thử thách [${cType}] (scrollY=${currentScrollY})...`);
            } else {
                currentScrollY = Math.max(400, Math.min(8000, currentScrollY + (Math.random() > 0.5 ? 20 : -20)));
                interaction = isPageActive ? 'page_active' : 'page_active';
            }

            const payload = {
                taskId: state.task.taskId,
                sessionToken: state.task.sessionToken,
                seq: state.heartbeatSeq,
                currentUrl: activeUrl,
                challengeNonce: challengeNonce,
                visible: true,
                page: state.currentStage,
                scrollY: Math.round(currentScrollY),
                interaction: interaction,
                trusted: isTrusted,
                trustedEventCount: 15,
                dwellInterrupted: false
            };

            const hbRes = await http('POST', `${state.apiHost}/api/v1/widget/${state.widgetKey}/heartbeat`, {
                'Content-Type': 'application/json',
                'Origin': targetOrigin,
                'Referer': activeUrl
            }, JSON.stringify(payload));

            if (hbRes.status >= 400) {
                const errData = hbRes.data || {};
                if (errData.code === 'INVALID_HEARTBEAT_SEQ' && !isSeqRetry) {
                    const serverSeq = Number(errData.details?.serverSeq ?? errData.serverSeq ?? 0);
                    state.heartbeatSeq = Math.max(state.heartbeatSeq, serverSeq);
                    state.isSendingHeartbeat = false;
                    return await sendHeartbeat(isPageActive, true);
                }
                if (FATAL_ERROR_CODES.has(errData.code)) {
                    log(`Máy chủ dừng phiên (${errData.code}): ${errData.message || ''}`);
                    setStatus(`Lỗi phiên: ${errData.message || errData.code}`, 'error');
                    state.isCounting = false;
                    stopTimers();
                    elements.btnStart.disabled = false;
                }
                return null;
            }

            if (hbRes.status === 200 && hbRes.data) {
                const res = hbRes.data;
                state.challengePassed = Boolean(res.challengePassed);

                if (res.targetSecondaryUrl && !state.stage2Url) {
                    state.stage2Url = res.targetSecondaryUrl;
                }
                if (res.secondPageMode) {
                    state.secondPageMode = res.secondPageMode;
                }

                // Đồng bộ thời gian chặng hiện tại & tổng thời gian còn lại từ máy chủ
                const stageRem = Number(
                    res.stageRemainingSeconds ??
                    (state.currentStage === 2 ? res.stage2RemainingSeconds : res.stage1RemainingSeconds)
                );
                if (Number.isFinite(stageRem)) {
                    state.stageRemainingSeconds = Math.max(0, stageRem);
                    if (state.currentStage === 1 && state.isTwoPage) {
                        stage1EndTime = Date.now() + (state.stageRemainingSeconds * 1000);
                    }
                }

                const totalRem = Number(res.remaining ?? res.remainingSeconds ?? res.secondsRemaining);
                if (Number.isFinite(totalRem)) {
                    state.serverRemainingSeconds = Math.max(0, totalRem);
                    const clientDiffSec = Math.ceil(Math.max(0, countdownTargetTime - Date.now()) / 1000);
                    // Nếu chênh lệch lớn hơn 2s hoặc server còn nhiều hơn client, đồng bộ lại
                    if (totalRem > clientDiffSec || Math.abs(totalRem - clientDiffSec) >= 3) {
                        countdownTargetTime = Date.now() + (totalRem * 1000);
                        state.remainingSeconds = totalRem;
                        updateTimerUI();
                    }
                }

                const activeCh =
                    res.activeChallenge ||
                    res.challenge ||
                    (Array.isArray(res.challenges) && res.challenges.find((c) => c.stage === state.currentStage && !c.passed));

                if (res.timerPaused && activeCh) {
                    if (!pendingChallenge || pendingChallenge.nonce !== activeCh.nonce) {
                        log(`Phát hiện thử thách [${activeCh.type || 'challenge'}], tự động giải...`);
                    }
                    pendingChallenge = activeCh;
                } else if (!res.timerPaused) {
                    pendingChallenge = null;
                }

                // Kiểm tra chuyển sang Trang 2 dựa trên phản hồi máy chủ
                if (state.isTwoPage && state.currentStage === 1 && !state.isTransitioningStage) {
                    const serverMovedToStage2 = Number(res.currentStage) === 2;
                    const stage1Done =
                        !res.timerPaused &&
                        !pendingChallenge &&
                        ((Number.isFinite(stageRem) && stageRem <= 0) ||
                            (Number.isFinite(totalRem) && totalRem > 0 && state.page2Seconds > 0 && totalRem <= state.page2Seconds));

                    if (serverMovedToStage2 || stage1Done) {
                        state.isSendingHeartbeat = false;
                        await transitionToStage2();
                        return res;
                    }
                }

                return res;
            }
        } catch (e) {
            return null;
        } finally {
            state.isSendingHeartbeat = false;
        }
        return null;
    }

    // =========================================================================
    // 8. LẤY MÃ XÁC NHẬN (CODE API), TURNSTILE WIDGET & TỰ ĐỘNG ĐIỀN
    // =========================================================================
    function waitForWidgetTurnstile() {
        return new Promise((resolve) => {
            if (!state.turnstileRequired || state.turnstileToken) {
                resolve(state.turnstileToken);
                return;
            }
            if (!state.turnstileSiteKey || !state.turnstileOrigin) {
                resolve('');
                return;
            }

            elements.turnstileBox.style.display = 'block';
            elements.turnstileWrap.innerHTML = '';
            setStatus('Widget yêu cầu xác minh CAPTCHA để cấp mã. Vui lòng tích ô bên dưới.', 'processing');
            log('Đang hiển thị khung Turnstile widget để hoàn tất cấp mã...');

            const iframe = document.createElement('iframe');
            iframe.src = `${state.turnstileOrigin}/widget-turnstile.html?sitekey=${encodeURIComponent(state.turnstileSiteKey)}`;
            iframe.title = 'Xác minh CAPTCHA để nhận mã';
            iframe.style.cssText = 'display:block;width:100%;height:78px;border:0;background:transparent;overflow:hidden;';
            iframe.setAttribute('scrolling', 'no');
            iframe.setAttribute('referrerpolicy', 'strict-origin');
            elements.turnstileWrap.appendChild(iframe);

            if (turnstileMsgHandler) {
                window.removeEventListener('message', turnstileMsgHandler);
            }
            turnstileMsgHandler = (ev) => {
                if (ev.origin !== state.turnstileOrigin || ev.source !== iframe.contentWindow) return;
                const data = ev.data || {};
                if (data.type === 'xseo-turnstile-token' && typeof data.token === 'string' && data.token) {
                    state.turnstileToken = data.token;
                    window.removeEventListener('message', turnstileMsgHandler);
                    turnstileMsgHandler = null;
                    elements.turnstileBox.style.display = 'none';
                    log('Đã nhận token CAPTCHA widget, đang gọi lấy mã...');
                    resolve(data.token);
                }
            };
            window.addEventListener('message', turnstileMsgHandler);
        });
    }

    async function claimConfirmationCode() {
        if (state.turnstileRequired && !state.turnstileToken) {
            await waitForWidgetTurnstile();
        }

        const MAX_RETRIES = 25;
        let attempt = 0;

        while (attempt < MAX_RETRIES) {
            attempt++;
            try {
                if (state.isTwoPage && state.currentStage === 1) {
                    await transitionToStage2();
                }

                const activeUrl = state.activeUrl || state.targetUrl;
                const targetOrigin = new URL(activeUrl).origin;
                const payload = {
                    taskId: state.task?.taskId,
                    sessionToken: state.task?.sessionToken,
                    turnstileToken: state.turnstileToken || undefined
                };

                const res = await http('POST', `${state.apiHost}/api/v1/widget/${state.widgetKey}/code`, {
                    'Content-Type': 'application/json',
                    'Origin': targetOrigin,
                    'Referer': activeUrl
                }, JSON.stringify(payload));

                if (res.status === 200 && res.data && res.data.code) {
                    const code = String(res.data.code).trim();
                    state.retrievedCode = code;
                    state.isCompleted = true;

                    elements.codeDisplay.textContent = code;
                    elements.codeBox.style.display = 'block';
                    setStatus(`THÀNH CÔNG: ĐÃ LẤY ĐƯỢC MÃ [${code}]`, 'success');
                    log(`ĐÃ NHẬN MÃ XÁC NHẬN XSEO CHÍNH XÁC: ${code}`);

                    if (typeof GM_setClipboard !== 'undefined') {
                        GM_setClipboard(code);
                        log('Đã sao chép mã vào bộ nhớ tạm.');
                    }

                    if (state.autoSubmit) {
                        fillCodeAndSubmit(code);
                    }
                    return;
                }

                const msg = res.data?.message || '';
                if (/CAPTCHA|Turnstile/i.test(msg)) {
                    state.turnstileRequired = true;
                    state.turnstileToken = '';
                    await waitForWidgetTurnstile();
                    continue;
                }

                log(`Máy chủ thông báo: "${msg || 'Chưa đủ thời gian'}". Đang gửi nhịp tim Trang ${state.currentStage} (Lần ${attempt}/${MAX_RETRIES})...`);
                setStatus(`Đang đồng bộ thời gian Trang ${state.currentStage} (${attempt}/${MAX_RETRIES})...`, 'processing');

                await sendHeartbeat(false);
                await new Promise((r) => setTimeout(r, 1500));
            } catch (netErr) {
                log(`Lỗi mạng khi gọi cấp mã (Lần ${attempt}): ${netErr.message || netErr}`);
                await new Promise((r) => setTimeout(r, 1500));
            }
        }

        log('Không thể lấy mã sau khi đã bù thời gian. Vui lòng bấm [Bắt đầu Bypass] lại.');
        setStatus('Lỗi: Máy chủ chưa cấp mã sau khi đã bù thời gian.', 'error');
        elements.btnStart.disabled = false;
    }

    // =========================================================================
    // 9. TỰ ĐỘNG ĐIỀN MÃ VÀ BẤM NÚT XÁC NHẬN
    // =========================================================================
    function findSubmitButton() {
        const buttons = Array.from(document.querySelectorAll('button'));
        return buttons.find((b) => b.textContent && b.textContent.includes('Xác nhận mã'));
    }

    function fillCodeAndSubmit(code) {
        log(`Đang tự động nhập mã [${code}] vào ô xác nhận...`);

        const input =
            document.getElementById('confirm-code') ||
            document.querySelector('input[inputmode="numeric"]') ||
            document.querySelector('input[placeholder*="Mã 6 số"]') ||
            document.querySelector('input[placeholder*="mã xác nhận"]');

        if (!input) {
            log('Chưa tìm thấy ô nhập mã trên giao diện.');
            return;
        }

        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        nativeSetter.call(input, code);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        log('Đã điền mã xác nhận thành công.');

        stopSubmitWatcher();
        let waitTicks = 0;
        let warnedWaiting = false;

        submitWatchInterval = setInterval(() => {
            waitTicks++;
            const submitBtn = findSubmitButton();
            if (submitBtn && !submitBtn.disabled) {
                stopSubmitWatcher();
                log('Đang tự động nhấn nút [Xác nhận mã] để mở khóa link đích...');
                submitBtn.click();
                return;
            }
            if (!warnedWaiting && waitTicks >= 2) {
                warnedWaiting = true;
                log('Nút [Xác nhận mã] đang chờ hoàn tất CAPTCHA / Turnstile trên trang. Sau khi tích xong hệ thống sẽ tự bấm.');
            }
            if (waitTicks >= 120) {
                stopSubmitWatcher();
            }
        }, 500);
    }

    // =========================================================================
    // 10. REACT FIBER SCANNER
    // =========================================================================
    function scanReactFiber() {
        if (state.task && state.task.taskId && state.task.sessionToken) return state.task;

        const candidates = [
            document.getElementById('confirm-code'),
            document.querySelector('input[inputmode="numeric"]'),
            document.querySelector('input[placeholder*="Mã 6 số"]'),
            document.querySelector('main'),
            document.getElementById('root'),
            document.body
        ].filter(Boolean);

        for (const el of candidates) {
            const fiberKey = Object.keys(el).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
            if (!fiberKey) continue;

            let curr = el[fiberKey];
            let depth = 0;
            while (curr && depth < 60) {
                let hook = curr.memoizedState;
                while (hook) {
                    const s = hook.memoizedState;
                    if (s && typeof s === 'object' && s.taskId && s.sessionToken) {
                        return s;
                    }
                    hook = hook.next;
                }
                const p = curr.memoizedProps;
                if (p) {
                    if (p.taskId && p.sessionToken) return p;
                    if (p.task && p.task.taskId && p.task.sessionToken) return p.task;
                }
                curr = curr.return;
                depth++;
            }
        }
        return null;
    }

    function scanAndSyncTaskState() {
        const fiberTask = scanReactFiber();
        if (fiberTask) {
            onTaskResolved(fiberTask);
            return;
        }

        if (!state.keyword) {
            const kwEl = document.querySelector('figure[aria-label*="Google"] bdi, figcaption bdi, bdi');
            if (kwEl && kwEl.textContent.trim()) {
                const kw = kwEl.textContent.trim();
                if (kw.length > 1 && !kw.includes('http')) {
                    state.keyword = kw;
                    state.trafficType = 'search';
                    elements.taskTypeBadge.textContent = 'SEARCH';
                    elements.taskTypeBadge.className = 'az-badge az-badge-green';
                    elements.keywordText.textContent = `Từ khóa: "${kw}"`;
                    elements.keywordGroup.style.display = 'block';
                }
            }
        }
    }

    // =========================================================================
    // 11. BẮT GÓI MẠNG TRÊN unsafeWindow (HOOK FETCH & XHR)
    // =========================================================================
    function handleInterceptedUrl(url, data) {
        if (!url || !data) return;
        if (url.includes('/open') || url.includes('/change')) {
            if (data.taskId && data.sessionToken) {
                onTaskResolved(data);
            } else if (data.mode === 'direct' && data.destinationUrl) {
                onDestinationUrlFound(data.destinationUrl);
            }
        }
        if (url.includes('/submit') || url.includes('/report')) {
            if (data.destinationUrl) {
                onDestinationUrlFound(data.destinationUrl);
            }
        }
    }

    const originalFetch = targetWin.fetch;
    if (typeof originalFetch === 'function') {
        targetWin.fetch = async function (...args) {
            const response = await originalFetch.apply(this, args);
            try {
                const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url);
                if (url && (url.includes('/open') || url.includes('/change') || url.includes('/submit') || url.includes('/report'))) {
                    const clone = response.clone();
                    clone.json().then((data) => handleInterceptedUrl(url, data)).catch(() => {});
                }
            } catch (e) {}
            return response;
        };
    }

    if (targetWin.XMLHttpRequest && targetWin.XMLHttpRequest.prototype) {
        const origOpen = targetWin.XMLHttpRequest.prototype.open;
        const origSend = targetWin.XMLHttpRequest.prototype.send;
        targetWin.XMLHttpRequest.prototype.open = function (method, url, ...rest) {
            this._azUrl = typeof url === 'string' ? url : String(url || '');
            return origOpen.apply(this, [method, url, ...rest]);
        };
        targetWin.XMLHttpRequest.prototype.send = function (...args) {
            this.addEventListener('load', function () {
                try {
                    const url = this._azUrl || '';
                    if (url && (url.includes('/open') || url.includes('/change') || url.includes('/submit') || url.includes('/report'))) {
                        const data = JSON.parse(this.responseText);
                        handleInterceptedUrl(url, data);
                    }
                } catch (e) {}
            });
            return origSend.apply(this, args);
        };
    }

    function onTaskResolved(data) {
        if (!data || !data.taskId) return;
        const isSameTask = state.task && state.task.taskId === data.taskId && state.task.sessionToken === data.sessionToken;
        if (isSameTask) return;

        state.task = data;
        const ins = data.instructions || {};
        state.trafficType = ins.trafficType || state.trafficType || 'unknown';
        state.keyword = ins.keyword || state.keyword || '';
        if (ins.targetSecondaryUrl) {
            state.stage2Url = ins.targetSecondaryUrl;
        }

        log(`ĐÃ KẾT NỐI NHIỆM VỤ THÀNH CÔNG: Loại=${state.trafficType.toUpperCase()}, TaskId=${data.taskId}`);
        elements.taskTypeBadge.textContent = state.trafficType.toUpperCase();
        setStatus(`Đã nhận nhiệm vụ (${state.trafficType.toUpperCase()}). Sẵn sàng bypass.`, 'default');

        if (state.trafficType === 'direct') {
            elements.taskTypeBadge.className = 'az-badge az-badge-blue';
            const directUrl = ins.directTargetUrl || '';
            if (directUrl) {
                elements.inputUrl.value = directUrl;
                log(`Phát hiện Direct URL tự động: ${directUrl}`);
                if (state.autoStart && !state.isCounting && !state.isStarting) {
                    setTimeout(startBypassProcess, 800);
                }
            }
        } else if (state.trafficType === 'search') {
            elements.taskTypeBadge.className = 'az-badge az-badge-green';
            elements.keywordText.textContent = `Từ khóa: "${state.keyword}"`;
            elements.keywordGroup.style.display = 'block';
            log(`Nhiệm vụ Search [${state.keyword}]: Vui lòng nhập link website nhiệm vụ.`);
        } else if (state.trafficType === 'social') {
            elements.taskTypeBadge.className = 'az-badge az-badge-purple';
            if (ins.visitUrl) {
                elements.inputUrl.value = ins.visitUrl;
                log(`Phát hiện Social URL tự động: ${ins.visitUrl}`);
                if (state.autoStart && !state.isCounting && !state.isStarting) {
                    setTimeout(startBypassProcess, 800);
                }
            }
        }
    }

    function onDestinationUrlFound(destUrl) {
        state.destinationUrl = destUrl;
        log(`ĐÃ TÌM THẤY LINK ĐÍCH: ${destUrl}`);

        if (TARGET_DEST_PATTERN.test(destUrl)) {
            log('XÁC NHẬN: Link đích ĐẠT CHUẨN https://pub.cryptolinkforearn.com/finish/?code=____');
        }
        elements.destLink.href = destUrl;
        elements.destLink.textContent = destUrl;
        elements.destBox.style.display = 'block';
        setStatus('HOÀN THÀNH TOÀN BỘ BYPASS!', 'success');
    }

    // =========================================================================
    // 12. GIAO DIỆN NGƯỜI DÙNG (FLOATING CONTROL PANEL)
    // =========================================================================
    const style = document.createElement('style');
    style.textContent = `
        #az-bypass-panel {
            position: fixed;
            bottom: 20px;
            right: 20px;
            width: 380px;
            max-width: calc(100vw - 30px);
            background: #090d16;
            color: #f1f5f9;
            border: 1px solid #1e293b;
            border-radius: 14px;
            box-shadow: 0 20px 40px rgba(0, 0, 0, 0.6);
            font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 13px;
            z-index: 2147483647;
            overflow: hidden;
            transition: all 0.25s ease;
        }
        #az-bypass-panel.minimized {
            width: auto;
            border-radius: 24px;
        }
        #az-bypass-panel.minimized #az-body {
            display: none;
        }
        #az-header {
            padding: 12px 16px;
            background: linear-gradient(135deg, #0f172a, #1e1b4b);
            display: flex;
            align-items: center;
            justify-content: space-between;
            border-bottom: 1px solid #1e293b;
            cursor: pointer;
            user-select: none;
        }
        #az-title {
            display: flex;
            align-items: center;
            gap: 8px;
            font-weight: 700;
            font-size: 14px;
            color: #38bdf8;
        }
        .az-dot {
            width: 8px;
            height: 8px;
            background: #10b981;
            border-radius: 50%;
            box-shadow: 0 0 8px #10b981;
        }
        .az-btn-icon {
            background: transparent;
            border: none;
            color: #94a3b8;
            cursor: pointer;
            padding: 4px;
            border-radius: 4px;
            font-size: 16px;
            line-height: 1;
        }
        .az-btn-icon:hover {
            color: #fff;
            background: #334155;
        }
        #az-body {
            padding: 14px;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }
        .az-badge {
            display: inline-block;
            padding: 2px 8px;
            border-radius: 6px;
            font-size: 11px;
            font-weight: 700;
            text-transform: uppercase;
        }
        .az-badge-blue { background: #1e3a8a; color: #93c5fd; }
        .az-badge-green { background: #064e3b; color: #6ee7b7; }
        .az-badge-purple { background: #581c87; color: #d8b4fe; }
        .az-badge-gray { background: #1e293b; color: #94a3b8; }
        .az-status-bar {
            padding: 8px 12px;
            border-radius: 8px;
            font-size: 12px;
            line-height: 1.4;
            background: #1e293b;
            color: #94a3b8;
        }
        .az-status-bar.success { background: #064e3b; color: #34d399; }
        .az-status-bar.error { background: #450a0a; color: #f87171; }
        .az-status-bar.processing { background: #1e3a8a; color: #60a5fa; }
        .az-input {
            width: 100%;
            box-sizing: border-box;
            background: #0f172a;
            border: 1px solid #334155;
            color: #f8fafc;
            padding: 8px 12px;
            border-radius: 8px;
            font-size: 13px;
            outline: none;
            transition: border-color 0.15s;
        }
        .az-input:focus { border-color: #38bdf8; }
        .az-btn {
            border: none;
            border-radius: 8px;
            padding: 9px 14px;
            font-weight: 600;
            font-size: 13px;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            transition: all 0.15s ease;
        }
        .az-btn-primary {
            background: linear-gradient(135deg, #0284c7, #2563eb);
            color: #fff;
        }
        .az-btn-primary:hover:not(:disabled) {
            opacity: 0.92;
            transform: translateY(-1px);
        }
        .az-btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
        .az-btn-secondary {
            background: #1e293b;
            color: #cbd5e1;
            border: 1px solid #334155;
        }
        .az-btn-secondary:hover:not(:disabled) { background: #334155; color: #fff; }
        #az-progress-box {
            display: none;
            background: #0f172a;
            border: 1px solid #1e293b;
            border-radius: 8px;
            padding: 10px;
        }
        .az-progress-track {
            width: 100%;
            height: 6px;
            background: #1e293b;
            border-radius: 3px;
            overflow: hidden;
            margin-top: 6px;
        }
        .az-progress-fill {
            height: 100%;
            width: 0%;
            background: linear-gradient(90deg, #38bdf8, #10b981);
            transition: width 0.3s ease;
        }
        #az-turnstile-box {
            display: none;
            background: #0f172a;
            border: 1px solid #f59e0b;
            border-radius: 8px;
            padding: 8px;
        }
        #az-code-box, #az-dest-box {
            display: none;
            padding: 10px;
            border-radius: 8px;
            text-align: center;
        }
        #az-code-box {
            background: #064e3b;
            border: 1px solid #059669;
        }
        #az-dest-box {
            background: #172554;
            border: 1px solid #3b82f6;
        }
        .az-code-text {
            font-family: ui-monospace, monospace;
            font-size: 22px;
            font-weight: 800;
            letter-spacing: 3px;
            color: #34d399;
            margin: 4px 0;
            user-select: all;
        }
        .az-dest-text {
            word-break: break-all;
            font-size: 12px;
            color: #93c5fd;
            text-decoration: underline;
            display: block;
            margin: 6px 0;
        }
        #az-log-area {
            background: #020617;
            border: 1px solid #1e293b;
            border-radius: 6px;
            padding: 8px;
            font-family: ui-monospace, monospace;
            font-size: 11px;
            color: #94a3b8;
            max-height: 100px;
            overflow-y: auto;
            white-space: pre-wrap;
            word-break: break-all;
        }
        .az-chk-label {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 12px;
            color: #94a3b8;
            cursor: pointer;
        }
    `;
    (document.head || document.documentElement).appendChild(style);

    const panel = document.createElement('div');
    panel.id = 'az-bypass-panel';
    panel.innerHTML = `
        <div id="az-header">
            <div id="az-title">
                <span class="az-dot"></span>
                <span>${SCRIPT_NAME} <span style="font-size:10px;color:#94a3b8">v${VERSION}</span></span>
            </div>
            <button class="az-btn-icon" id="az-btn-toggle" title="Thu nhỏ / Mở rộng">−</button>
        </div>
        <div id="az-body">
            <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="font-size:12px;color:#94a3b8;">Shortlink: <b>${CURRENT_ALIAS || 'Chờ mở'}</b></span>
                <span class="az-badge az-badge-gray" id="az-task-badge">ĐANG QUÉT</span>
            </div>

            <div id="az-keyword-group" style="display:none;background:#1e293b;padding:6px 10px;border-radius:6px;font-size:12px;color:#38bdf8;">
                <span id="az-keyword-text"></span>
            </div>

            <div class="az-status-bar" id="az-status-text">Đang nhận diện phiên nhiệm vụ...</div>

            <div>
                <div style="display:flex;justify-content:space-between;font-size:12px;color:#cbd5e1;margin-bottom:4px;">
                    <span>URL Web nhiệm vụ:</span>
                </div>
                <input type="text" class="az-input" id="az-input-url" placeholder="Dán link website nhiệm vụ vào đây...">
            </div>

            <div style="display:flex;gap:8px;">
                <button class="az-btn az-btn-primary" id="az-btn-start" style="flex:2;">
                    ▶ Bắt đầu Bypass
                </button>
                <button class="az-btn az-btn-secondary" id="az-btn-change" style="flex:1;" title="Đổi nhiệm vụ khác">
                    🔄 Đổi
                </button>
            </div>

            <div id="az-progress-box">
                <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;">
                    <span id="az-stage-text">Đang đếm thời gian giữ tab...</span>
                    <span id="az-time-text">90s</span>
                </div>
                <div class="az-progress-track">
                    <div class="az-progress-fill" id="az-progress-fill"></div>
                </div>
            </div>

            <div id="az-turnstile-box">
                <div style="font-size:11px;color:#fbbf24;font-weight:700;margin-bottom:4px;">XÁC MINH WIDGET CAPTCHA:</div>
                <div id="az-turnstile-wrap"></div>
            </div>

            <div id="az-code-box">
                <div style="font-size:11px;color:#6ee7b7;font-weight:700;">MÃ XÁC NHẬN XSEO:</div>
                <div class="az-code-text" id="az-code-display">------</div>
                <button class="az-btn az-btn-secondary" id="az-btn-copy-code" style="width:100%;padding:4px;font-size:11px;">
                    📋 Sao chép mã
                </button>
            </div>

            <div id="az-dest-box">
                <div style="font-size:11px;color:#93c5fd;font-weight:700;">LINK ĐÍCH MỞ KHÓA:</div>
                <a class="az-dest-text" id="az-dest-link" target="_blank" rel="noopener noreferrer"></a>
                <div style="display:flex;gap:6px;margin-top:6px;">
                    <button class="az-btn az-btn-secondary" id="az-btn-copy-dest" style="flex:1;padding:4px;font-size:11px;">Copy link</button>
                    <button class="az-btn az-btn-primary" id="az-btn-open-dest" style="flex:1;padding:4px;font-size:11px;">Mở link đích</button>
                </div>
            </div>

            <label class="az-chk-label">
                <input type="checkbox" id="az-chk-submit" checked>
                Tự động nhập mã & bấm xác nhận
            </label>

            <div id="az-log-area">Khởi tạo Azlink Bypass v${VERSION} thành công.\n</div>
        </div>
    `;

    function mountPanel() {
        if (!document.body) {
            document.addEventListener('DOMContentLoaded', mountPanel, { once: true });
            return;
        }
        document.body.appendChild(panel);
    }
    mountPanel();

    const elements = {
        panel: panel,
        header: panel.querySelector('#az-header'),
        btnToggle: panel.querySelector('#az-btn-toggle'),
        taskTypeBadge: panel.querySelector('#az-task-badge'),
        keywordGroup: panel.querySelector('#az-keyword-group'),
        keywordText: panel.querySelector('#az-keyword-text'),
        statusText: panel.querySelector('#az-status-text'),
        inputUrl: panel.querySelector('#az-input-url'),
        btnStart: panel.querySelector('#az-btn-start'),
        btnChange: panel.querySelector('#az-btn-change'),
        progressContainer: panel.querySelector('#az-progress-box'),
        stageText: panel.querySelector('#az-stage-text'),
        timeText: panel.querySelector('#az-time-text'),
        progressFill: panel.querySelector('#az-progress-fill'),
        turnstileBox: panel.querySelector('#az-turnstile-box'),
        turnstileWrap: panel.querySelector('#az-turnstile-wrap'),
        codeBox: panel.querySelector('#az-code-box'),
        codeDisplay: panel.querySelector('#az-code-display'),
        btnCopyCode: panel.querySelector('#az-btn-copy-code'),
        destBox: panel.querySelector('#az-dest-box'),
        destLink: panel.querySelector('#az-dest-link'),
        btnCopyDest: panel.querySelector('#az-btn-copy-dest'),
        btnOpenDest: panel.querySelector('#az-btn-open-dest'),
        chkSubmit: panel.querySelector('#az-chk-submit'),
        logArea: panel.querySelector('#az-log-area')
    };

    function log(msg) {
        const time = new Date().toLocaleTimeString();
        if (elements.logArea) {
            elements.logArea.textContent += `[${time}] ${msg}\n`;
            elements.logArea.scrollTop = elements.logArea.scrollHeight;
        }
        console.log(`[${SCRIPT_NAME}] ${msg}`);
    }

    function setStatus(text, tone = 'default') {
        if (!elements.statusText) return;
        elements.statusText.textContent = text;
        elements.statusText.className = 'az-status-bar ' + (tone || '');
    }

    function updateTimerUI() {
        if (!elements.timeText || !elements.progressFill) return;
        elements.timeText.textContent = `${state.remainingSeconds}s`;
        const denom = Math.max(1, state.totalSeconds);
        const pct = Math.max(0, Math.min(100, Math.round(((denom - state.remainingSeconds) / denom) * 100)));
        elements.progressFill.style.width = `${pct}%`;
        const stageLabel = state.isTwoPage ? `Trang ${state.currentStage}/2` : 'Trang 1/1';
        elements.stageText.textContent = `${stageLabel} · Còn ${state.remainingSeconds}s...`;
    }

    elements.btnToggle.addEventListener('click', () => {
        panel.classList.toggle('minimized');
        elements.btnToggle.textContent = panel.classList.contains('minimized') ? '+' : '−';
    });

    elements.btnStart.addEventListener('click', () => {
        startBypassProcess();
    });

    elements.btnChange.addEventListener('click', () => {
        const changeBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent && b.textContent.includes('Đổi nhiệm vụ'));
        if (changeBtn && !changeBtn.disabled) {
            log('Đang bấm nút [Đổi nhiệm vụ] trên trang...');
            resetRunState();
            state.task = null;
            elements.btnStart.disabled = false;
            changeBtn.click();
        } else {
            log('Nút [Đổi nhiệm vụ] trên trang chưa khả dụng.');
        }
    });

    elements.btnCopyCode.addEventListener('click', () => {
        if (state.retrievedCode && typeof GM_setClipboard !== 'undefined') {
            GM_setClipboard(state.retrievedCode);
            log('Đã sao chép mã xác nhận.');
        }
    });

    elements.btnCopyDest.addEventListener('click', () => {
        if (state.destinationUrl && typeof GM_setClipboard !== 'undefined') {
            GM_setClipboard(state.destinationUrl);
            log('Đã sao chép link đích.');
        }
    });

    elements.btnOpenDest.addEventListener('click', () => {
        if (state.destinationUrl) {
            window.open(state.destinationUrl, '_blank');
        }
    });

    elements.chkSubmit.addEventListener('change', (e) => {
        state.autoSubmit = e.target.checked;
    });

    setInterval(() => {
        if (!state.task) {
            scanAndSyncTaskState();
            const continueBtn = Array.from(document.querySelectorAll('button')).find(
                (b) => b.textContent && b.textContent.includes('Tiếp tục') && !b.textContent.includes('Đang xử lý')
            );
            if (continueBtn && !continueBtn.disabled) {
                log('Phát hiện nút [Tiếp tục] đã sẵn sàng, tự động nhấn...');
                continueBtn.click();
            }
        }
    }, 1000);
})();
