// HTTP Protocol Analyzer - Popup Script

let isScanning = false;

const btnScan = document.getElementById('btnScan');
const btnReset = document.getElementById('btnReset');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const logBox = document.getElementById('logBox');

// Khởi tạo
document.addEventListener('DOMContentLoaded', async () => {
  btnScan.addEventListener('click', toggleScan);
  btnReset.addEventListener('click', resetAll);

  try {
    const response = await sendMessage({ action: 'getState' });
    if (response) {
      isScanning = response.isScanning;
      updateScanButton();
      if (response.data) {
        updateUI(response.data);
      }
      if (isScanning) {
        addLog('Đang quét ngầm...', 'info');
      }
    }
  } catch (e) {
    addLog('Lỗi: ' + e.message, 'error');
  }
});

function sendMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

async function toggleScan() {
  try {
    if (!isScanning) {
      await sendMessage({ action: 'startScan' });
      isScanning = true;
      updateScanButton();
      setStatus('Đang quét...', 'active');
      addLog('Bắt đầu quét!', 'success');
      await captureCurrentTab();
    } else {
      const response = await sendMessage({ action: 'stopScan' });
      isScanning = false;
      updateScanButton();
      setStatus('Đã dừng', '');

      if (response && response.data) {
        updateUI(response.data);
        const total = response.data.h1.length + response.data.h2.length + response.data.h3.length;
        addLog(`Dừng. Tổng: ${total} request`, 'info');
      }
    }
  } catch (e) {
    addLog('Lỗi: ' + e.message, 'error');
  }
}

async function captureCurrentTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) return;

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: getVideoPlaybackData
    });

    if (results && results[0] && results[0].result) {
      const requests = results[0].result;

      if (requests.length > 0) {
        await sendMessage({ action: 'addRequests', requests });

        // Đếm theo protocol
        let h1 = 0, h2 = 0, h3 = 0;
        requests.forEach(r => {
          const p = r.protocol.toLowerCase();
          if (p === 'http/1.1' || p === 'http/1.0') h1++;
          else if (p === 'h2') h2++;
          else if (p === 'h3' || p.startsWith('h3-') || p === 'quic') h3++;
        });

        addLog(`Tìm thấy: H1=${h1}, H2=${h2}, H3=${h3}`, 'success');

        const state = await sendMessage({ action: 'getState' });
        if (state && state.data) updateUI(state.data);
      } else {
        addLog('Chưa có videoplayback', 'info');
      }
    }
  } catch (e) {
    addLog('Lỗi: ' + e.message, 'error');
  }
}

function getVideoPlaybackData() {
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

async function resetAll() {
  await sendMessage({ action: 'reset' });
  isScanning = false;
  updateScanButton();
  setStatus('Sẵn sàng', '');

  document.getElementById('h1Count').textContent = '0';
  document.getElementById('h2Count').textContent = '0';
  document.getElementById('h3Count').textContent = '0';
  document.getElementById('h1Avg').textContent = '--';
  document.getElementById('h2Avg').textContent = '--';
  document.getElementById('h3Avg').textContent = '--';
  document.getElementById('totalCount').textContent = '0';
  document.getElementById('winner').textContent = '--';

  document.getElementById('cardH1').classList.remove('winner', 'loser');
  document.getElementById('cardH2').classList.remove('winner', 'loser');
  document.getElementById('cardH3').classList.remove('winner', 'loser');

  logBox.innerHTML = '<div class="log-item">Đã reset.</div>';
}

function updateUI(data) {
  const h1 = data.h1 || [];
  const h2 = data.h2 || [];
  const h3 = data.h3 || [];

  const h1Count = h1.length;
  const h2Count = h2.length;
  const h3Count = h3.length;

  // Tính trung bình
  const h1Avg = h1Count > 0 ? h1.reduce((s, r) => s + r.duration, 0) / h1Count : 0;
  const h2Avg = h2Count > 0 ? h2.reduce((s, r) => s + r.duration, 0) / h2Count : 0;
  const h3Avg = h3Count > 0 ? h3.reduce((s, r) => s + r.duration, 0) / h3Count : 0;

  // Cập nhật số liệu
  document.getElementById('h1Count').textContent = h1Count;
  document.getElementById('h2Count').textContent = h2Count;
  document.getElementById('h3Count').textContent = h3Count;
  document.getElementById('h1Avg').textContent = h1Count > 0 ? h1Avg.toFixed(0) + 'ms' : '--';
  document.getElementById('h2Avg').textContent = h2Count > 0 ? h2Avg.toFixed(0) + 'ms' : '--';
  document.getElementById('h3Avg').textContent = h3Count > 0 ? h3Avg.toFixed(0) + 'ms' : '--';
  document.getElementById('totalCount').textContent = h1Count + h2Count + h3Count;

  // Xác định winner (chỉ so sánh những protocol có dữ liệu)
  const cardH1 = document.getElementById('cardH1');
  const cardH2 = document.getElementById('cardH2');
  const cardH3 = document.getElementById('cardH3');
  cardH1.classList.remove('winner', 'loser');
  cardH2.classList.remove('winner', 'loser');
  cardH3.classList.remove('winner', 'loser');

  // Tìm protocol nhanh nhất
  const protocols = [];
  if (h1Count > 0) protocols.push({ name: 'HTTP/1.1', avg: h1Avg, card: cardH1 });
  if (h2Count > 0) protocols.push({ name: 'HTTP/2', avg: h2Avg, card: cardH2 });
  if (h3Count > 0) protocols.push({ name: 'HTTP/3', avg: h3Avg, card: cardH3 });

  if (protocols.length >= 2) {
    // Sắp xếp theo avg (thấp = nhanh)
    protocols.sort((a, b) => a.avg - b.avg);

    // Winner là protocol đầu tiên (avg thấp nhất)
    protocols[0].card.classList.add('winner');
    document.getElementById('winner').textContent = protocols[0].name;

    // Loser là protocol cuối
    protocols[protocols.length - 1].card.classList.add('loser');
  } else if (protocols.length === 1) {
    document.getElementById('winner').textContent = protocols[0].name + ' (duy nhất)';
  } else {
    document.getElementById('winner').textContent = '--';
  }
}

function updateScanButton() {
  if (isScanning) {
    btnScan.textContent = 'Dừng quét';
    btnScan.classList.add('scanning');
  } else {
    btnScan.textContent = 'Bắt đầu quét';
    btnScan.classList.remove('scanning');
  }
}

function setStatus(text, state) {
  statusText.textContent = text;
  statusDot.classList.remove('active', 'error');
  if (state) statusDot.classList.add(state);
}

function addLog(message, type = '') {
  const item = document.createElement('div');
  item.className = 'log-item' + (type ? ' ' + type : '');
  const time = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  item.textContent = `[${time}] ${message}`;
  logBox.insertBefore(item, logBox.firstChild);
  while (logBox.children.length > 15) logBox.removeChild(logBox.lastChild);
}
