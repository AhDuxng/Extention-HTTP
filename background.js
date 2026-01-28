// Background Service Worker

// State lưu trữ - thêm h1 cho HTTP/1.1
let state = {
    isScanning: false,
    data: { h1: [], h2: [], h3: [] }
};

// Xử lý message
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('[BG] Received:', message.action);

    switch (message.action) {
        case 'startScan':
            state.isScanning = true;
            state.data = { h1: [], h2: [], h3: [] };
            console.log('[BG] Scan started');
            sendResponse({ success: true });
            break;

        case 'stopScan':
            state.isScanning = false;
            console.log('[BG] Scan stopped. H1:', state.data.h1.length, 'H2:', state.data.h2.length, 'H3:', state.data.h3.length);
            sendResponse({ success: true, data: state.data });
            break;

        case 'getState':
            sendResponse({
                isScanning: state.isScanning,
                data: state.data
            });
            break;

        case 'addRequests':
            if (message.requests && Array.isArray(message.requests)) {
                let added = 0;
                message.requests.forEach(req => {
                    const protocol = (req.protocol || '').toLowerCase();

                    // Phân loại protocol
                    if (protocol === 'http/1.1' || protocol === 'http/1.0') {
                        state.data.h1.push(req);
                        added++;
                    } else if (protocol === 'h2' || protocol === 'http/2') {
                        state.data.h2.push(req);
                        added++;
                    } else if (protocol === 'h3' || protocol.startsWith('h3-') || protocol === 'quic') {
                        state.data.h3.push(req);
                        added++;
                    } else if (protocol) {
                        // Log protocol không xác định
                        console.log('[BG] Unknown protocol:', protocol);
                    }
                });
                console.log('[BG] Added', added, '| H1:', state.data.h1.length, 'H2:', state.data.h2.length, 'H3:', state.data.h3.length);
                sendResponse({ success: true, added });
            } else {
                sendResponse({ success: false, error: 'Invalid requests' });
            }
            break;

        case 'reset':
            state = {
                isScanning: false,
                data: { h1: [], h2: [], h3: [] }
            };
            console.log('[BG] State reset');
            sendResponse({ success: true });
            break;

        default:
            sendResponse({ success: false, error: 'Unknown action' });
    }

    return true;
});

// Tự động capture khi tab reload
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (!state.isScanning) return;
    if (changeInfo.status !== 'complete') return;
    if (!tab.url || !tab.url.includes('youtube.com')) return;

    console.log('[BG] Tab updated, will capture...');

    setTimeout(() => {
        chrome.scripting.executeScript({
            target: { tabId },
            func: captureVideoRequests
        }).then(results => {
            if (results && results[0] && results[0].result) {
                const requests = results[0].result;
                if (requests.length > 0) {
                    requests.forEach(req => {
                        const protocol = (req.protocol || '').toLowerCase();
                        if (protocol === 'http/1.1' || protocol === 'http/1.0') {
                            state.data.h1.push(req);
                        } else if (protocol === 'h2' || protocol === 'http/2') {
                            state.data.h2.push(req);
                        } else if (protocol === 'h3' || protocol.startsWith('h3-') || protocol === 'quic') {
                            state.data.h3.push(req);
                        }
                    });
                    console.log('[BG] Auto-captured', requests.length);
                }
            }
        }).catch(err => {
            console.log('[BG] Capture error:', err.message);
        });
    }, 3000);
});

function captureVideoRequests() {
    const entries = performance.getEntriesByType('resource');
    const results = [];

    for (const entry of entries) {
        if (entry.name.includes('videoplayback') && entry.nextHopProtocol) {
            results.push({
                protocol: entry.nextHopProtocol,
                duration: entry.duration || 0,
                ttfb: (entry.responseStart || 0) - (entry.requestStart || 0),
                size: entry.transferSize || 0
            });
        }
    }

    return results;
}
