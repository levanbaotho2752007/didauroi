// nammoadidaphat dung bug nua
/**
 * Crop: tiệm chỉnh ảnh thẻ. Kéo, chụm hai ngón, xoay, muốn mặt nằm đâu thì nằm.
 * Engine với hộp chỉnh ảnh xài chung một hàm draw(), nên chỉnh sao thì lên clip y vậy, không có vụ "ảnh chỉ mang tính minh họa".
 *
 * crop = { zoom: 1 là vừa khít khung, x, y: dời theo phần của khung (0.1 = một phần mười), turn: số lần xoay 90 độ }
 */
;(function () {
  'use strict';

  const MAX_ZOOM = 5;
  const W = 720, H = 1280;
  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fresh = () => ({ zoom: 1, x: 0, y: 0, turn: 0 });

  /* ========== Mở file ========== */

  function once(el, event, ms) {
    return new Promise((ok, no) => {
      const timer = setTimeout(() => no(new Error('Chờ lâu quá: ' + event)), ms);
      el.addEventListener(event, () => { clearTimeout(timer); ok(); }, { once: true });
      el.addEventListener('error', () => { clearTimeout(timer); no(new Error('File hư')); }, { once: true });
    });
  }

  async function load(file) {
    const url = URL.createObjectURL(file);
    if (!file.type.startsWith('video/')) {
      const el = new Image();
      el.src = url;
      await el.decode();
      return { el, video: false, dur: 1.6, w: el.naturalWidth, h: el.naturalHeight };
    }
    const el = document.createElement('video');
    el.muted = el.playsInline = true;
    el.preload = 'auto';
    const ready = once(el, 'loadeddata', 10000);
    el.src = url;
    el.load();
    el.play().then(() => el.pause()).catch(() => {}); // iPhone lười, phải hích cho chạy một cái nó mới chịu giải mã khung đầu
    await ready;
    const seen = once(el, 'seeked', 3000).catch(() => {});
    el.currentTime = 0.05;
    await seen;
    return { el, video: true, dur: Math.min(el.duration || 4, 4.9), w: el.videoWidth, h: el.videoHeight };
  }

  /* ========== Đặt ảnh vào khung ========== */

  // Ảnh sau khi xoay rộng dài bao nhiêu, và phóng cỡ nào thì vừa khít
  function measure(m, crop, w, h) {
    const lying = crop.turn % 2, bw = lying ? m.h : m.w, bh = lying ? m.w : m.h;
    const cover = Math.max(w / bw, h / bh);
    return { bw, bh, cover, least: Math.min(w / bw, h / bh) / cover };
  }

  // Không cho kéo lố làm hở khung. Ảnh nhỏ hơn khung thì đứng yên chính giữa
  function tidy(m, crop) {
    const { bw, bh, cover, least } = measure(m, crop, W, H);
    crop.zoom = clamp(crop.zoom, least, MAX_ZOOM);
    const s = cover * crop.zoom;
    const roomX = Math.max(0, bw * s / W - 1) / 2, roomY = Math.max(0, bh * s / H - 1) / 2;
    crop.x = clamp(crop.x, -roomX, roomX);
    crop.y = clamp(crop.y, -roomY, roomY);
  }

  function draw(ctx, m, crop, w, h, push = 1) {
    const { bw, bh, cover } = measure(m, crop, w, h);
    const put = (scale, x, y) => {
      ctx.save();
      ctx.translate(w / 2 + x, h / 2 + y);
      ctx.rotate(crop.turn * Math.PI / 2);
      ctx.drawImage(m.el, -m.w * scale / 2, -m.h * scale / 2, m.w * scale, m.h * scale);
      ctx.restore();
    };
    const s = cover * crop.zoom * push;
    if (bw * s < w - 1 || bh * s < h - 1) { // thu nhỏ còn hở viền: lót bản phóng to, tối thui phía sau cho đỡ trống
      put(cover * 1.1, 0, 0);
      ctx.fillStyle = 'rgba(8,12,24,.72)';
      ctx.fillRect(0, 0, w, h);
    }
    put(s, crop.x * w * push, crop.y * h * push);
  }

  /* ========== Hộp chỉnh ========== */

  // Trả về crop mới, hoặc null nếu bấm Hủy
  function edit(m, current) {
    const box = $('crop-dialog'), canvas = $('crop-canvas'), slider = $('crop-zoom'), ctx = canvas.getContext('2d');
    let crop = { ...current };

    // Thanh trượt đi theo cấp số nhân, chứ đi đều thì đoạn đầu nhảy cóc đoạn cuối bò
    const least = () => measure(m, crop, W, H).least;
    const toSlider = z => Math.log(z / least()) / Math.log(MAX_ZOOM / least()) * 100;
    const fromSlider = v => least() * Math.pow(MAX_ZOOM / least(), v / 100);

    const paint = () => {
      tidy(m, crop);
      slider.value = toSlider(crop.zoom);
      draw(ctx, m, crop, W, H);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,.38)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      [1, 2].forEach(i => { ctx.moveTo(W * i / 3, 0); ctx.lineTo(W * i / 3, H); ctx.moveTo(0, H * i / 3); ctx.lineTo(W, H * i / 3); });
      ctx.stroke();
      ctx.fillStyle = 'rgba(20,24,44,.42)'; // chỗ này lát chữ đè lên, né cái mặt ra
      ctx.fillRect(0, 0, W, 345);
      ctx.fillStyle = '#fbe19a';
      ctx.font = '600 34px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(window.t('crop_title_zone'), W / 2, 188);
      ctx.restore();
    };

    // Phóng quanh điểm (px, py), tính từ giữa khung. Có vậy chụm ở đâu nó mới phóng ở đó
    const zoomAt = (z, px, py) => {
      const before = crop.zoom;
      crop.zoom = clamp(z, least(), MAX_ZOOM);
      const k = crop.zoom / before;
      crop.x = px + (crop.x - px) * k;
      crop.y = py + (crop.y - py) * k;
    };

    const fingers = new Map();
    const spot = e => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.5 };
    };
    const spread = () => { // giữa hai ngón và khoảng cách giữa chúng
      const [a, b = a] = [...fingers.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot((a.x - b.x) * W, (a.y - b.y) * H) };
    };
    canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, spot(e)); };
    canvas.onpointermove = e => {
      if (!fingers.has(e.pointerId)) return;
      const was = spread();
      fingers.set(e.pointerId, spot(e));
      const now = spread();
      crop.x += now.x - was.x;
      crop.y += now.y - was.y;
      if (was.gap > 10) zoomAt(crop.zoom * now.gap / was.gap, now.x, now.y);
      paint();
    };
    canvas.onpointerup = canvas.onpointercancel = e => fingers.delete(e.pointerId);
    canvas.onwheel = e => { e.preventDefault(); const p = spot(e); zoomAt(crop.zoom * Math.exp(-e.deltaY / 500), p.x, p.y); paint(); };
    slider.oninput = () => { zoomAt(fromSlider(Number(slider.value)), 0, 0); paint(); };
    $('crop-turn').onclick = () => { crop.turn = (crop.turn + 1) % 4; crop.x = crop.y = 0; crop.zoom = 1; paint(); };
    $('crop-fit').onclick = () => { crop.zoom = least(); paint(); };
    $('crop-reset').onclick = () => { crop = fresh(); paint(); };

    box.showModal();
    paint();
    return new Promise(ok => {
      let answer = null;
      $('crop-ok').onclick = () => { answer = crop; box.close(); };
      $('crop-cancel').onclick = () => box.close();
      box.addEventListener('close', () => ok(answer), { once: true });
    });
  }
  // Chỉnh ba tiếng cho đúng góc nghiêng thần thánh, lên hình được một giây sáu.

  window.Crop = { load, draw, edit, fresh, W, H };
})();
