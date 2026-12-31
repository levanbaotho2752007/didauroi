// video.js — Xuất video MP4 từ animation bản đồ
(function () {
  'use strict';

  var W = 720, H = 1280, FPS_DEFAULT = 30;
  var ffmpeg = null;
  var cancelled = false;
  var vehicleSvgCache = {}; // id → Image, tránh serialize mỗi frame
  var lastVehicleSvgId = null; // track vehicle type changes

  // Vẽ hình chữ nhật bo góc lên canvas (chỉ path, chưa fill)
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // Lazy-load ffmpeg.wasm (single-threaded, không cần SharedArrayBuffer)
  async function ensureFFmpeg() {
    if (ffmpeg && ffmpeg.loaded) return ffmpeg;
    var FF = (window.FFmpegWASM || window.FFmpeg || {}).FFmpeg;
    if (!FF) throw new Error('FFmpeg chưa được tải. Kiểm tra script tag.');
    var ff = new FF();
    // Load single-threaded core — tương thích mọi browser, không cần COOP/COEP headers
    await ff.load({
      coreURL: 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.js'
    });
    ff.loaded = true;
    ffmpeg = ff;
    return ffmpeg;
  }

  // Số đệm 6 chữ số cho tên frame
  function pad(n) {
    return String(n).padStart(6, '0');
  }

  // Canvas -> Blob dạng JPEG
  function canvasToBlob(canvas, quality) {
    return new Promise(function (resolve) {
      canvas.toBlob(resolve, 'image/jpeg', quality || 0.9);
    });
  }

  // Vẽ overlay DOM lên canvas (vì WebGL không chứa các lớp HTML)
  function drawOverlays(ctx) {
    ctx.save();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;

    // Bộ đếm khoảng cách
    var distEl = document.getElementById('distance-counter');
    if (distEl && parseFloat(getComputedStyle(distEl).opacity) > 0.01) {
      ctx.font = '900 93px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = 10;
      ctx.fillText(distEl.textContent, 360, 130);
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
    }

    // Branding
    var brandEl = document.getElementById('branding');
    if (brandEl && parseFloat(getComputedStyle(brandEl).opacity) > 0.01) {
      ctx.font = '600 26px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.globalAlpha = 0.85;
      ctx.fillText(brandEl.textContent, 360, 165);
      ctx.globalAlpha = 1;
    }

    // Icon phương tiện (SVG → canvas)
    var vehicleEl = document.getElementById('vehicle-icon');
    if (vehicleEl && vehicleEl.style.display !== 'none') {
      var vLeft = parseFloat(vehicleEl.style.left) / 100 * W;
      var vTop = parseFloat(vehicleEl.style.top) / 100 * H;
      var angleDeg = parseFloat(vehicleEl.style.rotate) || 0;
      // Tìm SVG đang active
      var activeSvg = vehicleEl.querySelector('svg[style*="block"]') || vehicleEl.querySelector('svg.active');
      if (activeSvg) {
        ctx.save();
        ctx.translate(vLeft, vTop);
        ctx.rotate(angleDeg * Math.PI / 180);
        var vSize = 140; // kích thước vehicle trên canvas 720px (28cqw ≈ 140px)
        // Serialize SVG → Image → drawImage
        try {
          var svgStr = new XMLSerializer().serializeToString(activeSvg);
          var vImg = vehicleSvgCache[activeSvg.id];
          if (!vImg) {
            vImg = new Image();
            vImg.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);
            vehicleSvgCache[activeSvg.id] = vImg;
          }
          if (vImg.complete && vImg.naturalWidth > 0) {
            ctx.drawImage(vImg, -vSize / 2, -vSize / 2, vSize, vSize);
          }
        } catch (e) { /* fallback bỏ qua */ }
        ctx.restore();
      }
    }

    // Nhãn địa điểm (cờ quốc gia + tên)
    var labels = document.querySelectorAll('.location-label');
    labels.forEach(function (label) {
      if (parseFloat(getComputedStyle(label).opacity) < 0.1) return;
      var left = parseFloat(label.style.left) / 100 * W;
      var top = parseFloat(label.style.top) / 100 * H;

      // Lấy flag và tên từ DOM elements
      var flagEl = label.querySelector('.label-flag');
      var nameSpan = label.querySelector('span:last-child');
      var flagText = flagEl ? flagEl.textContent : '★';
      var nameText = nameSpan ? nameSpan.textContent : label.textContent;
      var isStar = flagEl && flagEl.classList.contains('star');

      ctx.font = '700 26px system-ui, sans-serif';
      ctx.textAlign = 'left';
      var tw = ctx.measureText(nameText).width;
      var flagW = 38; // vùng cờ/sao
      var padX = 10;
      var boxW = flagW + padX + tw + 16;
      var boxH = 42;
      var boxX = left - boxW / 2;
      var boxY = top - 54;

      // Nền rounded (vẽ rect đơn giản)
      ctx.fillStyle = 'rgba(18,16,12,0.9)';
      roundRect(ctx, boxX, boxY, boxW, boxH, 14);
      ctx.fill();

      if (isStar) {
        // Ô sao đỏ
        ctx.fillStyle = '#d8261c';
        roundRect(ctx, boxX + 4, boxY + 2, 38, 38, 10);
        ctx.fill();
        ctx.fillStyle = '#ffde2e';
        ctx.font = '26px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('\u2605', boxX + 23, boxY + 30);
      } else {
        // Cờ quốc gia (emoji)
        ctx.font = '30px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(flagText, boxX + 22, boxY + 32);
      }

      // Tên địa điểm
      ctx.fillStyle = '#fff';
      ctx.font = '700 26px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(nameText, boxX + flagW + padX, boxY + 30);
      ctx.textAlign = 'center';
    });

    // Overlay mở đầu
    var openEl = document.getElementById('opening-overlay');
    if (openEl && openEl.style.display !== 'none' && parseFloat(openEl.style.opacity) > 0) {
      ctx.globalAlpha = parseFloat(openEl.style.opacity);
      // Ảnh nền (nếu có)
      var img = openEl.querySelector('img');
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, 0, 0, W, H);
      }
      // Text
      var textDiv = openEl.querySelector('div');
      if (textDiv) {
        ctx.font = '800 65px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff';
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 12;
        ctx.fillText(textDiv.textContent, 360, 640);
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
      }
      ctx.globalAlpha = 1;
    }

    // Month label (tháng mấy)
    var monthEl = document.getElementById('month-label');
    if (monthEl && parseFloat(getComputedStyle(monthEl).opacity) > 0.01) {
      ctx.font = '600 24px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.globalAlpha = parseFloat(getComputedStyle(monthEl).opacity);
      ctx.fillText(monthEl.textContent, 360, 200);
      ctx.globalAlpha = 1;
    }

    // Earth-laps counter (vòng Trái Đất)
    var earthLapsEl = document.getElementById('earth-laps');
    if (earthLapsEl && parseFloat(getComputedStyle(earthLapsEl).opacity) > 0.01) {
      var lapsAlpha = parseFloat(getComputedStyle(earthLapsEl).opacity);
      ctx.globalAlpha = lapsAlpha;
      ctx.textAlign = 'center';
      // Số lớn
      var lapsNumEl = document.getElementById('earth-laps-number');
      if (lapsNumEl) {
        ctx.font = '900 144px system-ui, sans-serif';
        ctx.fillStyle = '#fff';
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = 15;
        ctx.fillText(lapsNumEl.textContent, 360, 1080);
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
      }
      // Label "vòng Trái Đất"
      var lapsLabelEl = document.getElementById('earth-laps-label');
      if (lapsLabelEl) {
        ctx.font = '700 36px system-ui, sans-serif';
        ctx.fillStyle = '#fff';
        ctx.globalAlpha = lapsAlpha * 0.9;
        ctx.fillText(lapsLabelEl.textContent, 360, 1130);
      }
      ctx.globalAlpha = 1;
    }

    // Stats overlay (kết quả cuối)
    var statsOv = document.getElementById('stats-overlay');
    if (statsOv && parseFloat(getComputedStyle(statsOv).opacity) > 0.01) {
      var statsAlpha = parseFloat(getComputedStyle(statsOv).opacity);
      ctx.globalAlpha = statsAlpha;
      ctx.textAlign = 'center';
      // Chi tiết: "XX chuyến · X quốc gia"
      var detailEl = document.getElementById('stats-detail');
      if (detailEl && detailEl.textContent) {
        ctx.font = '600 26px system-ui, sans-serif';
        ctx.fillStyle = '#fff';
        ctx.fillText(detailEl.textContent, 360, 180);
      }
      // Flags
      var flagsEl = document.getElementById('stats-flags');
      if (flagsEl && flagsEl.textContent) {
        ctx.font = '43px system-ui';
        ctx.fillText(flagsEl.textContent, 360, 230);
      }
      // Badge (custom text, nền xanh)
      var badgeEl = document.getElementById('stats-badge');
      if (badgeEl && badgeEl.style.display !== 'none' && badgeEl.textContent) {
        ctx.font = '600 23px system-ui, sans-serif';
        var bw = ctx.measureText(badgeEl.textContent).width + 60;
        var bh = 42;
        var bx = 360 - bw / 2;
        var by = 260;
        ctx.fillStyle = 'rgba(60,120,255,0.85)';
        roundRect(ctx, bx, by, bw, bh, 21);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(badgeEl.textContent, 360, by + 29);
      }
      ctx.globalAlpha = 1;
    }

    // Overlay kết thúc (closing-overlay — không dùng nữa nhưng giữ fallback)
    var closeEl = document.getElementById('closing-overlay');
    if (closeEl && closeEl.style.display !== 'none' && parseFloat(closeEl.style.opacity) > 0) {
      ctx.globalAlpha = parseFloat(closeEl.style.opacity);
      ctx.fillStyle = 'rgba(13,12,10,0.7)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      var divs = closeEl.querySelectorAll('div');
      var yStart = 580;
      divs.forEach(function (div, i) {
        ctx.font = (i === 0 ? '700 36px' : '400 29px') + ' system-ui, sans-serif';
        ctx.fillText(div.textContent, 360, yStart + i * 50);
      });
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  // Cập nhật thanh tiến trình
  function updateProgress(fraction, text) {
    var bar = document.getElementById('progress-fill');
    var label = document.getElementById('progress-text');
    if (bar) bar.style.width = Math.round(fraction * 100) + '%';
    if (label && text) label.textContent = text;
  }

  function showProgress(show) {
    var el = document.getElementById('export-progress');
    if (el) el.style.display = show ? '' : 'none';
  }

  // Dọn file tạm trong ffmpeg
  async function cleanup(ff, totalFrames) {
    try {
      for (var i = 0; i < totalFrames; i++) {
        await ff.deleteFile('frame' + pad(i) + '.jpg').catch(function () {});
      }
      await ff.deleteFile('output.mp4').catch(function () {});
    } catch (_) { /* bỏ qua */ }
  }

  // === API chính ===
  window.VideoExport = {
    isReady: function () {
      return ffmpeg !== null;
    },

    cancel: function () {
      cancelled = true;
    },

    export: async function (config) {
      config = config || {};
      cancelled = false;
      var fps = config.fps || FPS_DEFAULT;

      showProgress(true);
      var duration = AnimationEngine.getDuration();
      var totalFrames = Math.ceil(duration * fps);

      // Ước tính thời gian: ~50ms/frame chụp + ~30% thêm cho mã hoá
      var estimatedSec = Math.ceil(totalFrames * 0.05 * 1.3);
      var estMin = Math.floor(estimatedSec / 60);
      var estSecRem = estimatedSec % 60;
      var estText = estMin > 0
        ? '~' + estMin + ' phút ' + estSecRem + 's'
        : '~' + estimatedSec + ' giây';
      updateProgress(0, 'Đang tải bộ mã hoá... (ước tính ' + estText + ')');

      var canvas = document.getElementById('record-canvas');
      var ctx = canvas.getContext('2d');

      // Thử load FFmpeg trước, nếu thất bại → fallback MediaRecorder
      var ff = null;
      var useMediaRecorder = false;
      try {
        ff = await ensureFFmpeg();
      } catch (e) {
        // FFmpeg không load được (iOS Safari, thiếu SharedArrayBuffer, v.v.)
        // → chuyển sang MediaRecorder fallback
        if (typeof MediaRecorder !== 'undefined') {
          useMediaRecorder = true;
        } else {
          showProgress(false);
          alert('Trình duyệt không hỗ trợ xuất video. Hãy dùng Chrome trên máy tính.');
          throw e;
        }
      }

      var frameStartTime = performance.now();

      if (useMediaRecorder) {
        // === FALLBACK: MediaRecorder + canvas.captureStream() ===
        // Hoạt động trên iOS Safari, không cần SharedArrayBuffer
        updateProgress(0, 'Đang ghi video trực tiếp... (ước tính ' + estText + ')');

        // Chọn mime type phù hợp — Safari hỗ trợ mp4, Chrome hỗ trợ webm
        var mimeType = 'video/mp4';
        if (typeof MediaRecorder.isTypeSupported === 'function') {
          if (MediaRecorder.isTypeSupported('video/mp4;codecs=avc1')) {
            mimeType = 'video/mp4;codecs=avc1';
          } else if (MediaRecorder.isTypeSupported('video/mp4')) {
            mimeType = 'video/mp4';
          } else if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9')) {
            mimeType = 'video/webm;codecs=vp9';
          } else if (MediaRecorder.isTypeSupported('video/webm')) {
            mimeType = 'video/webm';
          }
        }
        var fileExt = mimeType.startsWith('video/webm') ? 'webm' : 'mp4';

        var stream = canvas.captureStream(fps);
        var recorder = new MediaRecorder(stream, {
          mimeType: mimeType.split(';')[0], // MediaRecorder chỉ cần phần trước dấu ;
          videoBitsPerSecond: 5000000 // 5 Mbps
        });
        var chunks = [];
        recorder.ondataavailable = function (e) { if (e.data.size > 0) chunks.push(e.data); };

        var recDone = new Promise(function (resolve) {
          recorder.onstop = function () { resolve(); };
        });
        recorder.start(100); // thu chunk mỗi 100ms

        // Render từng frame theo real-time (MediaRecorder ghi từ canvas stream)
        for (var i = 0; i < totalFrames; i++) {
          if (cancelled) {
            recorder.stop();
            showProgress(false);
            return null;
          }

          var t = i / fps;
          AnimationEngine.renderFrame(t);
          MapEngine.renderToCanvas(ctx);
          drawOverlays(ctx);

          // Chờ 1 frame time để MediaRecorder kịp capture
          await new Promise(function (r) { requestAnimationFrame(r); });

          var frac = (i + 1) / totalFrames * 0.9;
          var elapsedMs = performance.now() - frameStartTime;
          var msPerFrame = elapsedMs / (i + 1);
          var remainSec = Math.ceil((totalFrames - i - 1) * msPerFrame / 1000);
          var remMin = Math.floor(remainSec / 60);
          var remSec = remainSec % 60;
          var remainText = remMin > 0
            ? '~' + remMin + ':' + (remSec < 10 ? '0' : '') + remSec + ' còn lại'
            : '~' + remainSec + 's còn lại';
          updateProgress(frac, 'Frame ' + (i + 1) + '/' + totalFrames + ' · ' + remainText);
          if (config.onProgress) config.onProgress(frac);
        }

        recorder.stop();
        await recDone;

        updateProgress(0.95, 'Đang xuất file...');
        var mp4Blob = new Blob(chunks, { type: mimeType.split(';')[0] });

        // Tải về
        var url = URL.createObjectURL(mp4Blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'di-dau-roi-' + (config.year || new Date().getFullYear()) + '.' + fileExt;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);

        var totalSec = Math.round((performance.now() - frameStartTime) / 1000);
        var tMin = Math.floor(totalSec / 60);
        var tSec = totalSec % 60;
        var doneText = tMin > 0
          ? 'Hoàn tất! (' + tMin + ':' + (tSec < 10 ? '0' : '') + tSec + ')'
          : 'Hoàn tất! (' + totalSec + 's)';
        updateProgress(1, doneText);
        if (config.onProgress) config.onProgress(1);
        if (config.onComplete) config.onComplete(mp4Blob);
        setTimeout(function () { showProgress(false); }, 3000);
        return mp4Blob;
      }

      // === CÁCH CHÍNH: FFmpeg frame-by-frame ===
      updateProgress(0, 'Chụp frame 0/' + totalFrames + ' · ' + estText);
      for (var i = 0; i < totalFrames; i++) {
        if (cancelled) {
          await cleanup(ff, i);
          showProgress(false);
          return null;
        }

        var t = i / fps;
        AnimationEngine.renderFrame(t);
        MapEngine.renderToCanvas(ctx);
        drawOverlays(ctx);

        var blob = await canvasToBlob(canvas);
        var buf = new Uint8Array(await blob.arrayBuffer());
        await ff.writeFile('frame' + pad(i) + '.jpg', buf);

        var frac = (i + 1) / totalFrames * 0.7; // 70% cho chụp frame

        // Tính thời gian còn lại dựa trên tốc độ thực tế
        var elapsedMs = performance.now() - frameStartTime;
        var msPerFrame = elapsedMs / (i + 1);
        var remainFrames = totalFrames - (i + 1);
        // Thêm ~30% thời gian cho mã hoá
        var remainSec = Math.ceil((remainFrames * msPerFrame + totalFrames * msPerFrame * 0.3) / 1000);
        var remMin = Math.floor(remainSec / 60);
        var remSec = remainSec % 60;
        var remainText = remMin > 0
          ? '~' + remMin + ':' + (remSec < 10 ? '0' : '') + remSec + ' còn lại'
          : '~' + remainSec + 's còn lại';
        updateProgress(frac, 'Frame ' + (i + 1) + '/' + totalFrames + ' · ' + remainText);
        if (config.onProgress) config.onProgress(frac);
      }

      // Mã hoá MP4
      updateProgress(0.7, 'Đang mã hoá video...');
      try {
        await ff.exec([
          '-framerate', String(fps),
          '-i', 'frame%06d.jpg',
          '-c:v', 'libx264',
          '-pix_fmt', 'yuv420p',
          '-preset', 'fast',
          '-crf', '23',
          'output.mp4'
        ]);
      } catch (e) {
        await cleanup(ff, totalFrames);
        showProgress(false);
        alert('Lỗi mã hoá: ' + e.message);
        throw e;
      }

      updateProgress(0.95, 'Đang xuất file...');

      var data = await ff.readFile('output.mp4');
      var mp4Blob = new Blob([data.buffer], { type: 'video/mp4' });

      // Dọn file tạm
      await cleanup(ff, totalFrames);

      // Tải về
      var url = URL.createObjectURL(mp4Blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'di-dau-roi-' + (config.year || new Date().getFullYear()) + '.mp4';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);

      // Tính tổng thời gian thực tế
      var totalSec = Math.round((performance.now() - frameStartTime) / 1000);
      var tMin = Math.floor(totalSec / 60);
      var tSec = totalSec % 60;
      var doneText = tMin > 0
        ? 'Hoàn tất! (' + tMin + ':' + (tSec < 10 ? '0' : '') + tSec + ')'
        : 'Hoàn tất! (' + totalSec + 's)';
      updateProgress(1, doneText);
      if (config.onProgress) config.onProgress(1);
      if (config.onComplete) config.onComplete(mp4Blob);

      setTimeout(function () { showProgress(false); }, 3000);
      return mp4Blob;
    }
  };
})();
