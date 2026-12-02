// ==UserScript==
// @name         Bypass ADB Overlay - Anti-Detect Core
// @namespace    http://tampermonkey.net/
// @version      2.0
// @match        *://cryptolinkforearn.com/*
//@match         *://pub.cryptolinkforearn.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function() {
  'use strict';

  // 1. Chặn script của trang tạo phần tử chặn quảng cáo
  const originalAppendChild = Element.prototype.appendChild;
  Element.prototype.appendChild = function(element) {
    if (element && (element.id === 'adb-overlay' || (element.innerText && element.innerText.includes('disable your ad blocker')))) {
      return element; // Bỏ qua không chèn vào DOM
    }
    return originalAppendChild.apply(this, arguments);
  };

  // 2. Ép mở lại scrollbar liên tục ở mức CSS injection
  const style = document.createElement('style');
  style.innerHTML = `
    html, body {
      overflow: auto !important;
      overflow-y: auto !important;
      position: static !important;
    }
    #adb-overlay, div[style*="z-index: 2147483647"] {
      display: none !important;
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
  `;
  (document.head || document.documentElement).appendChild(style);

  // 3. Dọn dẹp vết tích nếu phần tử vẫn lỡ trôi vào DOM
  const clean = () => {
    const el = document.getElementById('adb-overlay');
    if (el) el.remove();
  };

  document.addEventListener('DOMContentLoaded', clean);
  window.addEventListener('load', clean);
})();
