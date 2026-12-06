// ==UserScript==
// @name         Auto Nhiệm Vụ VietUser (Stealth Active)
// @namespace    http://tampermonkey.net/
// @version      1.6
// @description  Tự động nhận nhiệm vụ, cuộn tới ảnh hướng dẫn, ẩn danh trạng thái luôn active, đếm giây cam, tự cuộn khi tạm dừng, click bài viết ngẫu nhiên, copy mã và tự điền xác minh trên VietUser.
// @match        *://*/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @grant        GM_setClipboard
// @grant        window.close
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';

    const HOST = window.location.hostname;
    const IS_VIETUSER = HOST.includes('vietuser.com');

    // =========================================================================
    // PHẦN 0: GIẢ LẬP TRẠNG THÁI ACTIVE KHÔNG ĐỂ LẠI DẤU VẾT
    // =========================================================================
    if (!IS_VIETUSER) {
        const spoofScript = document.createElement('script');
        spoofScript.textContent = `
            (function() {
                const nativeMap = new WeakMap();
                const origToString = Function.prototype.toString;
                Function.prototype.toString = function() {
                    if (nativeMap.has(this)) return nativeMap.get(this);
                    return origToString.call(this);
                };
                nativeMap.set(Function.prototype.toString, 'function toString() { [native code] }');

                function maskAsNative(fn, name) {
                    nativeMap.set(fn, 'function ' + name + '() { [native code] }');
                    return fn;
                }

                const getHidden = maskAsNative(function hidden() { return false; }, 'get hidden');
                const getVisState = maskAsNative(function visibilityState() { return 'visible'; }, 'get visibilityState');
                const hasFocusFn = maskAsNative(function hasFocus() { return true; }, 'hasFocus');

                try {
                    Object.defineProperty(Document.prototype, 'hidden', { get: getHidden, configurable: true });
                    Object.defineProperty(Document.prototype, 'webkitHidden', { get: getHidden, configurable: true });
                    Object.defineProperty(Document.prototype, 'visibilityState', { get: getVisState, configurable: true });
                    Object.defineProperty(Document.prototype, 'webkitVisibilityState', { get: getVisState, configurable: true });
                    Object.defineProperty(Document.prototype, 'hasFocus', { value: hasFocusFn, configurable: true });
                } catch (e) {}

                const blockEvents = ['visibilitychange', 'webkitvisibilitychange', 'blur', 'pagehide'];
                const stopHandler = function(e) {
                    e.stopImmediatePropagation();
                };
                blockEvents.forEach(evt => {
                    window.addEventListener(evt, stopHandler, true);
                    document.addEventListener(evt, stopHandler, true);
                });
            })();
        `;
        (document.head || document.documentElement).appendChild(spoofScript);
        spoofScript.remove();
    }

    // =========================================================================
    // CHẠY LOGIC TỰ ĐỘNG SAU KHI TRANG TẢI XONG
    // =========================================================================
    function initAutomation() {
        // PHẦN 1: TRANG VIETUSER.COM
        if (IS_VIETUSER) {
            let hasClickedStart = false;
            let hasScrolledToImage = false;
            let hasSubmittedCode = false;

            GM_setValue('vietuser_extracted_code', '');

            function scrollToGuideImage() {
                if (hasScrolledToImage) return;
                const guideImg = document.querySelector('img.guide-image, figure.guide-figure');
                if (guideImg && guideImg.offsetParent !== null) {
                    hasScrolledToImage = true;

                    const doScroll = () => {
                        guideImg.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    };

                    doScroll();
                    setTimeout(doScroll, 400);
                    if (guideImg.tagName === 'IMG' && !guideImg.complete) {
                        guideImg.addEventListener('load', doScroll, { once: true });
                    }
                }
            }

            function fillAndSubmitCode(code) {
                if (!code || code.length < 5 || hasSubmittedCode) return;

                const input = document.querySelector('#campaign-code');
                const submitBtn = document.querySelector('#redeem-form button[type="submit"]');

                if (input && submitBtn) {
                    hasSubmittedCode = true;
                    input.focus();
                    input.value = code.trim();
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                    input.dispatchEvent(new Event('change', { bubbles: true }));

                    setTimeout(() => {
                        submitBtn.click();
                    }, 500);
                }
            }

            GM_addValueChangeListener('vietuser_extracted_code', (name, oldVal, newVal, remote) => {
                if (remote && newVal) {
                    fillAndSubmitCode(newVal);
                }
            });

            setInterval(() => {
                if (!hasClickedStart) {
                    const startBtn = document.querySelector('#continue-link');
                    if (startBtn && !startBtn.disabled && !startBtn.hidden && startBtn.offsetParent !== null) {
                        hasClickedStart = true;
                        setTimeout(() => {
                            startBtn.click();
                        }, 600);
                    }
                }

                if (!hasScrolledToImage) {
                    scrollToGuideImage();
                }

                const savedCode = GM_getValue('vietuser_extracted_code', '');
                if (savedCode && !hasSubmittedCode) {
                    fillAndSubmitCode(savedCode);
                }
            }, 600);

            return;
        }

        // PHẦN 2: TRANG ĐÍCH (CHỨA WIDGET LẤY MÃ)
        let hasClickedRandomLink = false;
        let hasCopiedAndClosed = false;
        let lastPauseScrollTime = 0;

        function updateCountdownOverlay(text, show) {
            let overlay = document.getElementById('vu-orange-countdown');
            if (!show) {
                if (overlay) overlay.style.display = 'none';
                return;
            }

            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'vu-orange-countdown';
                Object.assign(overlay.style, {
                    position: 'fixed',
                    top: '50%',
                    left: '50%',
                    transform: 'translate(-50%, -50%)',
                    backgroundColor: '#ff6600',
                    color: '#ffffff',
                    padding: '22px 38px',
                    borderRadius: '14px',
                    fontSize: '26px',
                    fontWeight: 'bold',
                    fontFamily: 'system-ui, -apple-system, sans-serif',
                    textAlign: 'center',
                    zIndex: '2147483647',
                    boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)',
                    border: '3px solid #ffffff',
                    pointerEvents: 'none',
                    letterSpacing: '0.5px'
                });
                document.body.appendChild(overlay);
            }

            overlay.textContent = text;
            overlay.style.display = 'block';
        }

        function nudgeScrollOnPause() {
            const now = Date.now();
            if (now - lastPauseScrollTime < 1200) return;
            lastPauseScrollTime = now;

            const currentY = window.scrollY || document.documentElement.scrollTop || 0;
            // Ưu tiên cuộn lên 180px; nếu đã sát đỉnh trang thì cuộn xuống 180px để vẫn phát sinh sự kiện scroll
            const deltaY = currentY > 120 ? -180 : 180;

            window.scrollBy({ top: deltaY, behavior: 'smooth' });
            window.dispatchEvent(new Event('scroll', { bubbles: true }));
        }

        function clickRandomArticleLink() {
            if (hasClickedRandomLink) return;

            const currentUrl = window.location.href.split('#')[0];
            const allLinks = Array.from(document.querySelectorAll('a[href]'));

            const validLinks = allLinks.filter(a => {
                try {
                    const href = a.getAttribute('href');
                    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('tel:') || href.startsWith('mailto:')) {
                        return false;
                    }
                    const url = new URL(a.href, window.location.origin);
                    const cleanTarget = url.href.split('#')[0];

                    return (
                        url.hostname === window.location.hostname &&
                        cleanTarget !== currentUrl &&
                        url.pathname.length > 1 &&
                        a.offsetParent !== null
                    );
                } catch (e) {
                    return false;
                }
            });

            if (validLinks.length > 0) {
                hasClickedRandomLink = true;
                const randomLink = validLinks[Math.floor(Math.random() * validLinks.length)];
                randomLink.scrollIntoView({ behavior: 'smooth', block: 'center' });

                randomLink.removeAttribute('target');
                setTimeout(() => {
                    randomLink.click();
                }, 800);
            }
        }

        setInterval(() => {
            const hostElement = document.querySelector('seotop-campaign-check');
            if (!hostElement || !hostElement.shadowRoot) return;

            const shadow = hostElement.shadowRoot;
            const actionBtn = shadow.querySelector('#seotop-action');
            const codeInput = shadow.querySelector('.code input');

            // 1. Đã xuất hiện mã -> Copy & đóng tab
            if (codeInput && codeInput.value && codeInput.value.trim().length >= 5 && !codeInput.closest('.code')?.hidden) {
                if (!hasCopiedAndClosed) {
                    hasCopiedAndClosed = true;
                    updateCountdownOverlay('', false);

                    const code = codeInput.value.trim();
                    if (typeof GM_setClipboard === 'function') {
                        GM_setClipboard(code);
                    } else {
                        navigator.clipboard?.writeText(code).catch(() => {});
                    }
                    GM_setValue('vietuser_extracted_code', code);

                    setTimeout(() => {
                        window.close();
                    }, 700);
                }
                return;
            }

            if (!actionBtn || actionBtn.hidden) return;

            const btnText = (actionBtn.innerText || actionBtn.textContent || '').trim();
            const lowerText = btnText.toLowerCase();

            // 2. Nút "LẤY MÃ" hoặc "LẤY MÃ (x/y)"
            const isGetCodeBtn = /^lấy\s*mã(\s*[\(\<\[]?\s*\d+\s*\/\s*\d+\s*[\)\>\]]?)?$/i.test(btnText);
            if (isGetCodeBtn && !actionBtn.disabled) {
                updateCountdownOverlay('', false);
                actionBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
                setTimeout(() => {
                    actionBtn.click();
                }, 500);
                return;
            }

            // 3. "Vui lòng click..." -> Click bài viết ngẫu nhiên
            if (lowerText.includes('vui lòng click')) {
                updateCountdownOverlay('', false);
                clickRandomArticleLink();
                return;
            }

            // 4. Trạng thái TẠM DỪNG (class paused-prompt hoặc chữ "tạm dừng" / "cuộn trang") -> Tự cuộn lên 1 xíu
            const isPaused = actionBtn.classList.contains('paused-prompt') ||
                             lowerText.includes('tạm dừng') ||
                             lowerText.includes('cuộn trang');
            if (isPaused) {
                updateCountdownOverlay(`⏳ ${btnText}`, true);
                nudgeScrollOnPause();
                return;
            }

            // 5. Trạng thái đang đếm giây bình thường
            if (actionBtn.disabled || /\d+/.test(btnText)) {
                updateCountdownOverlay(`⏳ ${btnText}`, true);
            }
        }, 600);
    }

    if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', initAutomation);
    } else {
        initAutomation();
    }
})();
