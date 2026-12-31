// nammoadidaphat dung bug nua
/**
 * Ending, cái kết. Phim dở mà kết hay thì người ta vẫn thả tim.
 * "Đi xa": các đường bay tụ thành quả cầu ánh sáng, máy bay kéo dải cực quang quấn quanh Trái Đất,
 *          đếm số vòng, đàn máy bay giấy bung ra rồi đóng con dấu hộ chiếu.
 * "Nội thành": lùi ra thấy mọi nơi đã đi, đếm km và số chuyến.
 * Hàm nào cũng chỉ nghe lời t (giây, tính từ đầu cái kết). Cấm cãi, cấm tự ý random.
 */
;(function () {
  'use strict';

  var G = window.Globe, W = G.W, H = G.H, TAU = Math.PI * 2, DEG = Math.PI / 180;
  var FONT = '"Be Vietnam Pro", system-ui, sans-serif';
  var GOLD = '#fcc733';
  var AURORA = ['#7c5cff', '#22e0c8', '#ffd45c'];   // cực quang tím, ngọc, vàng. Khỏi bay Iceland, đỡ được mấy chục triệu
  var STAMP_AT = 0.55;                               // quấn xong nhiêu đây giây thì cộp
  var CX = W / 2, CY = H * 0.45, R_PX = W * 0.375;   // vị trí & bán kính địa cầu trên khung
  var FAR = G.FOCAL / R_PX * Math.sqrt(1 + Math.pow(R_PX / G.FOCAL, 2)) - 1; // lùi camera tới khi Trái Đất vừa khung, mập quá cũng phải ráng
  var RING = 1.13;                                   // bán kính vòng quấn
  var WRAP = 1.9;                                    // lúc bắt đầu quấn

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function ramp(t, a, b) { return clamp((t - a) / (b - a), 0, 1); }
  function ease(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
  function easeOut(x) { return 1 - Math.pow(1 - clamp(x, 0, 1), 3); }
  function pop(t) { return t < 0 ? 0 : 1 + 0.2 * Math.exp(-t * 11) * Math.cos(t * 16); } // ra mắt phải nảy một cái cho có thần thái
  function seeded(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
  function num(n, digits) {
    return n.toLocaleString(window.currentLang === 'en' ? 'en-US' : 'vi-VN', { minimumFractionDigits: digits || 0, maximumFractionDigits: digits || 0 });
  }

  /* ========== Kịch bản: mấy giây khóc, mấy giây cười ========== */

  // info: { local, km, laps, trips, codes, flags, badge, closing, home, legs, places, fit }
  function plan(info) {
    if (info.local) return { burst: 2.0, end: 5.2 };
    var turns = clamp(Math.ceil(info.laps - 0.03), 1, 8);
    var burst = WRAP + 2.25 + 0.35 * (turns - 1);
    return { turns: turns, burst: burst, end: burst + 3.2 };
  }

  function camera(t, info, from) {
    if (info.local) {
      var e = ease(t / 1.1), f = info.fit;
      return { focus: G.slerp(from.focus, f.focus, e), d: Math.exp(Math.log(from.d) * (1 - e) + Math.log(f.d) * e), pitch: from.pitch * (1 - e * 0.5), bearing: from.bearing * (1 - e) };
    }
    var p = plan(info), z = ease(t / 0.7);
    var lng = info.home.lng - 28 - 360 * Math.min(p.turns, 3) * ease(ramp(t, WRAP, p.burst + 0.1));
    var far = G.vec(lng, clamp(info.home.lat * 0.6 + 8, -30, 45));
    var d = Math.exp(Math.log(from.d) * (1 - z) + Math.log(FAR) * z);
    return {
      // Lên cao rồi mới lia sang ngang, không thì camera bay là là mặt biển như đi tìm dép
      focus: z < 1 ? G.slerp(from.focus, far, (d - from.d) / (FAR - from.d)) : far,
      d: d,
      pitch: from.pitch * (1 - z), bearing: from.bearing * (1 - z), fy: 0.43 + 0.02 * z
    };
  }

  /* ========== Vòng quấn quanh địa cầu (hệ tọa độ gắn với camera) ========== */

  // a: góc quanh vòng, 0 = chính giữa phía trước, tăng dần sang phải rồi ra sau
  function ringPoint(a, total) {
    var cam = G.camera(), m = cam.matrixWorld.elements;
    var tilt = 24 * DEG, x = Math.sin(a), z = Math.cos(a);
    // Quấn nhiều vòng thì mỗi vòng nhích qua chút, không là chồng cục như dây tai nghe
    var lift = -0.07 + 0.09 * x + (total > TAU * 1.05 ? (a / TAU - total / TAU / 2) * 0.05 : 0);
    var y = -Math.sin(tilt) * z + lift, depth = Math.cos(tilt) * z;
    return new THREE.Vector3(
      m[0] * x + m[4] * y + m[8] * depth, m[1] * x + m[5] * y + m[9] * depth, m[2] * x + m[6] * y + m[10] * depth
    ).multiplyScalar(RING);
  }
  // Vòng dây này gắn vào camera chứ không gắn vào Trái Đất. Trái Đất quay kệ nó, dây vẫn nằm đẹp trong khung.
  // Gian lận? Điện ảnh gọi là "nghệ thuật sắp đặt".

  function wrapState(t, info) {
    var p = plan(info), e = ease(ramp(t, WRAP, p.burst));
    var total = TAU * p.turns + 53 * DEG, ball = -25 * DEG + total * e;
    return { e: e, ball: ball, lead: (28 - 12 * e) * DEG, length: TAU * Math.min(info.laps, p.turns) * e, total: total };
  }

  var trail = [];
  // Dải cực quang kéo theo đuôi, thả vô cảnh 3D cho nó tự núp sau Trái Đất
  function updateTrail(t, info) {
    trail.forEach(G.removeLine); trail = [];
    if (t < WRAP || info.local) return;
    var s = wrapState(t, info);
    if (s.length < 0.01) return;
    var n = Math.max(8, Math.round(s.length / TAU * 110)), pts = [];
    for (var i = 0; i <= n; i++) pts.push(ringPoint(s.ball - s.length * (1 - i / n), s.total));
    // Ba lớp như bánh da lợn: quầng rộng, quầng hẹp, lõi sáng
    [[60, 0.5, AURORA], [28, 0.7, AURORA], [9, 1, AURORA], [3, 0.95, '#ffffff']].forEach(function (w) {
      var l = G.makeLine(pts, w[2], w[0]);
      l.material.uniforms.opacity.value = w[1];
      l.material.uniforms.soft.value = w[0] > 20 ? 1 : 0;
      trail.push(G.addLine(l));
    });
  }

  /* ========== Quả cầu ánh sáng (không phải Kamehameha) ========== */

  function drawBall(ctx, x, y, r, spin) {
    if (r < 1) return;
    ctx.save(); ctx.translate(x, y);
    var halo = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, r * 2.6);
    halo.addColorStop(0, 'rgba(120,255,235,.75)'); halo.addColorStop(0.35, 'rgba(90,160,255,.32)'); halo.addColorStop(1, 'rgba(124,92,255,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(0, 0, r * 2.6, 0, TAU); ctx.fill();
    var core = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
    core.addColorStop(0, '#ffffff'); core.addColorStop(0.45, '#c9fff4'); core.addColorStop(1, '#5a7dff');
    ctx.fillStyle = core; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    // Mấy sợi sáng chạy vòng vòng quanh lõi, bận rộn mà không rõ bận gì
    for (var i = 0; i < 6; i++) {
      ctx.save(); ctx.rotate(spin * (i % 2 ? 0.7 : -0.5) + i * 1.05); ctx.scale(1, 0.22 + 0.12 * i);
      ctx.beginPath(); ctx.arc(0, 0, r * (1.02 + 0.05 * i), 0, TAU);
      ctx.strokeStyle = [AURORA[0], '#ffffff', AURORA[1], '#ffffff', AURORA[2], '#ff8ad8'][i]; ctx.globalAlpha = 0.85; ctx.lineWidth = 2.2; ctx.stroke(); ctx.restore();
    }
    ctx.restore();
  }

  // Mấy đường đã đi bung lên, lượn một vòng làm dáng rồi chui tọt vô quả cầu
  function drawStrands(ctx, t, info, ball) {
    var n = clamp(info.legs.length * 2, 8, 16);
    ctx.save(); ctx.lineCap = 'round'; ctx.shadowBlur = 12;
    for (var i = 0; i < n; i++) {
      var leg = info.legs[i % info.legs.length], end = (i / info.legs.length | 0) % 2 ? leg.b : leg.a;
      var start = 0.7 + 0.55 * i / n, u1 = easeOut(ramp(t, start, start + 0.32)), u0 = ease(ramp(t, start + 0.22, start + 0.52));
      if (u1 <= 0 || u0 >= 1) continue;
      var p = G.project(end.v), a = p.hidden ? { x: CX + R_PX * 0.6, y: CY } : p;
      var up = R_PX * (0.62 + 0.25 * ((i * 7) % n) / n);
      var c1 = { x: a.x - R_PX * 0.35, y: a.y - up }, c2 = { x: ball.x + R_PX * (0.05 + 0.3 * ((i * 5) % n) / n), y: ball.y - R_PX * 1.15 };
      ctx.strokeStyle = ['#ffffff', AURORA[1], '#ffffff', AURORA[2], '#b9a8ff'][i % 5]; ctx.shadowColor = AURORA[i % 3];
      ctx.lineWidth = 3 + (i % 3); ctx.beginPath();
      for (var k = 0; k <= 26; k++) {
        var u = u0 + (u1 - u0) * k / 26, v = 1 - u;
        var x = v * v * v * a.x + 3 * v * v * u * c1.x + 3 * v * u * u * c2.x + u * u * u * ball.x;
        var y = v * v * v * a.y + 3 * v * v * u * c1.y + 3 * v * u * u * c2.y + u * u * u * ball.y;
        ctx[k ? 'lineTo' : 'moveTo'](x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ========== Pháo hoa (loại này công an không bắt) ========== */

  function ringStroke(ctx, x, y, r, color, alpha, width) {
    if (alpha <= 0 || r <= 0) return;
    ctx.save(); ctx.globalAlpha = alpha; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.strokeStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 18; ctx.lineWidth = width; ctx.stroke(); ctx.restore();
  }

  function drawBurst(ctx, t, x, y, r) {
    if (t < 0 || t > 0.9) return;
    var k = easeOut(t / 0.75);
    ringStroke(ctx, x, y, r * (1.05 + 1.05 * k), AURORA[1], 1 - ramp(t, 0.1, 0.6), 4);
    ringStroke(ctx, x, y, r * (0.95 + 0.95 * easeOut((t - 0.06) / 0.75)), AURORA[0], t > 0.06 ? 1 - ramp(t, 0.2, 0.8) : 0, 4);
  }

  // Đàn máy bay giấy bung ra rồi lượn xuống, công sức gấp cả tuổi thơ
  function drawPaperPlanes(ctx, t, x, y, r) {
    if (t < 0 || t > 2.4) return;
    var rnd = seeded(42), colors = ['#ffffff', '#ffe9a8', '#a9f5ea', '#cbbdff', '#ffc4e6'];
    for (var i = 0; i < 34; i++) {
      var a0 = i / 34 * TAU + rnd() * 0.3, v = 0.5 + rnd() * 0.9, curl = (rnd() - 0.5) * 1.6, size = 9 + rnd() * 12;
      var at = function (q) {
        var k = easeOut(q / 1.5), a = a0 + curl * k, d = r * (0.98 + v * k);
        return { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d + 90 * q * q * 0.35 };
      };
      var p = at(t), n = at(t + 0.03), al = ramp(t, 0, 0.08) * (1 - ramp(t, 1.2 + v * 0.5, 1.6 + v * 0.5));
      if (al <= 0) continue;
      ctx.save(); ctx.globalAlpha = al; ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(n.y - p.y, n.x - p.x));
      ctx.scale(size / 10, size / 10 * (0.75 + 0.25 * Math.sin(t * 9 + i)));
      ctx.fillStyle = colors[i % 5]; ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-9, -9); ctx.lineTo(-4, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(20,30,60,.35)'; ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-4, 0); ctx.lineTo(-6, 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = colors[i % 5]; ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-6, 4); ctx.lineTo(-9, 9); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  /* ========== Chữ ========== */

  function text(ctx, str, y, size, color, alpha, scale, weight) {
    if (alpha <= 0 || !str) return;
    ctx.save(); ctx.translate(CX, y); ctx.scale(scale || 1, scale || 1);
    ctx.globalAlpha = alpha; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.font = (weight || 800) + ' ' + size + 'px ' + FONT;
    ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineWidth = size * 0.1; ctx.strokeText(str, 0, 0, W - 40);
    ctx.fillStyle = color; ctx.fillText(str, 0, 0, W - 40);
    ctx.restore();
  }

  function flagRow(ctx, info, y, alpha) {
    var codes = info.codes.filter(function (c) { return info.flags[c]; }).slice(0, 12), w = codes.length > 8 ? 30 : 38, gap = 9;
    ctx.save(); ctx.globalAlpha = alpha;
    codes.forEach(function (c, i) {
      ctx.drawImage(info.flags[c], CX - (codes.length * (w + gap) - gap) / 2 + i * (w + gap), y - w * 0.375, w, w * 0.75);
    });
    ctx.restore();
  }

  // Con dấu rớt từ trên trời xuống, chạm giấy còn nảy. Vẽ ra canvas riêng để tha hồ đục lỗ
  var stampCache = { key: '', img: null };
  function stampImage(main, sub) {
    var key = main + '|' + sub;
    if (stampCache.key === key) return stampCache.img;
    var img = document.createElement('canvas'), c = img.getContext('2d'), ink = '#ff6a5c';
    c.font = '800 40px ' + FONT;
    var w = Math.min(600, Math.max(300, c.measureText(main).width + 92)), h = 128;
    img.width = w + 20; img.height = h + 20;
    c.translate(img.width / 2, img.height / 2);
    c.fillStyle = 'rgba(12,10,18,.72)'; c.fillRect(-w / 2, -h / 2, w, h);
    c.strokeStyle = c.fillStyle = ink; c.lineJoin = 'round';
    c.lineWidth = 6; c.strokeRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8);
    c.lineWidth = 2; c.strokeRect(-w / 2 + 14, -h / 2 + 14, w - 28, h - 28);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '800 40px ' + FONT; c.fillText(main, 0, -12, w - 56);
    c.font = '700 19px ' + FONT; c.fillText(sub, 0, 28, w - 56);
    var rnd = seeded(77); // mực lem lem, dấu thiệt nó vậy
    c.globalCompositeOperation = 'destination-out';
    for (var i = 0; i < 230; i++) {
      c.globalAlpha = 0.25 + rnd() * 0.5; c.beginPath();
      c.arc((rnd() - 0.5) * w, (rnd() - 0.5) * h, 0.6 + rnd() * 1.9, 0, TAU); c.fill();
    }
    stampCache = { key: key, img: img };
    return img;
  }
  // Đục 230 lỗ li ti cho giống dấu mộc phường: mực thì ít, công dân thì đông.

  function drawStamp(ctx, main, sub, y, t) {
    if (t <= -0.16 || !main) return;
    var fall = ramp(t, -0.16, 0), scale = t < 0 ? 2.6 - 1.6 * fall * fall : 1 - 0.05 * Math.exp(-t * 14) * Math.cos(t * 30);
    var img = stampImage(main.toLocaleUpperCase(), sub);
    ctx.save(); ctx.translate(CX, y); ctx.rotate(-5 * DEG); ctx.scale(scale, scale); ctx.globalAlpha = t < 0 ? fall : 1;
    ctx.drawImage(img, -img.width / 2, -img.height / 2); ctx.restore();
  }

  // Cộp xong màn hình rung nhiêu đây pixel, tay cán bộ hơi nặng
  function shake(t, info) {
    var q = t - plan(info).burst - STAMP_AT;
    return q < 0 || q > 0.3 || !info.badge ? 0 : 9 * Math.exp(-q * 13) * Math.cos(q * 70);
  }

  function summary(ctx, t, info, burst) { // phần chữ chung sau khi quấn xong
    drawStamp(ctx, info.badge, info.stampSub, H * 0.855, t - burst - STAMP_AT);
    text(ctx, info.closing, H * 0.942, 26, '#ffffff', ramp(t, burst + 0.85, burst + 1.1), 1, 600);
  }

  /* ========== Vẽ cái kết ========== */

  function outsideGlobe(ctx) { // chỉ vẽ phần nằm ngoài đĩa địa cầu (vật đang ở phía sau)
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(CX, CY, R_PX, 0, TAU, true); ctx.clip('evenodd');
  }

  function drawGlobe(ctx, t, info) {
    var T = window.t, p = plan(info), s = wrapState(t, info), after = t - p.burst;
    var full = 0.075 * W * clamp(0.75 + info.laps * 0.2, 0.8, 1.15); // đi càng nhiều cầu càng bự, ở nhà thì được viên bi
    var grow = easeOut(ramp(t, 0.92, 1.65));
    if (t > 0.65 && t < p.burst) {
      var q = G.project(ringPoint(s.ball, s.total)), behind = Math.cos(s.ball) < 0;
      if (t < 1.85) drawStrands(ctx, t, info, q);
      ctx.save(); if (behind) outsideGlobe(ctx);
      drawBall(ctx, q.x, q.y, full * grow * Math.sqrt(Math.max(0, 1 - s.e)) * (behind ? 0.85 : 1), s.ball * 2 + t);
      ctx.restore();
    }
    if (t > 1.55) {
      var a = s.ball + s.lead, pos = ringPoint(a, s.total), fwd = ringPoint(a + 0.03, s.total).sub(pos).normalize(), back = Math.cos(a) < 0;
      var img = G.drawVehicle({ type: 'plane', pos: pos, fwd: fwd, up: pos.clone().normalize().addScaledVector(G.camera().position.clone().normalize(), back ? 0 : 1.6), size: 112 * ease(ramp(t, 1.55, 1.75)) + 0.01 });
      ctx.save(); if (back) outsideGlobe(ctx); ctx.drawImage(img, 0, 0); ctx.restore();
    }
    drawBurst(ctx, after, CX, CY, R_PX);
    drawPaperPlanes(ctx, after, CX, CY, R_PX);

    text(ctx, num(Math.round(info.km * ease(ramp(t, 0.9, 1.7)))) + ' km', H * 0.125, 78, '#e6e6e6', ramp(t, 0.6, 0.82), t > 1.7 ? pop(t - 1.7) : 1);
    var laps = info.laps * s.e;
    text(ctx, num(laps, 2), H * 0.715, 138, after >= 0 ? GOLD : '#fff', ramp(t, 1.7, 1.95), after >= 0 ? pop(after) : 1);
    text(ctx, T('stat_laps'), H * 0.782, 40, '#fff', ramp(t, 1.7, 1.95), 1, 700);
    var d = ramp(after, 0.2, 0.42);
    text(ctx, info.detail, H * 0.173, 29, '#ececec', d, 1, 700);
    flagRow(ctx, info, H * 0.209, d);
    summary(ctx, t, info, p.burst);
  }

  function drawLocal(ctx, t, info) {
    var T = window.t, p = plan(info), after = t - p.burst, a = ramp(t, 0.5, 1), k = ease(ramp(t, 0.6, p.burst - 0.05));
    [0, 1].forEach(function (i) { // tối dần trên dưới cho dễ đọc chữ, chứ không phải cúp điện
      var grad = ctx.createLinearGradient(0, i ? H : 0, 0, i ? H * 0.52 : H * 0.34);
      grad.addColorStop(0, 'rgba(6,14,30,' + 0.94 * a + ')'); grad.addColorStop(0.5, 'rgba(6,14,30,' + 0.7 * a + ')'); grad.addColorStop(1, 'rgba(6,14,30,0)');
      ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    });
    if (after > 0) info.places.forEach(function (pl, i) {
      var q = G.project(pl.v), age = after - 0.05 * (i % 6), r = 30 + 200 * easeOut(age / 0.8);
      if (age > 0 && !q.hidden) ringStroke(ctx, q.x, q.y, r, i % 2 ? '#ffe04a' : '#ffc1ea', 1 - ramp(age, 0.15, 0.8), 3.5);
    });
    drawPaperPlanes(ctx, after, CX, CY, R_PX * 0.5);
    text(ctx, num(Math.round(info.km * k)) + ' km', H * 0.113, 78, '#fff', a, after >= 0 ? pop(after) : 1);
    var vn = info.km / 1700; // chiều dài Việt Nam tính theo đường chim bay, khoảng 1.700 km
    if (vn >= 0.1) text(ctx, T('km_comparison', { n: num(vn, 1) }), H * 0.168, 29, '#fff', ramp(after, 0.2, 0.42), 1, 700);
    text(ctx, num(Math.round(info.trips * k)), H * 0.712, 138, after >= 0 ? GOLD : '#fff', a, after >= 0 ? pop(after) : 1);
    text(ctx, T('stat_local_trips'), H * 0.782, 40, '#fff', a, 1, 700);
    summary(ctx, t, info, p.burst);
  }

  window.Ending = {
    plan: plan, camera: camera, updateTrail: updateTrail, shake: shake, FAR: FAR,
    draw: function (ctx, t, info) { (info.local ? drawLocal : drawGlobe)(ctx, t, info); },
    text: text, pop: pop
  };
})();
