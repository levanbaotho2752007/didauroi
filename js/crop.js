// nammoadidaphat dung bug nua
/**
 * Crop: tiệm chỉnh ảnh thẻ. Kéo, chụm hai ngón, xoay, muốn mặt nằm đâu thì nằm.
 * Engine với hộp chỉnh ảnh xài chung một hàm draw(), nên chỉnh sao thì lên clip y vậy, không có vụ "ảnh chỉ mang tính minh họa".
 *
 * Video thì cắt được khúc nào hay thì lấy, ảnh thì muốn phơi mấy giây tùy độ tự tin.
 *
 * crop = { zoom: 1 là vừa khít khung, x, y: dời theo phần của khung (0.1 = một phần mười), turn: số lần xoay 90 độ }
 */
;(function () {
  'use strict';

  const MAX_ZOOM = 5;
  const LONGEST = 10, SHORTEST = 0.5; // giây. Mở đầu dài quá mười giây là người ta lướt mất tiêu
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
      return { el, video: false, w: el.naturalWidth, h: el.naturalHeight };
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
    return { el, video: true, length: Number.isFinite(el.duration) ? el.duration : 4, w: el.videoWidth, h: el.videoHeight };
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

  // Khúc lấy mặc định của file mới mở
  const span = m => m.video ? { from: 0, dur: Math.min(m.length, 4.9) } : { from: 0, dur: 1.6 };

  /* ========== Cắt video ========== */

  // Gắn thanh cắt vào hộp. cut = { from, dur } bị sửa trực tiếp, onFrame() gọi khi có khung hình mới cần vẽ
  function trimmer(m, cut, onFrame) {
    const bar = $('trim-bar'), win = $('trim-window'), play = $('trim-play'), v = m.el, L = m.length;
    const least = Math.min(SHORTEST, L), most = Math.min(LONGEST, L);
    const sec = n => n.toLocaleString(window.currentLang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    let playing = false, dead = false, wanted = null;

    const show = () => {
      win.style.left = cut.from / L * 100 + '%';
      win.style.width = cut.dur / L * 100 + '%';
      $('trim-text').textContent = window.t('trim_text', { s: sec(cut.dur), a: sec(cut.from), b: sec(cut.from + cut.dur) });
      [['trim-from', cut.from], ['trim-to', cut.from + cut.dur]].forEach(([id, now]) => {
        $(id).setAttribute('aria-valuemin', 0);
        $(id).setAttribute('aria-valuemax', L.toFixed(1));
        $(id).setAttribute('aria-valuenow', now.toFixed(1));
      });
      play.textContent = window.t(playing ? 'trim_stop' : 'trim_play');
    };

    // Kéo nhanh thì chỉ tua tới chỗ mới nhất, bắt tua từng chỗ một là video nó nghỉ chơi
    const seek = to => {
      wanted = to;
      if (v.seeking) return;
      v.currentTime = to;
      wanted = null;
    };
    const seeked = () => {
      if (dead) return;
      onFrame();
      if (wanted !== null) seek(wanted);
    };
    v.addEventListener('seeked', seeked);

    const stop = () => { playing = false; v.pause(); show(); };
    const loop = () => {
      if (!playing || dead) return;
      if (v.currentTime >= cut.from + cut.dur || v.ended) { v.currentTime = cut.from; v.play().catch(stop); }
      onFrame();
      requestAnimationFrame(loop);
    };
    play.onclick = () => {
      if (playing) return stop();
      playing = true;
      v.currentTime = cut.from;
      v.play().then(loop).catch(stop);
      show();
    };

    // which: 'from' kéo đầu, 'to' kéo đuôi, 'all' xách nguyên khúc đi
    const move = (which, from, to) => {
      if (playing) stop();
      if (which === 'all') {
        cut.from = clamp(from, 0, L - cut.dur);
        seek(cut.from);
      } else if (which === 'from') {
        const end = cut.from + cut.dur;
        cut.from = clamp(from, 0, end - least);
        cut.dur = Math.min(most, end - cut.from);
        seek(cut.from);
      } else {
        const end = clamp(to, cut.from + least, L);
        cut.dur = Math.min(most, end - cut.from);
        cut.from = end - cut.dur; // kéo lố mức tối đa thì đầu kia tự lết theo
        seek(Math.max(cut.from, end - 0.05));
      }
      show();
    };

    let drag = null;
    bar.onpointerdown = e => {
      const which = e.target.id === 'trim-from' ? 'from' : e.target.id === 'trim-to' ? 'to' : win.contains(e.target) ? 'all' : null;
      if (!which) return;
      drag = { which, x: e.clientX, from: cut.from, to: cut.from + cut.dur, id: e.pointerId };
      bar.setPointerCapture(e.pointerId);
    };
    bar.onpointermove = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const by = (e.clientX - drag.x) / bar.clientWidth * L;
      move(drag.which, drag.from + by, drag.to + by);
    };
    bar.onpointerup = bar.onpointercancel = () => { drag = null; };
    [['trim-from', 'from'], ['trim-to', 'to']].forEach(([id, which]) => {
      $(id).onkeydown = e => {
        const by = { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key];
        if (!by) return;
        e.preventDefault();
        move(which, cut.from + by, cut.from + cut.dur + by);
      };
    });

    // Dải hình bên dưới: thuê riêng một diễn viên đóng thế đi tua, để video chính rảnh mà phát
    const strip = async () => {
      const c = $('trim-strip'), g = c.getContext('2d'), n = 8, w = c.width / n;
      g.clearRect(0, 0, c.width, c.height);
      const twin = document.createElement('video');
      twin.muted = twin.playsInline = true;
      twin.preload = 'auto';
      const ready = once(twin, 'loadeddata', 10000);
      twin.src = v.src;
      twin.load();
      twin.play().then(() => twin.pause()).catch(() => {});
      await ready;
      for (let i = 0; i < n && !dead; i++) {
        const seen = once(twin, 'seeked', 3000);
        twin.currentTime = L * (i + 0.5) / n;
        await seen;
        if (dead) break;
        const s = Math.max(w / m.w, c.height / m.h);
        g.save();
        g.beginPath(); g.rect(i * w, 0, w, c.height); g.clip();
        g.drawImage(twin, i * w + (w - m.w * s) / 2, (c.height - m.h * s) / 2, m.w * s, m.h * s);
        g.restore();
      }
      twin.removeAttribute('src');
      twin.load();
    };
    strip().catch(e => console.warn('Không vẽ được dải hình, cắt mò vậy', e));

    show();
    seek(cut.from);
    return () => { dead = true; playing = false; v.pause(); v.removeEventListener('seeked', seeked); };
  }

  /* ========== Hộp chỉnh ========== */

  // item = { media, crop, from, dur }. Trả về { crop, from, dur } mới, hoặc null nếu bấm Hủy
  function edit(item) {
    const m = item.media, cut = { from: item.from, dur: item.dur };
    const box = $('crop-dialog'), canvas = $('crop-canvas'), slider = $('crop-zoom'), ctx = canvas.getContext('2d');
    let crop = { ...item.crop };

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

    // Ảnh thì chỉnh số giây, video thì cắt
    const time = $('photo-sec');
    const showTime = () => { $('photo-sec-text').textContent = window.t('sec_short', { s: cut.dur.toLocaleString(window.currentLang) }); };
    $('photo-time').hidden = m.video;
    $('trim').hidden = !m.video;
    time.value = cut.dur;
    time.oninput = () => { cut.dur = Number(time.value); showTime(); };
    showTime();

    box.showModal();
    paint();
    const letGo = m.video ? trimmer(m, cut, paint) : () => {};
    return new Promise(ok => {
      let answer = null;
      $('crop-ok').onclick = () => { answer = { crop, ...cut }; box.close(); };
      $('crop-cancel').onclick = () => box.close();
      box.addEventListener('close', () => { letGo(); ok(answer); }, { once: true });
    });
  }
  // Chỉnh ba tiếng cho đúng góc nghiêng thần thánh, lên hình được một giây sáu.

  window.Crop = { load, draw, edit, fresh, span };
})();
