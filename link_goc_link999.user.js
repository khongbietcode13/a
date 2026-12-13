// ==UserScript==
// @name         Auto Click Link Gốc - Link999
// @namespace    http://tampermonkey.net/
// @version      1.1
// @description  Tự động ấn nút Link Gốc trên link999.win / link999.app và tự động đóng các tab linkhuongdan.online
// @author       You
// @match        https://link999.win/*
// @match        https://*.link999.win/*
// @match        https://link999.app/*
// @match        https://*.link999.app/*
// @match        https://linkhuongdan.online/*
// @match        https://*.linkhuongdan.online/*
// @downloadURL  https://raw.githubusercontent.com/khongbietcode13/a/main/link_goc_link999.user.js
// @updateURL    https://raw.githubusercontent.com/khongbietcode13/a/main/link_goc_link999.user.js
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        window.close
// @run-at       document-end
// ==/UserScript==

(function () {
    'use strict';

    const host = window.location.hostname;

    // 1. NẾU ĐANG Ở TRANG LINKHUONGDAN.ONLINE -> LẮNG NGHE TÍN HIỆU ĐỂ TỰ ĐÓNG TAB
    if (host.includes('linkhuongdan.online')) {
        GM_addValueChangeListener('close_linkhuongdan_signal', function (name, oldVal, newVal, remote) {
            if (remote && newVal) {
                console.log('[AutoLinkGoc] Nhận tín hiệu đóng tab linkhuongdan.online');
                window.close();
            }
        });
        return;
    }

    // 2. NẾU ĐANG Ở TRANG LINK999 -> TÌM VÀ CLICK LINK GỐC
    let isClicked = false;

    function triggerCloseLinkHuongDan() {
        // Gửi tín hiệu kèm timestamp hiện tại để đảm bảo sự kiện luôn kích hoạt
        GM_setValue('close_linkhuongdan_signal', Date.now());
    }

    function autoClickLinkGoc() {
        if (isClicked) return;

        // Tìm thẻ a.btn.btn-primary hoặc thẻ a bên trong form#link-view
        const links = document.querySelectorAll('#link-view a.btn.btn-primary, a.btn.btn-primary');

        for (const link of links) {
            const text = link.textContent.trim().toLowerCase();
            const href = link.getAttribute('href') || '';

            // Kiểm tra đúng chữ "Link Gốc" và có đường dẫn hợp lệ
            if (text.includes('link gốc') && href && href !== '#' && !href.startsWith('javascript:')) {
                const style = getComputedStyle(link);
                const isVisible = style.display !== 'none' && style.visibility !== 'hidden' && link.offsetParent !== null;

                if (isVisible) {
                    isClicked = true;
                    console.log('[AutoLinkGoc] Đã tìm thấy Link Gốc:', link.href);

                    setTimeout(() => {
                        link.click();
                        // Gửi lệnh đóng tất cả tab linkhuongdan.online sau khi ấn
                        triggerCloseLinkHuongDan();

                        // Dự phòng nếu sự kiện click bị chặn thì chuyển hướng trực tiếp
                        setTimeout(() => {
                            if (window.location.href.includes('link999')) {
                                window.location.href = link.href;
                            }
                        }, 500);
                    }, 150);
                    return;
                }
            }
        }
    }

    // Chạy kiểm tra ngay khi tải trang, lặp lại mỗi 200ms và theo dõi thay đổi DOM
    autoClickLinkGoc();
    setInterval(autoClickLinkGoc, 200);

    const observer = new MutationObserver(autoClickLinkGoc);
    if (document.body) {
        observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    }
})();
