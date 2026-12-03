// ==UserScript==
// @name         Auto Key & Tab Cleaner - CryptolinkForEarn
// @namespace    http://tampermonkey.net/
// @version      1.1
// @description  Tự động Get Key, Open key page, Copy đúng mã Key, đóng tab lấy key, dán Confirm và đóng các tab cũ
// @match        https://cryptolinkforearn.com/*
// @grant        window.close
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_setClipboard
// @grant        GM_addValueChangeListener
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const TAB_ID = Date.now() + '_' + Math.random().toString(36).slice(2);
    let hasClickedGet = false;
    let hasClickedOpenKey = false;
    let hasConfirmed = false;

    // Lắng nghe lệnh đóng tất cả tab cryptolinkforearn.com/* khác khi tab hiện tại bấm Confirm
    GM_addValueChangeListener('clf_close_others', function (name, oldVal, newVal, remote) {
        if (remote && newVal && newVal.keepTabId !== TAB_ID) {
            window.close();
        }
    });

    function broadcastCloseOtherTabs() {
        GM_setValue('clf_close_others', {
            keepTabId: TAB_ID,
            ts: Date.now()
        });
    }

    // =========================================================
    // TRANG 1: Trang nhập key (#get, #open-key, #code, #confirm)
    // =========================================================
    const getBtn = document.getElementById('get');
    const openKeyLink = document.getElementById('open-key');
    const codeInput = document.getElementById('code');
    const confirmBtn = document.getElementById('confirm');

    if (getBtn && codeInput && confirmBtn) {
        // 1. Tự động bấm "Get Key" 1 lần duy nhất khi thấy lần đầu
        setTimeout(() => {
            if (!hasClickedGet && !getBtn.classList.contains('off')) {
                hasClickedGet = true;
                getBtn.click();
            }
        }, 400);

        // 1b. Theo dõi nút "Open key page" (#open-key), hiện ra là bấm ngay
        if (openKeyLink) {
            const checkAndClickOpenKey = () => {
                if (hasClickedOpenKey) return;
                const href = openKeyLink.getAttribute('href');
                const isVisible = !openKeyLink.hidden && openKeyLink.offsetParent !== null;
                if (isVisible && href && href !== '#') {
                    hasClickedOpenKey = true;
                    openKeyLink.click();
                }
            };

            const openKeyObserver = new MutationObserver(checkAndClickOpenKey);
            openKeyObserver.observe(openKeyLink, {
                attributes: true,
                attributeFilter: ['hidden', 'href', 'style', 'class']
            });
            checkAndClickOpenKey();
        }

        // Đóng toàn bộ tab cryptolinkforearn.com/* trước đó khi bấm Confirm
        confirmBtn.addEventListener('click', () => {
            if (codeInput.value.trim()) {
                broadcastCloseOtherTabs();
            }
        });

        // Hàm điền key và tự bấm Confirm
        const submitKey = (key) => {
            if (!key || hasConfirmed) return;
            hasConfirmed = true;
            codeInput.value = key.trim();
            codeInput.dispatchEvent(new Event('input', { bubbles: true }));
            codeInput.dispatchEvent(new Event('change', { bubbles: true }));

            setTimeout(() => {
                broadcastCloseOtherTabs();
                confirmBtn.click();
            }, 250);
        };

        // Nhận key từ tab Get Key gửi sang và tự dán + Confirm
        GM_addValueChangeListener('clf_key_data', function (name, oldVal, newVal, remote) {
            if (remote && newVal && newVal.key) {
                submitKey(newVal.key);
            }
        });

        return;
    }

    // =========================================================
    // TRANG 2: Trang hiển thị key (có nút #copy "SAO CHÉP KEY")
    // =========================================================
    function extractPureKey(rawText) {
        if (!rawText) return '';
        // Loại bỏ tiêu đề "KEY KÍCH HOẠT HACK" và các ký tự không phải chữ/số
        const cleaned = rawText
            .replace(/key\s*kích\s*hoạt\s*hack/gi, '')
            .replace(/[^A-Z0-9]/gi, '')
            .trim();
        // Lọc chuỗi mã key in hoa + số dài từ 12 ký tự trở lên
        const match = cleaned.match(/[A-Z0-9]{12,}/i);
        return match ? match[0] : cleaned;
    }

    const copyObserver = new MutationObserver(() => {
        const copyBtn = document.getElementById('copy');
        if (!copyBtn) return;

        copyObserver.disconnect();
        copyBtn.click();

        setTimeout(async () => {
            let rawText = '';

            try {
                rawText = await navigator.clipboard.readText();
            } catch (e) {}

            if (!rawText) {
                const keyBox = document.querySelector('.key-box');
                if (keyBox) {
                    // Lấy riêng phần tử chứa key hoặc bỏ thẻ tiêu đề đầu tiên trong .key-box
                    const clone = keyBox.cloneNode(true);
                    const labelEl = clone.querySelector('p, span, small, .label, .eyebrow');
                    if (labelEl && /kích hoạt/i.test(labelEl.textContent)) {
                        labelEl.remove();
                    }
                    rawText = clone.innerText;
                }
            }

            const pureKey = extractPureKey(rawText);

            if (pureKey) {
                // Ghi đè lại clipboard bằng đúng mã key sạch
                try {
                    GM_setClipboard(pureKey, 'text');
                } catch (e) {}

                GM_setValue('clf_key_data', {
                    key: pureKey,
                    ts: Date.now()
                });
            }

            setTimeout(() => {
                window.close();
            }, 200);
        }, 300);
    });

    copyObserver.observe(document.body, { childList: true, subtree: true });
})();
