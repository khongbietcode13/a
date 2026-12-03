// ==UserScript==
// @name         Minuc Auto Math Captcha (Local File Keys)
// @namespace    http://tampermonkey.net/
// @version      10.0
// @description  Tự động giải captcha Minuc, đọc danh sách API Key từ file .txt trên máy
// @match        https://minuc.vn/confirm-mission/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      openrouter.ai
// @connect      *
// ==/UserScript==

(function () {
    'use strict';

    const KEYS_FILE_PATH = 'C:\\Users\\HOANG NGOC THUAN\\OneDrive - vnu.edu.vn\\Desktop\\New folder (3)\\danh_s_ch_api_keys_openrouter.txt';
    const STORAGE_KEY_IDX = 'minuc_or_key_index';
    let isRunning = false;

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
                    reject(new Error('Không đọc được file txt (Hãy bật "Allow access to file URLs" cho Tampermonkey)'));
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

    function showStatus(text, color = '#696cff', keyIdx = -1, totalKeys = 0) {
        const container = document.querySelector('.captcha-container');
        if (!container) return;
        let badge = document.getElementById('aiCaptchaStatus');
        if (!badge) {
            badge = document.createElement('div');
            badge.id = 'aiCaptchaStatus';
            badge.style.cssText = 'font-size: 13px; font-weight: 600; margin: -8px 0 12px 0;';
            const inputEl = container.querySelector('input[name="captcha"]');
            container.insertBefore(badge, inputEl);
        }
        const keyTag = (keyIdx >= 0 && totalKeys > 0) ? `[Key ${keyIdx + 1}/${totalKeys}] ` : '';
        badge.style.color = color;
        badge.textContent = keyTag + text;
    }

    function getDataUrl(imgEl) {
        if (imgEl.src && imgEl.src.startsWith('data:image/')) {
            return imgEl.src;
        }
        const canvas = document.createElement('canvas');
        canvas.width = imgEl.naturalWidth;
        canvas.height = imgEl.naturalHeight;
        canvas.getContext('2d').drawImage(imgEl, 0, 0);
        return canvas.toDataURL('image/png');
    }

    function getFreeVisionModels() {
        return new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: 'https://openrouter.ai/api/v1/models',
                onload: function (res) {
                    try {
                        const json = JSON.parse(res.responseText);
                        const allFreeVision = (json.data || [])
                            .filter(m =>
                                m.id.endsWith(':free') &&
                                Array.isArray(m.architecture?.input_modalities) &&
                                m.architecture.input_modalities.includes('image')
                            )
                            .map(m => m.id);

                        const priorityKeywords = ['gemma-3', 'qwen2.5-vl', 'llama-3.2', 'mistral', 'qwen'];
                        allFreeVision.sort((a, b) => {
                            const idxA = priorityKeywords.findIndex(k => a.includes(k));
                            const idxB = priorityKeywords.findIndex(k => b.includes(k));
                            return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
                        });

                        if (allFreeVision.length > 0) return resolve(allFreeVision);
                    } catch (_) {}

                    resolve([
                        'google/gemma-3-27b-it:free',
                        'qwen/qwen2.5-vl-72b-instruct:free',
                        'meta-llama/llama-3.2-11b-vision-instruct:free'
                    ]);
                },
                onerror: () => resolve([
                    'google/gemma-3-27b-it:free',
                    'qwen/qwen2.5-vl-72b-instruct:free'
                ])
            });
        });
    }

    function askOpenRouter(apiKey, modelId, imageDataUrl) {
        return new Promise((resolve, reject) => {
            const payload = {
                model: modelId,
                temperature: 0,
                max_tokens: 512,
                reasoning: { effort: 'none' },
                messages: [
                    {
                        role: 'user',
                        content: [
                            {
                                type: 'text',
                                text: 'Solve the math expression in this captcha image (addition, subtraction, or multiplication). Output ONLY the final integer number.'
                            },
                            {
                                type: 'image_url',
                                image_url: { url: imageDataUrl }
                            }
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
                    'HTTP-Referer': 'https://minuc.vn',
                    'X-Title': 'Minuc Math Solver'
                },
                data: JSON.stringify(payload),
                onload: function (res) {
                    try {
                        const json = JSON.parse(res.responseText);
                        if (json.error) {
                            reject(new Error(json.error.message || JSON.stringify(json.error)));
                            return;
                        }
                        const msg = json.choices?.[0]?.message || {};
                        const rawAnswer = (msg.content || '').trim();
                        const cleaned = rawAnswer.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
                        const matches = cleaned.match(/-?\d+/g);
                        if (matches && matches.length > 0) {
                            resolve(matches[matches.length - 1]);
                        } else {
                            reject(new Error(`Model ${modelId} trả về rỗng`));
                        }
                    } catch (e) {
                        reject(e);
                    }
                },
                onerror: () => reject(new Error('Lỗi kết nối tới OpenRouter'))
            });
        });
    }

    function fillAndSubmit(inputEl, answer) {
        inputEl.focus();
        inputEl.value = answer;
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        inputEl.dispatchEvent(new Event('change', { bubbles: true }));

        const confirmBtn = document.getElementById('confirmMissionBtn');
        if (!confirmBtn) return;

        const timer = setInterval(() => {
            if (!confirmBtn.disabled) {
                clearInterval(timer);
                confirmBtn.click();
            }
        }, 300);
    }

    async function run() {
        if (isRunning) return;

        const imgEl = document.querySelector('.captcha-container img');
        const inputEl = document.querySelector('input[name="captcha"]');
        if (!imgEl || !inputEl) return;

        if (!imgEl.complete || imgEl.naturalWidth === 0) {
            imgEl.onload = run;
            return;
        }

        isRunning = true;
        showStatus('Đang nạp danh sách Key từ máy...', '#696cff');

        try {
            const keys = await loadKeysFromLocalFile();
            const startIdx = getCurrentKeyIndex(keys.length);
            const models = await getFreeVisionModels();
            const dataUrl = getDataUrl(imgEl);

            let lastError = null;

            for (let offset = 0; offset < keys.length; offset++) {
                const keyIdx = (startIdx + offset) % keys.length;
                const currentKey = keys[keyIdx];

                showStatus('AI đang đọc phép tính...', '#696cff', keyIdx, keys.length);

                for (const modelId of models.slice(0, 2)) {
                    try {
                        const result = await askOpenRouter(currentKey, modelId, dataUrl);
                        advanceKeyIndex(keyIdx, keys.length);

                        showStatus(`AI đã giải: ${result}`, '#16a34a', keyIdx, keys.length);
                        fillAndSubmit(inputEl, result);
                        isRunning = false;
                        return;
                    } catch (err) {
                        lastError = err;
                        if (/429|401|402|403|rate limit|quota|exceeded|invalid|credits/i.test(err.message)) {
                            break;
                        }
                    }
                }
            }

            showStatus(`Tất cả ${keys.length} Key đều bận/hết lượt: ${lastError?.message || ''}`, '#ef4444');
        } catch (err) {
            showStatus(`Lỗi: ${err.message}`, '#ef4444');
        } finally {
            isRunning = false;
        }
    }

    window.addEventListener('load', () => {
        setTimeout(run, 500);
    });
})();
