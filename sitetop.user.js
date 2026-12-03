// ==UserScript==
// @name         Auto Reload - Google Redirect (All URLs)
// @namespace    http://tampermonkey.net/
// @version      1.1
// @description  Tự động reload trang sau mỗi 5 giây khi ở bất kỳ link https://www.google.com/url?q=* nào
// @author       You
// @match        https://www.google.com/url?*
// @grant        none
// @run-at       document-end
// ==/UserScript==

(function () {
    'use strict';

    const params = new URLSearchParams(window.location.search);

    // Chạy khi URL có tham số ?q=... (bất kể giá trị phía sau là gì)
    if (params.has('q')) {
        setInterval(() => {
            // Chỉ reload khi tab đang mở (xóa điều kiện if này nếu muốn reload cả khi chạy ngầm)
            if (!document.hidden) {
                window.location.reload();
            }
        }, 5000);
    }
})();
