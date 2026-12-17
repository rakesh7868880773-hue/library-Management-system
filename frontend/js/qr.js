'use strict';

/**
 * Self-contained QR Code SVG generator (ISO/IEC 18004 Versions 1-4, Byte mode, EC Level L)
 * plus QR display & scanner modal helpers.
 */
window.LMS_QR = (function () {
  const VERSIONS = [
    { version: 1, size: 21, totalBytes: 26, dataBytes: 19, ecBytes: 7, remBits: 0, align: [] },
    { version: 2, size: 25, totalBytes: 44, dataBytes: 34, ecBytes: 10, remBits: 7, align: [6, 18] },
    { version: 3, size: 29, totalBytes: 70, dataBytes: 55, ecBytes: 15, remBits: 7, align: [6, 22] },
    { version: 4, size: 33, totalBytes: 100, dataBytes: 80, ecBytes: 20, remBits: 7, align: [6, 26] }
  ];

  // GF(256) log/antilog with primitive polynomial 0x11d (285)
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGf() {
    let x = 1;
    for (let i = 0; i < 255; i += 1) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i += 1) {
      EXP[i] = EXP[i - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i += 1) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j += 1) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsCompute(data, ecLen) {
    const gen = rsGenerator(ecLen);
    const res = new Uint8Array(data.length + ecLen);
    res.set(data);
    for (let i = 0; i < data.length; i += 1) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j += 1) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  function formatBits(mask) {
    const data = (0b01 << 3) | mask; // EC Level L = 01
    let rem = data << 10;
    const poly = 0b10100110111;
    for (let i = 14; i >= 10; i -= 1) {
      if ((rem >>> i) & 1) {
        rem ^= poly << (i - 10);
      }
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function toUtf8Bytes(str) {
    return new TextEncoder().encode(String(str));
  }

  function encodeMatrix(text) {
    const bytes = toUtf8Bytes(text);
    const spec = VERSIONS.find(v => bytes.length <= v.dataBytes - 2);
    if (!spec) {
      throw new Error('QR payload is too long.');
    }

    // Build bit stream: mode (0100) + length (8 bits) + payload + terminator + padding
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
    };

    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);

    const maxDataBits = spec.dataBytes * 8;
    const termLen = Math.min(4, maxDataBits - bits.length);
    pushBits(0, termLen);
    while (bits.length % 8 !== 0) bits.push(0);

    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (bits.length < maxDataBits) {
      pushBits(padBytes[padIdx % 2], 8);
      padIdx += 1;
    }

    const dataCodewords = new Uint8Array(spec.dataBytes);
    for (let i = 0; i < spec.dataBytes; i += 1) {
      let val = 0;
      for (let b = 0; b < 8; b += 1) val = (val << 1) | bits[i * 8 + b];
      dataCodewords[i] = val;
    }

    const ecCodewords = rsCompute(dataCodewords, spec.ecBytes);
    const allBits = [];
    for (const cw of dataCodewords) {
      for (let b = 7; b >= 0; b -= 1) allBits.push((cw >>> b) & 1);
    }
    for (const cw of ecCodewords) {
      for (let b = 7; b >= 0; b -= 1) allBits.push((cw >>> b) & 1);
    }
    for (let r = 0; r < spec.remBits; r += 1) allBits.push(0);

    const n = spec.size;
    const mod = Array.from({ length: n }, () => new Int8Array(n));      // 0 or 1
    const fixed = Array.from({ length: n }, () => new Uint8Array(n));   // 1 if function module

    const setFixed = (r, c, v) => {
      if (r < 0 || c < 0 || r >= n || c >= n) return;
      mod[r][c] = v ? 1 : 0;
      fixed[r][c] = 1;
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr += 1) {
        for (let dc = -1; dc <= 7; dc += 1) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || c < 0 || r >= n || c >= n) continue;
          const isDark =
            dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setFixed(r, c, isDark ? 1 : 0);
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, n - 7);
    drawFinder(n - 7, 0);

    // Alignment pattern (Versions 2-4 have one non-overlapping alignment at (n-7, n-7))
    if (spec.align.length) {
      const ar = spec.align[1];
      const ac = spec.align[1];
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFixed(ar + dr, ac + dc, dark ? 1 : 0);
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < n - 8; i += 1) {
      const dark = i % 2 === 0 ? 1 : 0;
      if (!fixed[6][i]) setFixed(6, i, dark);
      if (!fixed[i][6]) setFixed(i, 6, dark);
    }

    // Dark module & reserve format info areas
    setFixed(n - 8, 8, 1);
    for (let i = 0; i < 9; i += 1) {
      if (!fixed[8][i]) setFixed(8, i, 0);
      if (!fixed[i][8]) setFixed(i, 8, 0);
    }
    for (let i = n - 8; i < n; i += 1) {
      if (!fixed[8][i]) setFixed(8, i, 0);
      if (!fixed[i][8]) setFixed(i, 8, 0);
    }

    // Place data bits in zig-zag columns
    let bitIdx = 0;
    let upward = true;
    for (let col = n - 1; col >= 1; col -= 2) {
      if (col === 6) col -= 1;
      for (let step = 0; step < n; step += 1) {
        const r = upward ? n - 1 - step : step;
        for (let dc = 0; dc < 2; dc += 1) {
          const c = col - dc;
          if (!fixed[r][c]) {
            const bit = bitIdx < allBits.length ? allBits[bitIdx] : 0;
            bitIdx += 1;
            mod[r][c] = bit;
          }
        }
      }
      upward = !upward;
    }

    // Evaluate masks 0..7 and pick lowest penalty
    const maskFns = [
      (r, c) => (r + c) % 2 === 0,
      (r, c) => r % 2 === 0,
      (r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    function applyMask(maskIdx) {
      const grid = mod.map(row => Int8Array.from(row));
      const fn = maskFns[maskIdx];
      for (let r = 0; r < n; r += 1) {
        for (let c = 0; c < n; c += 1) {
          if (!fixed[r][c] && fn(r, c)) {
            grid[r][c] ^= 1;
          }
        }
      }
      const fmt = formatBits(maskIdx);
      for (let i = 0; i <= 5; i += 1) {
        const b = (fmt >>> (14 - i)) & 1;
        grid[8][i] = b;
        grid[n - 1 - i][8] = b;
      }
      grid[8][7] = (fmt >>> 8) & 1;
      grid[8][8] = (fmt >>> 7) & 1;
      grid[7][8] = (fmt >>> 6) & 1;
      for (let i = 9; i < 15; i += 1) {
        const b = (fmt >>> (14 - i)) & 1;
        grid[14 - i][8] = b;
        grid[8][n - 15 + i] = b;
      }
      grid[n - 7][8] = (fmt >>> 8) & 1;
      grid[8][n - 8] = (fmt >>> 7) & 1;
      grid[8][n - 7] = (fmt >>> 6) & 1;
      return grid;
    }

    function score(grid) {
      let pen = 0;
      for (let r = 0; r < n; r += 1) {
        let run = 1;
        for (let c = 1; c < n; c += 1) {
          if (grid[r][c] === grid[r][c - 1]) {
            run += 1;
            if (run === 5) pen += 3;
            else if (run > 5) pen += 1;
          } else {
            run = 1;
          }
        }
      }
      for (let c = 0; c < n; c += 1) {
        let run = 1;
        for (let r = 1; r < n; r += 1) {
          if (grid[r][c] === grid[r - 1][c]) {
            run += 1;
            if (run === 5) pen += 3;
            else if (run > 5) pen += 1;
          } else {
            run = 1;
          }
        }
      }
      return pen;
    }

    let bestGrid = applyMask(0);
    let bestScore = score(bestGrid);
    for (let m = 1; m < 8; m += 1) {
      const candidate = applyMask(m);
      const s = score(candidate);
      if (s < bestScore) {
        bestScore = s;
        bestGrid = candidate;
      }
    }

    return bestGrid;
  }

  function toSvg(text, px = 180) {
    const grid = encodeMatrix(text);
    const n = grid.length;
    const quiet = 3;
    const full = n + quiet * 2;
    let paths = '';
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        if (grid[r][c]) {
          paths += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${full}" height="${full}" fill="#ffffff"/><path d="${paths}" fill="#0b2447"/></svg>`;
  }

  function esc(val) {
    return String(val || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function openQrModal({ title, subtitle, code, meta }) {
    const svg = toSvg(code, 210);
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" style="max-width:420px;text-align:center">
        <div class="modal-header" style="margin-bottom:10px">
          <h3>${esc(title || 'QR Code Pass')}</h3>
          <button type="button" class="modal-close-btn" data-close aria-label="Close">&times;</button>
        </div>
        ${subtitle ? `<p style="color:var(--muted);font-size:13px;margin-bottom:14px">${esc(subtitle)}</p>` : ''}
        <div class="qr-box">${svg}</div>
        <div class="qr-code-text">${esc(code)}</div>
        ${meta ? `<p style="color:var(--muted);font-size:12px;margin-top:6px">${esc(meta)}</p>` : ''}
        <div class="modal-footer" style="justify-content:center;margin-top:16px">
          <button type="button" class="btn btn-ghost" data-close>Close</button>
          <button type="button" class="btn btn-primary" data-print>Print QR Label</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('is-open'));

    const close = () => {
      overlay.classList.remove('is-open');
      setTimeout(() => overlay.remove(), 200);
    };

    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('[data-close]')) close();
      if (e.target.closest('[data-print]')) {
        const win = window.open('', '_blank', 'width=420,height=520');
        if (win) {
          win.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>body{font-family:Segoe UI,sans-serif;text-align:center;padding:32px}code{display:block;margin-top:12px;font-size:14px}</style></head><body><h2>${esc(title)}</h2><p>${esc(subtitle || '')}</p>${svg}<code>${esc(code)}</code><script>window.onload=()=>{window.print();}</script></body></html>`);
          win.document.close();
        }
      }
    });
  }

  function openScannerModal({ title = 'Scan QR / Barcode', hint = 'Point camera at QR code, upload a QR image, or scan/type the code below.', placeholder = 'e.g. LMS:STUDENT:CS2021001 or CS2021001', onScan }) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" style="max-width:480px;text-align:left">
        <div class="modal-header">
          <h3>${esc(title)}</h3>
          <button type="button" class="modal-close-btn" data-close aria-label="Close">&times;</button>
        </div>
        <p style="font-size:13px;color:var(--muted);margin-bottom:14px">${esc(hint)}</p>
        <div class="qr-scanner-stage">
          <video id="qrVideo" autoplay playsinline muted class="hidden"></video>
          <div id="qrCamStatus" class="qr-cam-status">Click "Start Camera" to scan using webcam, or use manual / USB scanner input below.</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0">
          <button type="button" class="btn btn-ghost btn-sm" id="qrStartCamBtn">Start Camera</button>
          <label class="btn btn-ghost btn-sm" style="cursor:pointer">
            Upload QR Image
            <input type="file" id="qrFileInput" accept="image/*" hidden>
          </label>
        </div>
        <form id="qrManualForm" style="display:flex;gap:8px;margin-top:10px">
          <input class="input" id="qrManualInput" type="text" placeholder="${esc(placeholder)}" autocomplete="off" autofocus>
          <button type="submit" class="btn btn-primary">Lookup</button>
        </form>
      </div>`;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('is-open'));

    const video = overlay.querySelector('#qrVideo');
    const camStatus = overlay.querySelector('#qrCamStatus');
    const startBtn = overlay.querySelector('#qrStartCamBtn');
    const fileInput = overlay.querySelector('#qrFileInput');
    const manualForm = overlay.querySelector('#qrManualForm');
    const manualInput = overlay.querySelector('#qrManualInput');

    let stream = null;
    let scanTimer = null;

    const cleanup = () => {
      if (scanTimer) clearInterval(scanTimer);
      if (stream) {
        stream.getTracks().forEach(t => t.stop());
        stream = null;
      }
      overlay.classList.remove('is-open');
      setTimeout(() => overlay.remove(), 200);
    };

    const submitCode = code => {
      const clean = String(code || '').trim();
      if (!clean) return;
      cleanup();
      if (typeof onScan === 'function') onScan(clean);
    };

    startBtn.addEventListener('click', async () => {
      if (!('BarcodeDetector' in window)) {
        camStatus.textContent = 'Live camera QR decoding requires Chrome/Edge BarcodeDetector. Please use USB scanner, upload image, or type the code below.';
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.srcObject = stream;
        video.classList.remove('hidden');
        camStatus.textContent = 'Scanning camera feed…';
        const detector = new window.BarcodeDetector({ formats: ['qr_code', 'ean_13', 'code_128'] });
        scanTimer = setInterval(async () => {
          if (video.readyState < 2) return;
          try {
            const found = await detector.detect(video);
            if (found && found.length && found[0].rawValue) {
              submitCode(found[0].rawValue);
            }
          } catch (_) { /* ignore frame errors */ }
        }, 350);
      } catch (err) {
        camStatus.textContent = `Camera unavailable: ${err.message}`;
      }
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (!('BarcodeDetector' in window)) {
        camStatus.textContent = 'Image QR decoding requires Chrome/Edge BarcodeDetector. Please enter the code below.';
        return;
      }
      try {
        const bitmap = await createImageBitmap(file);
        const detector = new window.BarcodeDetector({ formats: ['qr_code', 'ean_13', 'code_128'] });
        const found = await detector.detect(bitmap);
        if (found && found.length && found[0].rawValue) {
          submitCode(found[0].rawValue);
        } else {
          camStatus.textContent = 'No QR code detected in the uploaded image.';
        }
      } catch (err) {
        camStatus.textContent = 'Could not read QR from image.';
      }
    });

    manualForm.addEventListener('submit', e => {
      e.preventDefault();
      submitCode(manualInput.value);
    });

    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('[data-close]')) cleanup();
    });
  }

  return { toSvg, openQrModal, openScannerModal, encodeMatrix };
})();
