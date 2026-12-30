// ==UserScript==
// @name         Auto Mission, Auto Confirm & Limit - Minuc.vn
// @namespace    http://tampermonkey.net/
// @version      2.0.1
// @description  Hiển thị lượt còn lại, phím tắt Alt+1..8, Alt+W đổi phép toán, tự cuộn ô nhập, tự động bấm Thực Hiện, Xác Nhận (1 lần), tự reload khi sai captcha, bấm OK và đóng các tab minuc cũ
// @author       You
// @match        https://minuc.vn/*
// @match        https://*.minuc.vn/*
// @grant        window.close
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @run-at       document-end
// ==/UserScript==

(function () {
    'use strict';

    // Tạo ID định danh duy nhất cho mỗi tab đang mở
    const CURRENT_TAB_ID = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const CHANNEL_NAME = 'minuc_tab_sync_channel';
    const STORAGE_KEY = 'minuc_close_other_tabs_signal';

    // ==========================================
    // 0. ĐỒNG BỘ ĐÓNG CÁC TAB MINUC KHÁC KHI BẤM OK
    // ==========================================
    function handleCloseSignal(payload) {
        if (!payload || !payload.keepTabId) return;
        if (payload.keepTabId !== CURRENT_TAB_ID) {
            window.close();
        }
    }

    // Kênh 1: BroadcastChannel (cùng domain chính)
    let tabChannel = null;
    if (typeof BroadcastChannel !== 'undefined') {
        tabChannel = new BroadcastChannel(CHANNEL_NAME);
        tabChannel.onmessage = (event) => {
            handleCloseSignal(event.data);
        };
    }

    // Kênh 2: localStorage event (dự phòng cùng origin)
    window.addEventListener('storage', (event) => {
        if (event.key === STORAGE_KEY && event.newValue) {
            try {
                handleCloseSignal(JSON.parse(event.newValue));
            } catch (e) {}
        }
    });

    // Kênh 3: Tampermonkey Storage (hoạt động xuyên cả subdomain *.minuc.vn)
    if (typeof GM_addValueChangeListener === 'function') {
        GM_addValueChangeListener(STORAGE_KEY, (name, oldVal, newVal, remote) => {
            if (remote && newVal) {
                handleCloseSignal(newVal);
            }
        });
    }

    function closeAllOtherMinucTabs() {
        const payload = {
            keepTabId: CURRENT_TAB_ID,
            timestamp: Date.now()
        };

        if (tabChannel) {
            tabChannel.postMessage(payload);
        }
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        } catch (e) {}
        if (typeof GM_setValue === 'function') {
            GM_setValue(STORAGE_KEY, payload);
        }
    }

    // Danh sách phím tắt theo thứ tự Alt + 1 -> Alt + 8
    const TASKS = [
        { key: '1', name: 'Lấy Mã', id: 'limit-layma' },
        { key: '2', name: 'DirectG', id: 'limit-directg' },
        { key: '3', name: 'Link4M', id: 'limit-link4m' },
        { key: '4', name: 'TrafficHub', id: 'limit-TrafficHub' },
        { key: '5', name: ' Link999W', id: 'limit- Link999W' },
        { key: '6', name: 'AZlink', id: 'limit-azlink' },
        { key: '7', name: 'TrafficViet', id: 'limit-trafficviet' },
        { key: '8', name: 'VietUser', id: 'limit-vietuser' }
    ];

    // ==========================================
    // 1. TỰ ĐỘNG CUỘN Ô NHẬP & XỬ LÝ POPUP XÁC NHẬN
    // ==========================================
    let scrolledToCaptcha = false;
    let clickedModalGo = false;
    let clickedConfirmMission = false;
    let clickedSuccessOk = false;
    let isReloadingOnError = false;

    function scrollToCaptchaInput(force = false) {
        if (scrolledToCaptcha && !force) return;

        const captchaInput = document.querySelector('input.form-control[name="captcha"], input[name="captcha"]');
        if (captchaInput && captchaInput.offsetParent !== null) {
            scrolledToCaptcha = true;
            setTimeout(() => {
                captchaInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
                captchaInput.focus({ preventScroll: true });
            }, 200);
        }
    }

    function autoClickConfirmButtons() {
        // 0. Tự động cuộn xuống ô nhập kết quả phép tính
        scrollToCaptchaInput(false);

        // A. Nút "Thực Hiện" trong popup Sẵn sàng thực hiện! (#cmm-btn-go)
        const modal = document.getElementById('confirmMissionModal');
        const goBtn = document.getElementById('cmm-btn-go');

        if (modal && modal.classList.contains('show') && goBtn) {
            const style = getComputedStyle(goBtn);
            const isVisible = style.display !== 'none' && style.visibility !== 'hidden' && goBtn.offsetParent !== null;
            if (isVisible && !goBtn.disabled && !clickedModalGo) {
                clickedModalGo = true;
                setTimeout(() => {
                    goBtn.click();
                    setTimeout(() => { clickedModalGo = false; }, 2000);
                }, 150);
            }
        } else {
            clickedModalGo = false;
        }

        // B. Nút "Xác Nhận" ở trang confirm-mission (#confirmMissionBtn) - CHỈ BẤM 1 LẦN DUY NHẤT
        const confirmBtn = document.getElementById('confirmMissionBtn');
        if (confirmBtn && !clickedConfirmMission) {
            const style = getComputedStyle(confirmBtn);
            const isReady = !confirmBtn.disabled &&
                            !confirmBtn.hasAttribute('disabled') &&
                            !confirmBtn.classList.contains('disabled') &&
                            style.pointerEvents !== 'none' &&
                            confirmBtn.offsetParent !== null;

            if (isReady) {
                clickedConfirmMission = true;
                setTimeout(() => {
                    confirmBtn.click();
                }, 100);
            }
        }

        // C. Xử lý Popup thông báo SweetAlert2 (.swal2-popup)
        const swalPopup = document.querySelector('.swal2-popup');
        if (swalPopup) {
            const popupText = swalPopup.textContent || '';

            // C1. Nếu thông báo "Mã captcha không chính xác" -> Tự động reload trang
            if (/mã captcha không chính xác/i.test(popupText) && !isReloadingOnError) {
                isReloadingOnError = true;
                setTimeout(() => {
                    location.reload();
                }, 150);
                return;
            }

            // C2. Nút "OK" khi hiện thông báo "Thành công!"
            const okBtn = document.querySelector('button.swal2-confirm');
            if (okBtn && !clickedSuccessOk) {
                const style = getComputedStyle(okBtn);
                const isVisible = style.display !== 'none' && style.visibility !== 'hidden' && okBtn.offsetParent !== null;

                if (isVisible && /thành công/i.test(popupText)) {
                    clickedSuccessOk = true;
                    setTimeout(() => {
                        okBtn.click();
                        // Đóng toàn bộ các tab minuc khác sau khi bấm OK
                        closeAllOtherMinucTabs();
                        setTimeout(() => { clickedSuccessOk = false; }, 2000);
                    }, 150);
                }
            }
        } else {
            clickedSuccessOk = false;
        }
    }

    // Chạy ngay khi load trang + quét liên tục mỗi 150ms + theo dõi thay đổi DOM
    scrollToCaptchaInput(false);
    setInterval(autoClickConfirmButtons, 150);
    const observer = new MutationObserver(autoClickConfirmButtons);
    if (document.body) {
        observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    }

    // ==========================================
    // 2. TẠO Ô HIỂN THỊ LƯỢT CÒN LẠI (CHỈ HIỆN Ở TRANG NHIỆM VỤ)
    // ==========================================
    function createLimitWidget() {
        if (!document.querySelector('.card.mission')) return;
        if (document.getElementById('minuc-limit-widget')) return;

        const widget = document.createElement('div');
        widget.id = 'minuc-limit-widget';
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
            box-shadow: 0 4px 12px rgba(0,0,0,0.35);
            pointer-events: none;
            line-height: 1.5;
            border: 2px solid #ffffff;
        `;

        let rowsHtml = `<div style="text-align: center; border-bottom: 1px solid rgba(255,255,255,0.4); padding-bottom: 4px; margin-bottom: 6px; text-transform: uppercase;">🔥 Lượt Còn Lại</div>`;
        TASKS.forEach(t => {
            rowsHtml += `<div id="${t.id}">${t.name} (Alt+${t.key}): --</div>`;
        });
        widget.innerHTML = rowsHtml;

        if (document.body) {
            document.body.appendChild(widget);
        }
    }

    function findMissionCard(taskName) {
        const cards = document.querySelectorAll('.card.mission');
        const target = taskName.trim().toLowerCase();

        for (const card of cards) {
            const header = card.querySelector('.card-header');
            if (!header) continue;

            const titleEl = header.querySelector('.fw-bold, h5, h6, span, div');
            const headerText = (titleEl ? titleEl.textContent : header.textContent).trim().toLowerCase();

            if (headerText === target || headerText.startsWith(target + ' ') || headerText.includes(target)) {
                return card;
            }
        }
        return null;
    }

    function getTaskLimit(taskName) {
        const card = findMissionCard(taskName);
        if (!card) return 'Không có';

        const limitEl = card.querySelector('p.text-info.fw-bold');
        if (limitEl) {
            return limitEl.textContent.trim();
        }
        return '--';
    }

    function updateLimitWidget() {
        createLimitWidget();
        TASKS.forEach(t => {
            const el = document.getElementById(t.id);
            if (el) {
                el.textContent = `${t.name} (Alt+${t.key}): ${getTaskLimit(t.name)}`;
            }
        });
    }

    setInterval(updateLimitWidget, 1000);

    // ==========================================
    // 3. PHÍM TẮT MỞ NHIỆM VỤ (ALT + 1..8) & ĐỔI PHÉP TOÁN (ALT + W)
    // ==========================================
    function triggerMission(taskName) {
        const card = findMissionCard(taskName);
        if (!card) return;

        const claimBtn = card.querySelector('a.claim-mission');
        if (claimBtn) {
            claimBtn.click();
        }
    }

    window.addEventListener('keydown', function (e) {
        if (!e.altKey) return;

        // Phím tắt Alt + W: Bấm nút "Đổi Phép Toán" (#reloadBtn) & focus lại ô nhập
        if (e.code === 'KeyW' || e.key.toLowerCase() === 'w' || e.key.toLowerCase() === 'ư') {
            const reloadBtn = document.getElementById('reloadBtn');
            if (reloadBtn && !reloadBtn.disabled && reloadBtn.offsetParent !== null) {
                e.preventDefault();
                reloadBtn.click();
                scrollToCaptchaInput(true);
            }
            return;
        }

        // Phím tắt Alt + 1..8: Mở nhiệm vụ
        let pressedNum = null;
        if (e.code && e.code.startsWith('Digit')) {
            pressedNum = e.code.replace('Digit', '');
        } else if (e.code && e.code.startsWith('Numpad')) {
            pressedNum = e.code.replace('Numpad', '');
        } else if (/^[1-8]$/.test(e.key)) {
            pressedNum = e.key;
        }

        if (!pressedNum) return;

        const matchedTask = TASKS.find(t => t.key === pressedNum);
        if (matchedTask) {
            e.preventDefault();
            triggerMission(matchedTask.name);
        }
    });

})();
