// video.js — Xuất video MP4 từ animation bản đồ
(function () {
  'use strict';

  var W = 720, H = 1280, FPS_DEFAULT = 30;
  var ffmpeg = null;
  var cancelled = false;

  // Lazy-load ffmpeg.wasm
  async function ensureFFmpeg() {
    if (ffmpeg) return ffmpeg;
    var FF = (window.FFmpegWASM || window.FFmpeg || {}).FFmpeg;
    if (!FF) throw new Error('FFmpeg chưa được tải. Kiểm tra script tag.');
    ffmpeg = new FF();
    await ffmpeg.load();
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

    // Icon phương tiện
    var vehicleEl = document.getElementById('vehicle-icon');
    if (vehicleEl && vehicleEl.style.display !== 'none') {
      var vLeft = parseFloat(vehicleEl.style.left) / 100 * W;
      var vTop = parseFloat(vehicleEl.style.top) / 100 * H;
      ctx.font = '65px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(vehicleEl.textContent, vLeft, vTop);
    }

    // Nhãn địa điểm
    var labels = document.querySelectorAll('.location-label');
    labels.forEach(function (label) {
      if (parseFloat(getComputedStyle(label).opacity) < 0.1) return;
      var left = parseFloat(label.style.left) / 100 * W;
      var top = parseFloat(label.style.top) / 100 * H;
      ctx.font = '700 26px system-ui, sans-serif';
      ctx.textAlign = 'left';
      var text = label.textContent;
      var tw = ctx.measureText(text).width;
      // Nền nhãn
      ctx.fillStyle = 'rgba(18,16,12,0.9)';
      var boxX = left - tw / 2 - 48;
      var boxY = top - 50;
      ctx.fillRect(boxX, boxY, tw + 60, 42);
      // Ô sao đỏ
      ctx.fillStyle = '#d8261c';
      ctx.fillRect(boxX + 4, boxY + 2, 38, 38);
      // Ngôi sao
      ctx.fillStyle = '#ffde2e';
      ctx.font = '26px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('\u2605', boxX + 23, top - 24);
      // Tên địa điểm
      ctx.fillStyle = '#fff';
      ctx.font = '700 26px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(text, boxX + 46, top - 24);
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

    // Overlay kết thúc
    var closeEl = document.getElementById('closing-overlay');
    if (closeEl && closeEl.style.display !== 'none' && parseFloat(closeEl.style.opacity) > 0) {
      ctx.globalAlpha = parseFloat(closeEl.style.opacity);
      // Nền mờ
      ctx.fillStyle = 'rgba(13,12,10,0.7)';
      ctx.fillRect(0, 0, W, H);
      // Nội dung text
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
      updateProgress(0, 'Đang tải bộ mã hoá...');

      var ff;
      try {
        ff = await ensureFFmpeg();
      } catch (e) {
        showProgress(false);
        alert('Không tải được FFmpeg: ' + e.message);
        throw e;
      }

      var canvas = document.getElementById('record-canvas');
      var ctx = canvas.getContext('2d');
      var duration = AnimationEngine.getDuration();
      var totalFrames = Math.ceil(duration * fps);

      // Vòng lặp chụp frame
      updateProgress(0, 'Đang chụp frame...');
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
        updateProgress(frac, 'Frame ' + (i + 1) + '/' + totalFrames);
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

      updateProgress(1, 'Hoàn tất!');
      if (config.onProgress) config.onProgress(1);
      if (config.onComplete) config.onComplete(mp4Blob);

      setTimeout(function () { showProgress(false); }, 2000);
      return mp4Blob;
    }
  };
})();
