// ==UserScript==
// @name         Tự động cuộn xuống nút Xác nhận - Layma
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Tự động cuộn trang đến nút xác nhận mã trên layma.net
// @author       You
// @match        https://layma.net/*
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    function scrollToConfirmButton() {
        const confirmBtn = document.getElementById('btn-xac-nhan');
        if (confirmBtn) {
            // Đợi 500ms để giao diện tải ổn định rồi mới cuộn
            setTimeout(() => {
                confirmBtn.scrollIntoView({
                    behavior: 'smooth',
                    block: 'center'
                });
            }, 500);
            return true;
        }
        return false;
    }

    // Chạy kiểm tra ngay khi trang tải xong
    window.addEventListener('load', () => {
        if (!scrollToConfirmButton()) {
            // Nếu nút chưa xuất hiện ngay, theo dõi sự thay đổi của trang
            const observer = new MutationObserver(() => {
                if (scrollToConfirmButton()) {
                    observer.disconnect();
                }
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }
    });
})();
