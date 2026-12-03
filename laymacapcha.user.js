// ==UserScript==
// @name         Layma QCaptcha Auto Solver (Local File Keys)
// @namespace    http://tampermonkey.net/
// @version      2.0
// @description  Chỉ giải QCaptcha lần đầu trên layma.net, đọc API Key từ file .txt, tự dừng khi thấy mã
// @match        https://layma.net/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      openrouter.ai
// @connect      *
// ==/UserScript==

(function () {
    'use strict';

    const KEYS_FILE_PATH = 'C:\\Users\\HOANG NGOC THUAN\\OneDrive - vnu.edu.vn\\Desktop\\New folder (3)\\danh_s_ch_api_keys_openrouter.txt';
    const STORAGE_KEY_IDX = 'layma_or_key_index';

    let isSolving = false;
    let lastSolvedSignature = '';
    let hasStoppedBecauseCodeFound = false;

    function loadKeysFromLocalFile() {
        return new Promise((resolve, reject) => {
            const fileUrl = encodeURI('file:///' + KEYS_FILE_PATH.replace(/\\/g, '/'));
            GM_xmlhttpRequest({
                method: 'GET',
                url: fileUrl,
                onload: function (res) {
                    const text = res.responseText || '';
                    const keys = text
                        .split(/[\r\n,]+/)
                        .map(k => k.trim())
                        .filter(k => k.startsWith('sk-or-'));
                    if (keys.length > 0) {
                        resolve(keys);
                    } else {
                        reject(new Error('Không tìm thấy key sk-or-... trong file txt'));
                    }
                },
                onerror: function () {
                    reject(new Error('Không đọc được file txt (Bật "Allow access to file URLs" cho Tampermonkey)'));
                }
            });
        });
    }

    function getCurrentKeyIndex(total) {
        if (total === 0) return -1;
        const saved = parseInt(GM_getValue(STORAGE_KEY_IDX, 0), 10);
        return (isNaN(saved) || saved < 0 || saved >= total) ? 0 : saved;
    }

    function advanceKeyIndex(currentIdx, total) {
        if (total <= 1) return;
        GM_setValue(STORAGE_KEY_IDX, (currentIdx + 1) % total);
    }

    function isCodeAlreadyVisible() {
        if (hasStoppedBecauseCodeFound) return true;

        const step2Wrapper = document.getElementById('captcha-step2-wrapper');
        const captcha2Target = document.getElementById('captcha2-native-target');
        const bodyText = document.body ? document.body.innerText : '';

        if (
            step2Wrapper ||
            captcha2Target ||
            bodyText.includes('Đã lấy mã thành công') ||
            bodyText.includes('Xác thực nộp mã')
        ) {
            hasStoppedBecauseCodeFound = true;
            console.log('[QCaptcha AI] Đã phát hiện mã truy cập -> Dừng giải captcha!');
            return true;
        }
        return false;
    }

    function setWidgetStatus(cardEl, msg, color = '#2563eb') {
        if (!cardEl) return;
        const statusEl = cardEl.querySelector('#qcw-status') || cardEl.querySelector('.qcw-status');
        if (statusEl) {
            statusEl.style.color = color;
            statusEl.style.fontWeight = '600';
            statusEl.textContent = msg;
        }
    }

    async function captureNumberedGrid(gridEl) {
        const rawCanvas = await html2canvas(gridEl, {
            backgroundColor: '#ffffff',
            scale: 2,
            useCORS: true,
            logging: false
        });

        const ctx = rawCanvas.getContext('2d');
        const w = rawCanvas.width;
        const h = rawCanvas.height;
        const cols = 3;
        const rows = 3;
        const cellW = w / cols;
        const cellH = h / rows;

        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const idx = r * cols + c;
                const x = c * cellW;
                const y = r * cellH;

                ctx.strokeStyle = 'rgba(220, 38, 38, 0.85)';
                ctx.lineWidth = 3;
                ctx.strokeRect(x + 1, y + 1, cellW - 2, cellH - 2);

                ctx.fillStyle = '#dc2626';
                ctx.fillRect(x + 2, y + 2, 34, 34);
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 24px Arial';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(String(idx), x + 19, y + 20);
            }
        }

        return rawCanvas.toDataURL('image/png');
    }

    function getFreeVisionModels() {
        return new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: 'https://openrouter.ai/api/v1/models',
                onload: function (res) {
                    try {
                        const json = JSON.parse(res.responseText);
                        const models = (json.data || [])
                            .filter(m =>
                                m.id.endsWith(':free') &&
                                Array.isArray(m.architecture?.input_modalities) &&
                                m.architecture.input_modalities.includes('image')
                            )
                            .map(m => m.id);

                        const priority = ['gemma-3', 'qwen2.5-vl', 'llama-3.2', 'mistral', 'qwen'];
                        models.sort((a, b) => {
                            const ia = priority.findIndex(k => a.includes(k));
                            const ib = priority.findIndex(k => b.includes(k));
                            return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
                        });

                        if (models.length > 0) return resolve(models);
                    } catch (_) {}
                    resolve(['google/gemma-3-27b-it:free', 'qwen/qwen2.5-vl-72b-instruct:free']);
                },
                onerror: () => resolve(['google/gemma-3-27b-it:free', 'qwen/qwen2.5-vl-72b-instruct:free'])
            });
        });
    }

    function askAIForCellIndices(apiKey, modelId, questionText, imageDataUrl) {
        return new Promise((resolve, reject) => {
            const promptText =
                `You are solving a 3x3 grid visual captcha. Each cell is labeled with an index from 0 to 8 (top-left is 0, top-right is 2, bottom-right is 8).\n` +
                `Instruction in Vietnamese: "${questionText}"\n` +
                `Rules:\n` +
                `- If the instruction asks to swap two adjacent cells ("Đổi chỗ hai ô liền kề...") to align 3 identical icons in a row or column, return the 2 cell indices to click in order, e.g. [1, 4].\n` +
                `- If the instruction asks to select the odd/different cell or matching cells ("Chọn ô..."), return the index/indices to click, e.g. [5].\n` +
                `Output ONLY a valid JSON array of integers (0-8), nothing else.`;

            const payload = {
                model: modelId,
                temperature: 0,
                max_tokens: 512,
                reasoning: { effort: 'none' },
                messages: [
                    {
                        role: 'user',
                        content: [
                            { type: 'text', text: promptText },
                            { type: 'image_url', image_url: { url: imageDataUrl } }
                        ]
                    }
                ]
            };

            GM_xmlhttpRequest({
                method: 'POST',
                url: 'https://openrouter.ai/api/v1/chat/completions',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`,
                    'HTTP-Referer': 'https://layma.net',
                    'X-Title': 'Layma QCaptcha Solver'
                },
                data: JSON.stringify(payload),
                onload: function (res) {
                    try {
                        const json = JSON.parse(res.responseText);
                        if (json.error) {
                            reject(new Error(json.error.message || JSON.stringify(json.error)));
                            return;
                        }
                        const raw = (json.choices?.[0]?.message?.content || '').trim();
                        const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
                        const arrMatch = cleaned.match(/\[[\d,\s]+\]/);
                        if (arrMatch) {
                            const indices = JSON.parse(arrMatch[0]).filter(n => Number.isInteger(n) && n >= 0 && n <= 8);
                            if (indices.length > 0) {
                                resolve(indices);
                                return;
                            }
                        }
                        reject(new Error(`AI trả về không đúng định dạng: "${cleaned}"`));
                    } catch (e) {
                        reject(e);
                    }
                },
                onerror: () => reject(new Error('Lỗi kết nối OpenRouter'))
            });
        });
    }

    function simulateCellClick(cellEl) {
        if (!cellEl) return;
        const rect = cellEl.getBoundingClientRect();
        const opts = {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2
        };
        cellEl.dispatchEvent(new PointerEvent('pointerdown', opts));
        cellEl.dispatchEvent(new MouseEvent('mousedown', opts));
        cellEl.dispatchEvent(new PointerEvent('pointerup', opts));
        cellEl.dispatchEvent(new MouseEvent('mouseup', opts));
        cellEl.click();
    }

    async function trySolveFirstCaptcha() {
        if (isCodeAlreadyVisible() || isSolving) return;

        const firstTarget = document.getElementById('captcha-native-target');
        if (!firstTarget) return;

        const cardEl = firstTarget.querySelector('.qcw-card');
        const questionEl = firstTarget.querySelector('.qcw-question');
        const gridEl = firstTarget.querySelector('.qcw-grid');

        if (!cardEl || !questionEl || !gridEl) return;

        const cells = Array.from(gridEl.children);
        if (cells.length < 9) return;

        const questionText = questionEl.textContent.trim();
        if (!questionText) return;

        const currentSignature = `${questionText}::${gridEl.innerHTML.length}`;
        if (currentSignature === lastSolvedSignature) return;

        isSolving = true;
        lastSolvedSignature = currentSignature;

        try {
            const keys = await loadKeysFromLocalFile();
            const startIdx = getCurrentKeyIndex(keys.length);
            setWidgetStatus(cardEl, `[Key ${startIdx + 1}/${keys.length}] AI đang phân tích lưới...`);

            await new Promise(r => setTimeout(r, 400));
            if (isCodeAlreadyVisible()) return;

            const gridDataUrl = await captureNumberedGrid(gridEl);
            const models = await getFreeVisionModels();

            for (let offset = 0; offset < keys.length; offset++) {
                if (isCodeAlreadyVisible()) return;

                const keyIdx = (startIdx + offset) % keys.length;
                const currentKey = keys[keyIdx];

                for (const modelId of models.slice(0, 2)) {
                    try {
                        const indices = await askAIForCellIndices(currentKey, modelId, questionText, gridDataUrl);
                        if (isCodeAlreadyVisible()) return;

                        advanceKeyIndex(keyIdx, keys.length);
                        setWidgetStatus(cardEl, `[Key ${keyIdx + 1}/${keys.length}] Chọn ô: ${indices.join(' -> ')}`, '#16a34a');

                        for (let i = 0; i < indices.length; i++) {
                            if (isCodeAlreadyVisible()) return;
                            simulateCellClick(cells[indices[i]]);
                            if (i < indices.length - 1) {
                                await new Promise(r => setTimeout(r, 350));
                            }
                        }

                        isSolving = false;
                        return;
                    } catch (err) {
                        if (/429|401|402|403|rate limit|quota|exceeded|invalid|credits/i.test(err.message)) {
                            break;
                        }
                    }
                }
            }

            setWidgetStatus(cardEl, 'Tất cả Key đều bận hoặc hết lượt!', '#dc2626');
        } catch (err) {
            console.error('[QCaptcha AI]', err);
            setWidgetStatus(cardEl, `Lỗi: ${err.message}`, '#dc2626');
        } finally {
            isSolving = false;
        }
    }

    const observer = new MutationObserver(() => {
        if (isCodeAlreadyVisible()) {
            observer.disconnect();
            return;
        }
        trySolveFirstCaptcha();
    });

    window.addEventListener('load', () => {
        if (!isCodeAlreadyVisible()) {
            observer.observe(document.body, { childList: true, subtree: true });
            setTimeout(trySolveFirstCaptcha, 1000);
        }
    });
})();
