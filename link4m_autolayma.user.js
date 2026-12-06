// ==UserScript==
// @name         Link4M Auto Open Bypass Link (All Domains)
// @namespace    http://tampermonkey.net/
// @version      1.1
// @description  Tự động mở link khi #rurl xuất hiện trong Link4m (Bypass)
// @match        *://link4m.org/go/*
// @match        *://*.link4m.org/go/*
// @match        *://link4m.net/go/*
// @match        *://*.link4m.net/go/*
// @match        *://link4m.com/go/*
// @match        *://*.link4m.com/go/*
// @match        *://link4m.co/go/*
// @match        *://*.link4m.co/go/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';

    let hasRedirected = false;
    const shadowRoots = new WeakMap();

    // Lưu lại tham chiếu ShadowRoot ngay khi được tạo (hỗ trợ cả mode open lẫn closed)
    const origAttachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
        const root = origAttachShadow.call(this, init);
        shadowRoots.set(this, root);
        return root;
    };

    function checkAndOpenLink() {
        if (hasRedirected) return;

        const host = document.querySelector('#l4m-bypass-host');
        if (!host) return;

        const root = host.shadowRoot || shadowRoots.get(host);
        if (!root) return;

        const resultBox = root.querySelector('#result');
        const rurlEl = root.querySelector('#rurl');

        if (rurlEl) {
            const targetUrl = rurlEl.textContent.trim();
            const isReady = !resultBox || resultBox.classList.contains('on');

            if (isReady && /^https?:\/\//i.test(targetUrl)) {
                hasRedirected = true;
                console.log('[Link4M Auto Open] Đang mở:', targetUrl);

                // Chuyển hướng trực tiếp trên tab hiện tại (không bị trình duyệt chặn popup)
                window.location.href = targetUrl;
            }
        }
    }

    // Quét liên tục mỗi 250ms
    const interval = setInterval(() => {
        if (hasRedirected) {
            clearInterval(interval);
            return;
        }
        checkAndOpenLink();
    }, 250);
})();
