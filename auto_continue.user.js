// ==UserScript==
// @name         Auto Click Complete - Cryptolinkforearn
// @namespace    http://tampermonkey.net/
// @version      3.0
// @description  Cuộn khung IconCaptcha sát mép trên, xuyên Shadow DOM click Xác minh, Continue và Confirm & Claim
// @match        https://pub.cryptolinkforearn.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    let verifyClicked = false;
    let continueClicked = false;
    let confirmClaimClicked = false;
    let captchaScrolled = false;

    // Hàm duyệt toàn bộ DOM kể cả Shadow DOM và iframe cùng domain
    function getAllInteractiveButtons(root = document) {
        const results = [];

        function traverse(node) {
            if (!node) return;

            if (node.nodeType === Node.ELEMENT_NODE) {
                const tag = node.tagName.toLowerCase();
                if (tag === 'button' || tag === 'sakuga-button' || node.getAttribute('role') === 'button') {
                    results.push(node);
                }
                if (node.shadowRoot) {
                    traverse(node.shadowRoot);
                }
                if (tag === 'iframe') {
                    try {
                        if (node.contentDocument) traverse(node.contentDocument);
                    } catch (e) {}
                }
            }

            const children = node.children || node.childNodes;
            for (let i = 0; i < children.length; i++) {
                traverse(children[i]);
            }
        }

        traverse(root);
        return results;
    }

    // Kiểm tra nút có đang bị khóa (disabled) hoặc ẩn không
    function isButtonReady(el) {
        if (!el) return false;
        if (el.disabled || el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
            return false;
        }
        // Nếu là <sakuga-button>, kiểm tra thêm <button> bên trong shadowRoot
        if (el.shadowRoot) {
            const innerBtn = el.shadowRoot.querySelector('button');
            if (innerBtn && (innerBtn.disabled || innerBtn.hasAttribute('disabled'))) {
                return false;
            }
        }
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return false;
        }
        return el.offsetParent !== null || style.position === 'fixed';
    }

    // Click đồng thời cả nút bên trong Shadow DOM lẫn thẻ vỏ ngoài
    function triggerClick(el) {
        if (!el) return;
        const target = (el.shadowRoot && el.shadowRoot.querySelector('button')) || el;

        ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(type => {
            target.dispatchEvent(new MouseEvent(type, {
                view: window,
                bubbles: true,
                cancelable: true,
                composed: true
            }));
        });

        if (typeof target.click === 'function') {
            target.click();
        }
    }

    // 0. TỰ ĐỘNG CUỘN KHUNG ICONCAPTCHA LÊN SÁT ĐỈNH MÀN HÌNH
    function autoScrollCaptcha() {
        const captchaBox = document.querySelector('section[class*="IconCaptcha_dialog"], [class*="IconCaptcha_dialog"]');
        if (!captchaBox) {
            captchaScrolled = false;
            return;
        }
        if (captchaScrolled) return;

        const style = getComputedStyle(captchaBox);
        if (style.display !== 'none' && style.visibility !== 'hidden') {
            captchaScrolled = true;
            const rect = captchaBox.getBoundingClientRect();
            const targetY = window.scrollY + rect.top - 10;
            window.scrollTo({
                top: Math.max(0, targetY),
                behavior: 'smooth'
            });
        }
    }

    // Quét và xử lý các nút
    function scanAndClick() {
        autoScrollCaptcha();

        const buttons = getAllInteractiveButtons(document);

        for (const btn of buttons) {
            const text = (btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
            if (!text || !isButtonReady(btn)) continue;

            // 1. Nút "Xác minh để tiếp tục" / "Verify to continue"
            if (!verifyClicked && (text.includes('xác minh để tiếp tục') || text.includes('verify to continue'))) {
                verifyClicked = true;
                triggerClick(btn);
                setTimeout(() => { verifyClicked = false; }, 2500);
                break;
            }

            // 2. Nút "Continue" trong IconCaptcha
            if (!continueClicked && (text === 'continue' || text.startsWith('continue'))) {
                // Đảm bảo nút thuộc khu vực IconCaptcha hoặc có icon mũi tên đi tiếp
                const inCaptchaFooter = btn.closest('[class*="IconCaptcha_footer"]') || btn.querySelector('.fa-arrow-right');
                if (inCaptchaFooter) {
                    continueClicked = true;
                    triggerClick(btn);
                    setTimeout(() => { continueClicked = false; }, 2500);
                    break;
                }
            }

            // 3. Nút "Confirm & Claim Reward"
            if (!confirmClaimClicked && text.includes('confirm & claim reward')) {
                confirmClaimClicked = true;
                triggerClick(btn);
                setTimeout(() => { confirmClaimClicked = false; }, 2500);
                break;
            }
        }
    }

    setInterval(scanAndClick, 400);
})();
