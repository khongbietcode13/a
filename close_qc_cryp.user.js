// ==UserScript==
// @name         Auto Close Ads - CryptoLinkForEarn-6.2
// @namespace    http://tampermonkey.net/
// @version      6.2
// @description  Tự đóng quảng cáo, phím tắt Alt+0/1/2/3/4/5/6, hiển thị Limit và Tự động chuyển hướng trang chủ
// @author       You
// @match        https://cryptolinkforearn.com/*
// @match        https://*.cryptolinkforearn.com/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';

    // ==========================================
    // 0. TỰ ĐỘNG CHUYỂN HƯỚNG SANG TRANG LINKS
    // ==========================================
    const currentUrl = window.location.href.split('?')[0].split('#')[0];
    if (currentUrl === 'https://cryptolinkforearn.com/' || currentUrl === 'https://cryptolinkforearn.com') {
        window.location.replace('https://cryptolinkforearn.com/links');
        return;
    }

    // Danh sách cấu hình nhiệm vụ & phím tắt
    const TASKS = [
        { id: 'Vietuser', label: 'Vietuser (Alt+1)', keyword: 'Vietuser', keyDigit: '1' },
        { id: 'directtraffic', label: 'Direct Traffic (Alt+2)', keyword: 'Direct Traffic', keyDigit: '2' },
        { id: 'Link4m', label: 'Link4m (Alt+3)', keyword: 'Link4m', keyDigit: '3' },
        { id: 'apptraffic', label: 'AppTraffic (Alt+4)', keyword: 'AppTraffic', keyDigit: '4' },
        { id: 'layma', label: 'Lay ma (Alt+5)', keyword: 'Lay ma', keyDigit: '5' },
        { id: 'SiteTop', label: 'SiteTop (Alt+6)', keyword: 'SiteTop', keyDigit: '6' },
        { id: 'Link99', label: 'Link99 (Alt+0)', keyword: 'Link99', keyDigit: '0' }
    ];

    // Hàm tìm thẻ Card bao ngoài nhiệm vụ theo tên trong <h5>
    function findTaskCard(taskKeyword) {
        const regex = new RegExp(taskKeyword, 'i');
        const headings = document.querySelectorAll('h5');
        for (const h5 of headings) {
            if (regex.test(h5.textContent.trim())) {
                return h5.closest('.card, [data-card], div[class*="rounded"], div[id^="pcl-"]')
                    || h5.parentElement?.parentElement?.parentElement;
            }
        }
        return null;
    }

    // ==========================================
    // 1. TẠO Ô HIỂN THỊ LIMIT MÀU ĐỎ Ở GÓC DƯỚI BÊN PHẢI
    // ==========================================
    function createLimitWidget() {
        if (document.getElementById('task-limit-widget')) return;

        const widget = document.createElement('div');
        widget.id = 'task-limit-widget';
        widget.style.cssText = `
            position: fixed;
            bottom: 20px;
            right: 20px;
            z-index: 9999999;
            background-color: rgba(220, 38, 38, 0.95);
            color: #ffffff;
            padding: 10px 14px;
            border-radius: 8px;
            font-family: Arial, sans-serif;
            font-size: 13px;
            font-weight: bold;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            pointer-events: none;
            line-height: 1.5;
            border: 2px solid #ffffff;
        `;

        const rowsHtml = TASKS.map(t => `<div id="limit-${t.id}">${t.label}: --</div>`).join('');
        widget.innerHTML = `
            <div style="text-align: center; border-bottom: 1px solid rgba(255,255,255,0.4); padding-bottom: 4px; margin-bottom: 6px; text-transform: uppercase;">🔥 Tình trạng Limit</div>
            ${rowsHtml}
        `;

        const appendWidget = () => {
            if (document.body && !document.getElementById('task-limit-widget')) {
                document.body.appendChild(widget);
            }
        };

        if (document.body) appendWidget();
        else document.addEventListener('DOMContentLoaded', appendWidget);
    }

    function getTaskLimit(taskKeyword) {
        const card = findTaskCard(taskKeyword);
        if (!card) return 'Không tìm thấy';

        // 1. Quét trực tiếp các thẻ span trong card có nội dung dạng "0 / 2" hoặc "1/100"
        const spans = card.querySelectorAll('span');
        for (const span of spans) {
            const txt = span.textContent.trim();
            if (/^\d+\s*\/\s*\d+$/.test(txt)) {
                return txt.replace(/\s+/g, '');
            }
        }

        // 2. Dự phòng: tìm chuỗi số/số trong toàn bộ card (không dùng \b để tránh dính chữ CLC)
        const match = card.textContent.match(/(\d+\s*\/\s*\d+)/);
        if (match) return match[1].replace(/\s+/g, '');

        return 'Không rõ';
    }

    function updateLimitWidget() {
        createLimitWidget();
        for (const task of TASKS) {
            const el = document.getElementById(`limit-${task.id}`);
            if (el) {
                el.textContent = `${task.label}: ${getTaskLimit(task.keyword)}`;
            }
        }
    }

    setInterval(updateLimitWidget, 1000);

    // ==========================================
    // 2. PHÍM TẮT MỞ LINK NHIỆM VỤ (ALT + 0..6)
    // ==========================================
    function openTaskByName(taskKeyword) {
        const card = findTaskCard(taskKeyword);
        if (!card) {
            console.warn(`[AutoShortcut] Không tìm thấy nhiệm vụ nào chứa tên: "${taskKeyword}"`);
            return;
        }

        const actionEl = card.querySelector('a[href], button');
        if (!actionEl) {
            console.warn(`[AutoShortcut] Tìm thấy card "${taskKeyword}" nhưng không thấy nút nhận link.`);
            return;
        }

        if (actionEl.tagName === 'A') {
            const href = actionEl.getAttribute('href');
            if (href && href !== '#' && !href.startsWith('javascript:')) {
                console.log(`[AutoShortcut] Mở link cho ${taskKeyword}:`, actionEl.href);
                window.open(actionEl.href, '_blank');
                return;
            }
        }

        console.log(`[AutoShortcut] Click nút nhận link cho ${taskKeyword}`);
        actionEl.click();
    }

    window.addEventListener('keydown', function (e) {
        if (!e.altKey) return;

        for (const task of TASKS) {
            if (
                e.code === `Digit${task.keyDigit}` ||
                e.code === `Numpad${task.keyDigit}` ||
                e.key === task.keyDigit
            ) {
                e.preventDefault();
                openTaskByName(task.keyword);
                break;
            }
        }
    });

    // ==========================================
    // 3. CODE TỰ ĐỘNG ĐÓNG QUẢNG CÁO
    // ==========================================
    function clickX(svg) {
        console.log('[AutoClose] FOUND X:', svg);

        if (typeof svg.onclick === 'function') {
            try { svg.onclick(); } catch (e) {}
        }

        try {
            svg.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
            svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 }));
            svg.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 }));
        } catch (e) {}

        try {
            svg.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window, button: 0 }));
            svg.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window, button: 0 }));
            svg.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
        } catch (e) {}

        try { svg.click(); } catch (e) {}

        if (svg.parentElement) {
            try {
                svg.parentElement.click();
                svg.parentElement.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
            } catch (e) {}
        }
    }

    function findAndClose() {
        const svgs = document.querySelectorAll('svg');

        svgs.forEach(svg => {
            const style = getComputedStyle(svg);
            const viewBox = svg.getAttribute('viewBox');

            const isX = viewBox === '-0 -960 960 960' || viewBox === '0 -960 960 960';
            const isAdClose = style.position === 'absolute' && style.cursor === 'pointer' && style.zIndex === '1000000';

            if (isX && isAdClose) {
                clickX(svg);
            }
        });
    }

    setInterval(findAndClose, 100);

    function startObserver() {
        if (!document.documentElement) return;

        const observer = new MutationObserver(() => {
            findAndClose();
        });

        observer.observe(document.documentElement, {
            childList: true,
            subtree: true
        });

        findAndClose();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startObserver);
    } else {
        startObserver();
    }

})();
