/**
 * AnimationEngine — kịch bản video: tiêu đề → từng chặng đi → quả địa cầu kèm thống kê.
 * drawFrame(t) vẽ trọn khung hình tại giây t lên canvas 720×1280.
 */
;(function () {
  'use strict';

  var G = window.Globe, W = G.W, H = G.H, K = W / 576; // K: tỉ lệ so với video mẫu rộng 576px
  var STEP = 1 / 60;
  var FONT = 'Inter, system-ui, sans-serif';

  var cfg, stops, legs, media, track, total, tStart, tEnd, speed = 1, flags = {}, ctx;

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function ease(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
  function easeOut(x) { return 1 - Math.pow(1 - clamp(x, 0, 1), 3); }
  function ramp(t, a, b) { return clamp((t - a) / (b - a), 0, 1); }

  /* ========== Quần đảo Hoàng Sa, Trường Sa ========== */

  var ISLANDS = [
    { full: 'Quần đảo Hoàng Sa', short: 'Hoàng Sa', at: [111.9, 17.35], dots: [[112.33, 16.83], [112.27, 16.97], [112.34, 16.96], [111.61, 16.53], [111.6, 16.45], [111.71, 16.45], [111.2, 15.78], [112.73, 16.67], [111.76, 17.1], [112.54, 16.33]] },
    { full: 'Quần đảo Trường Sa', short: 'Trường Sa', at: [112.9, 11.75], dots: [[111.92, 8.64], [114.33, 11.43], [114.28, 11.05], [114.36, 10.38], [114.48, 10.37], [115.8, 10.73], [115.03, 11.08], [112.92, 8.86], [113.84, 7.37], [114.25, 9.88], [112.85, 9.55], [113.3, 8.87], [114.1, 10.9], [111.66, 8.12], [114.7, 9.72]] }
  ];

  /* ========== Quốc gia: tra mã theo tọa độ, tên, cờ, biên giới ========== */

  var geoIndex = null;

  async function getJson(url) {
    var r = await fetch(url);
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return r.json();
  }

  function countryAt(lng, lat) {
    var best = null, bestD = Infinity;
    for (var code in geoIndex) {
      var inside = false;
      geoIndex[code].forEach(function (r) {
        for (var i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          var dx = r[i] - lng, dy = r[i + 1] - lat, d = dx * dx + dy * dy;
          if (d < bestD) { bestD = d; best = code; } // sát biển có thể rơi ra ngoài: lấy nước gần nhất
          if ((r[i + 1] > lat) !== (r[j + 1] > lat) &&
              lng < (r[j] - r[i]) * (lat - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
        }
      });
      if (inside) return code;
    }
    return bestD < 4 ? best : null;
  }

  function countryName(code) {
    var lang = window.currentLang || 'vi';
    var fix = { vi: { US: 'Hoa Kỳ', AU: 'Úc', HK: 'Hồng Kông', MO: 'Ma Cao' } }[lang] || {};
    if (fix[code]) return fix[code];
    try { return new Intl.DisplayNames([lang], { type: 'region', style: 'short' }).of(code); } catch (e) { return code; }
  }

  async function loadFlag(code) {
    if (flags[code]) return;
    try {
      var r = await fetch('https://cdn.jsdelivr.net/npm/flag-icons@7.2.3/flags/4x3/' + code.toLowerCase() + '.svg');
      if (!r.ok) return;
      // Safari/Firefox cần SVG có kích thước cụ thể mới vẽ được lên canvas
      var svg = (await r.text()).replace('<svg ', '<svg width="160" height="120" ');
      var img = new Image();
      img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      await img.decode();
      flags[code] = img;
    } catch (e) { console.warn('Không tải được cờ', code, e); }
  }

  /* ========== Hình học từng chặng ========== */

  function buildLeg(a, b, i, lane) {
    var theta = a.v.angleTo(b.v), fly = a.vehicle === 'plane';
    var pts = [], ground = [], n;
    if (a.road && a.road.length > 1) {
      ground = a.road.map(function (p) { return G.vec(p[0], p[1]); });
      pts = ground;
    } else {
      n = clamp(Math.round(theta * 90), 40, 160);
      var side = a.v.clone().cross(b.v).normalize();
      // Chặng lặp lại được dạt sang hai bên để không chồng lên nhau
      var shift = (lane % 2 ? 1 : -1) * Math.ceil(lane / 2) * 0.011 * theta;
      var height = fly ? 0.075 * theta * theta + 0.02 * theta : 0;
      for (var k = 0; k <= n; k++) {
        var t = k / n, p = G.slerp(a.v, b.v, t).addScaledVector(side, shift * Math.sin(Math.PI * t)).normalize();
        ground.push(p);
        pts.push(p.clone().multiplyScalar(1 + height * 4 * t * (1 - t)));
      }
    }
    var len = [0];
    for (n = 1; n < pts.length; n++) len.push(len[n - 1] + pts[n].distanceTo(pts[n - 1]));
    var sameCountry = a.code && a.code === b.code;
    return {
      a: a, b: b, theta: theta, pts: pts, len: len, vehicle: a.vehicle,
      // Chặng ngắn: giữ cả hai đầu trong khung; chặng dài: camera bay theo xe
      framed: theta < (sameCountry ? 0.24 : 0.075) || !!a.road,
      line: G.addLine(G.makeLine(pts, cfg.routeColor, 5)),
      shadow: fly ? G.addLine(G.makeLine(ground, '#000000', 3)) : null
    };
  }

  function along(leg, s) {
    var target = clamp(s, 0, 1) * leg.len[leg.len.length - 1], lo = 1, hi = leg.len.length - 1;
    while (lo < hi) { var m = (lo + hi) >> 1; if (leg.len[m] < target) lo = m + 1; else hi = m; }
    var seg = leg.len[lo] - leg.len[lo - 1], f = seg ? (target - leg.len[lo - 1]) / seg : 0;
    // Hướng lấy trung bình quanh điểm hiện tại để xe quay mượt ở khúc cua
    var w = Math.max(1, Math.round(leg.pts.length / 60)), i0 = Math.max(0, lo - w), i1 = Math.min(leg.pts.length - 1, lo + w - 1);
    if (i1 <= i0) { i0 = lo - 1; i1 = lo; }
    return { pos: leg.pts[lo - 1].clone().lerp(leg.pts[lo], f), fwd: leg.pts[i1].clone().sub(leg.pts[i0]).normalize() };
  }

  /* ========== Lịch thời gian ========== */

  function fitDist(theta) { return clamp(theta * 3.9, cfg.minDist, 0.95); }

  function schedule() {
    var nominal = 0;
    legs.forEach(function (l, i) {
      var firstAbroad = l.b.code !== l.a.code && l.b.code !== stops[0].code;
      l.fly = l.framed ? 0.5 : 0.62 + 0.22 * l.theta;
      l.dwell = i === legs.length - 1 ? 0.45 : firstAbroad ? 0.5 : 0.14;
      // Tên nước hiện khi sang nước khác, và lần đầu đi trong nước
      l.title = cfg.mode !== 'noithanh' && (firstAbroad || (l.a.code === l.b.code && !legs.slice(0, i).some(function (q) { return q.a.code === q.b.code; })));
      if (l.title && l.framed) l.dwell = 0.35;
      nominal += l.fly + l.dwell;
    });
    // Ít chặng thì đi chậm lại cho dễ xem, nhiều chặng thì giữ nhịp nhanh như video mẫu
    var k = clamp(45 / nominal, 1, 2.3), t = tStart;
    legs.forEach(function (l) {
      l.t0 = t; l.t1 = t += l.fly * k; l.t2 = t += l.dwell * k;
    });
    tEnd = t;
    total = tEnd + 3.8;
  }

  /* ========== Camera ========== */

  function bearingOf(leg) { // camera nghiêng nhẹ theo hướng đi
    var f = G.frameAt(leg.a.v), d = leg.b.v.clone().sub(leg.a.v);
    var heading = Math.atan2(d.dot(f.east), d.dot(f.north));
    return Math.sin(heading) * 0.3;
  }

  function stopDist(i) { // độ cao khi dừng tại điểm i
    var prev = legs[i - 1], next = legs[i], d = cfg.stopDist;
    if (next && next.framed) d = fitDist(next.theta);
    else if (prev && prev.framed) d = fitDist(prev.theta);
    return d;
  }

  function framedFocus(l, s) {
    return l.a.v.clone().add(l.b.v).normalize().lerp(along(l, s).pos.normalize(), 0.3).normalize();
  }

  function desired(t) {
    var i = 0;
    while (i < legs.length - 1 && t >= legs[i].t2) i++;
    var l = legs[i], s = ease(ramp(t, l.t0, l.t1)), focus, d;
    // Xoay dần trong suốt chặng bay, không giật lúc chuyển chặng
    var from = bearingOf(legs[Math.max(0, i - 1)]), turn = from + (bearingOf(l) - from) * s;
    if (l.framed) {
      focus = framedFocus(l, s);
      d = fitDist(l.theta);
      var prev = legs[i - 1], next = legs[i + 1];
      if (prev && prev.framed) { // trượt dần từ khung của chặng trước
        var e = ease(s / 0.7);
        focus = G.slerp(framedFocus(prev, 1), focus, e);
        d = fitDist(prev.theta) * (1 - e) + d * e;
      }
      if (t > l.t1 && next && !next.framed) { // sắp bay xa: dời về nơi khởi hành
        focus = G.slerp(focus, l.b.v, ease(ramp(t, l.t1, l.t2)));
      }
    } else {
      focus = along(l, s).pos.normalize();
      d = Math.exp(Math.log(stopDist(i)) * (1 - s) + Math.log(stopDist(i + 1)) * s)
        + (0.66 * l.theta * l.theta + 0.15 * l.theta) * Math.pow(Math.sin(Math.PI * s), 1.3);
    }
    return { focus: focus, ld: Math.log(d), bearing: turn + 0.1 * Math.sin(t * 0.55), pitch: 0.56 };
  }

  // Mô phỏng camera theo bước cố định (lọc trễ 2 tầng) → mượt và luôn cho cùng kết quả
  function buildTrack() {
    var tau = 0.075, a = 1 - Math.exp(-STEP / tau), s1, s2;
    var mix = function (x, y) {
      x.focus.lerp(y.focus, a).normalize(); x.ld += (y.ld - x.ld) * a;
      x.bearing += (y.bearing - x.bearing) * a; x.pitch += (y.pitch - x.pitch) * a;
    };
    var copy = function (x) { return { focus: x.focus.clone(), ld: x.ld, bearing: x.bearing, pitch: x.pitch }; };
    track = [];
    s1 = desired(tStart); s2 = copy(s1);
    for (var t = tStart; t <= tEnd + STEP; t += STEP) {
      mix(s1, desired(t + 2 * tau)); mix(s2, s1); // nhìn trước 2τ để bù độ trễ
      track.push(copy(s2));
    }
  }

  function cameraAt(t) {
    var c = track[clamp(Math.round((t - tStart) / STEP), 0, track.length - 1)], home = stops[0];
    var out = { focus: c.focus, d: Math.exp(c.ld), pitch: c.pitch, bearing: c.bearing };
    if (t > tEnd) { // cái kết: lùi ra tới khi thấy trọn quả địa cầu
      var e = ease((t - tEnd) / 1.25), far = G.vec(home.lng + 13 - (t - tEnd) * 1.5, clamp(home.lat + 6, -40, 45));
      out.focus = G.slerp(c.focus, far, e);
      out.d = Math.exp(c.ld * (1 - e) + Math.log(5.6) * e);
      out.pitch = c.pitch * (1 - e); out.bearing = c.bearing * (1 - e);
    } else if (t < tStart && !media.length) { // không có ảnh mở đầu: tiêu đề nằm trên quả địa cầu
      var q = 1 - ease(ramp(t, tStart * 0.35, tStart));
      out.d = Math.exp(c.ld * (1 - q) + Math.log(5.6) * q);
      out.pitch = c.pitch * (1 - q);
    }
    return out;
  }

  /* ========== Chuẩn bị ========== */

  async function openMedia(files) {
    var out = [];
    for (var f of files || []) {
      var url = URL.createObjectURL(f), el;
      try {
        if (f.type.indexOf('video') === 0) {
          el = document.createElement('video');
          el.muted = true; el.playsInline = true; el.preload = 'auto'; el.src = url;
          await new Promise(function (ok, no) { el.onloadeddata = ok; el.onerror = no; el.load(); });
          out.push({ el: el, video: true, dur: Math.min(el.duration || 4, 4.9), w: el.videoWidth, h: el.videoHeight });
        } else {
          el = new Image(); el.src = url; await el.decode();
          out.push({ el: el, dur: 1.6, w: el.naturalWidth, h: el.naturalHeight });
        }
      } catch (e) { console.warn('Bỏ qua ảnh/video không đọc được:', f.name, e); }
    }
    return out;
  }

  async function prepare(config, onProgress) {
    cfg = config;
    var local = cfg.mode === 'noithanh';
    cfg.stopDist = local ? 0.004 : 0.32;
    cfg.minDist = local ? 0.0006 : 0.13;
    ctx = cfg.canvas.getContext('2d');

    geoIndex = geoIndex || await getJson('assets/geo/index.json');
    media = await openMedia(cfg.introMedia);
    var m0 = 0;
    media.forEach(function (m) { m.t0 = m0; m0 += m.dur; });
    tStart = m0 || (cfg.openingText ? 2.2 : 0.8);

    var visits = {};
    stops = cfg.stops.map(function (s, i) {
      var id = s.lat.toFixed(2) + ',' + s.lng.toFixed(2);
      if (i) visits[id] = (visits[id] || 0) + 1;
      return {
        name: s.name || '?', lat: s.lat, lng: s.lng, month: s.month, road: s.road, vehicle: s.vehicle,
        id: id, visit: visits[id] || 0, v: G.vec(s.lng, s.lat), code: countryAt(s.lng, s.lat)
      };
    });

    await G.init(local ? 'esri' : 'nasa');
    var codes = stops.map(function (s) { return s.code; }).concat('VN')
      .filter(function (c, i, a) { return c && a.indexOf(c) === i; });
    await Promise.all(codes.map(async function (c) {
      await loadFlag(c);
      if (!G.hasCountry(c) && !local) {
        try { G.addCountry(c, await getJson('assets/geo/' + c + '.json')); } catch (e) { console.warn('Thiếu biên giới', c, e); }
      }
    }));
    if (document.fonts) {
      await Promise.all(['600 24px Inter', '700 40px Inter', '700 90px "Josefin Sans"', '80px MonteCarlo'].map(function (f) {
        return document.fonts.load(f, 'ĐịađiểmRecap2026').catch(function () {});
      }));
    }

    var lanes = {};
    legs = [];
    for (var i = 0; i + 1 < stops.length; i++) {
      if (stops[i].id === stops[i + 1].id) continue;
      var pair = [stops[i].id, stops[i + 1].id].sort().join('|');
      lanes[pair] = lanes[pair] === undefined ? 0 : lanes[pair] + 1;
      legs.push(buildLeg(stops[i], stops[i + 1], i, lanes[pair]));
    }
    // Bỏ điểm trùng liên tiếp để chỉ số stops khớp với legs
    stops = legs.length ? [legs[0].a].concat(legs.map(function (l) { return l.b; })) : stops;
    if (!legs.length) throw new Error(window.t('err_no_locations'));

    schedule();
    buildTrack();
    var cams = [];
    for (var t = 0; t < total; t += 0.12) if (t >= tStart || !media.length) cams.push(cameraAt(t));
    await G.preload(cams, onProgress || function () {});
    await G.ensure(cameraAt(media.length ? tStart : 0));
  }

  /* ========== Vẽ lớp chữ, nhãn ========== */

  function rrect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function flag(code, x, y, w) { // x,y: góc trái, giữa
    var h = w * 0.75;
    if (!flags[code]) return;
    ctx.save(); rrect(x, y - h / 2, w, h, w * 0.1); ctx.clip();
    ctx.drawImage(flags[code], x, y - h / 2, w, h); ctx.restore();
  }

  // Nhãn địa điểm: nền tối bo góc + cờ + tên + ×số lần
  function pill(x, y, code, text, count, alpha, size) {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '600 ' + size + 'px ' + FONT;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    var fw = code && flags[code] ? size * 1.08 : 0, gap = fw ? size * 0.38 : 0, pad = size * 0.4;
    var tw = ctx.measureText(text).width, cs = count > 1 ? ' ×' + count : '';
    ctx.font = '600 ' + size * 0.86 + 'px ' + FONT;
    var cw = cs ? ctx.measureText(cs).width : 0;
    var w = pad * 2 + fw + gap + tw + cw, h = size * 1.68;
    x = clamp(x, w / 2 + 16, W - w / 2 - 16) - w / 2;
    ctx.fillStyle = 'rgba(32,38,44,.80)';
    rrect(x, y - h / 2, w, h, size * 0.28); ctx.fill();
    flag(code, x + pad, y, fw);
    ctx.fillStyle = '#9cc3ff'; ctx.fillText(cs, x + pad + fw + gap + tw, y + 1);
    ctx.font = '600 ' + size + 'px ' + FONT;
    ctx.fillStyle = '#fff'; ctx.fillText(text, x + pad + fw + gap, y + 1);
    ctx.restore();
  }

  function dot(v, r) {
    var p = G.project(v);
    if (p.hidden) return;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
  }

  // Vòng sóng lan trên mặt đất quanh điểm v
  function pulse(v, age) {
    if (age < 0 || age > 0.9) return;
    var f = G.frameAt(v), px = G.distanceTo(v) / G.FOCAL;
    [0, 0.14].forEach(function (delay) {
      var k = (age - delay) / 0.7;
      if (k <= 0 || k >= 1) return;
      var r = (6 + 40 * easeOut(k)) * px;
      ctx.beginPath();
      for (var i = 0; i <= 48; i++) {
        var a = i / 48 * 2 * Math.PI;
        var q = G.project(v.clone().addScaledVector(f.east, Math.cos(a) * r).addScaledVector(f.north, Math.sin(a) * r));
        ctx[i ? 'lineTo' : 'moveTo'](q.x, q.y);
      }
      ctx.strokeStyle = 'rgba(255,255,255,' + 0.8 * (1 - k) + ')';
      ctx.lineWidth = 2; ctx.stroke();
    });
  }

  function drawTitle(alpha) {
    // "2026 TRAVEL Recap": từ đầu & từ cuối chữ bay, phần giữa chữ in đậm
    var words = (cfg.openingText || '').trim().split(/\s+/);
    if (!words[0] || alpha <= 0) return;
    var top = words.length > 1 ? words[0] : '', bottom = words.length > 2 ? words[words.length - 1] : '';
    var mid = words.slice(top ? 1 : 0, bottom ? -1 : undefined).join(' ').toUpperCase();
    ctx.save();
    ctx.globalAlpha = alpha; ctx.fillStyle = '#fbe19a'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = 10;
    var size = 122;
    ctx.font = '700 ' + size + 'px "Josefin Sans", ' + FONT;
    size *= Math.min(1.25, 400 / ctx.measureText(mid).width);
    ctx.font = '700 ' + size + 'px "Josefin Sans", ' + FONT;
    ctx.fillText(mid, W / 2, 272);
    ctx.font = '104px MonteCarlo, cursive';
    ctx.strokeStyle = '#fbe19a'; ctx.lineWidth = 1.6; // nét chữ đậm hơn một chút cho dễ đọc
    ctx.fillText(top, W / 2 - 6, 272 - size * 0.76); ctx.strokeText(top, W / 2 - 6, 272 - size * 0.76);
    ctx.font = '112px MonteCarlo, cursive';
    ctx.fillText(bottom, W / 2 - 4, 272 + 52); ctx.strokeText(bottom, W / 2 - 4, 272 + 52);
    ctx.restore();
  }

  function drawMedia(t) {
    var m = media.filter(function (q) { return t < q.t0 + q.dur; })[0];
    var zoom = m.video ? 1 : 1 + 0.06 * (t - m.t0) / m.dur;
    var s = Math.max(W / m.w, H / m.h) * zoom;
    ctx.drawImage(m.el, (W - m.w * s) / 2, (H - m.h * s) / 2, m.w * s, m.h * s);
  }

  function drawStats(t) {
    var a = ramp(t, 0.85, 1.25), k = easeOut(ramp(t, 0.85, 2.2));
    if (a <= 0) return;
    var T = window.t, uniq = function (key) { return stops.map(function (s) { return s[key]; }).filter(function (c, i, l) { return c && l.indexOf(c) === i; }).length; };
    var allFly = legs.every(function (l) { return l.vehicle === 'plane'; });
    var custom = cfg.endBadge !== 'stats' ? cfg.customEndText : '';
    var closing = custom || cfg.closingText;
    ctx.save();
    ctx.globalAlpha = a; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#f4f4f2';
    if (closing) {
      ctx.font = '700 44px ' + FONT;
      ctx.fillText(closing, W / 2, 150, W - 60);
    }
    if (cfg.endBadge !== 'custom') {
      var cols = [[0.135, uniq('id'), T('stat_places')], [0.305, legs.length, T(allFly ? 'stat_flights' : 'stat_trips')],
        [0.523, uniq('code'), T('stat_countries')], [0.79, cfg.totalDistanceKm, T('stat_km')]];
      cols.forEach(function (c) {
        ctx.font = '700 50px ' + FONT;
        ctx.globalAlpha = a;
        ctx.fillText(Math.round(c[1] * k).toLocaleString(window.currentLang === 'en' ? 'en-US' : 'vi-VN'), c[0] * W, 912);
        ctx.font = '600 14px ' + FONT;
        ctx.globalAlpha = a * 0.72;
        if ('letterSpacing' in ctx) ctx.letterSpacing = '1.4px';
        c[2].split('\n').forEach(function (line, i) { ctx.fillText(line, c[0] * W, 942 + i * 19); });
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      });
    }
    if (cfg.extras) {
      ctx.globalAlpha = a; ctx.font = '600 30px ' + FONT; ctx.fillStyle = '#ffd76a';
      ctx.fillText('≈ ' + (cfg.totalDistanceKm * k / 40075).toFixed(2).replace('.', window.currentLang === 'en' ? '.' : ',') + ' ' + T('stat_laps'), W / 2, 1060);
    }
    ctx.restore();
  }

  /* ========== Vẽ một khung hình ========== */

  function drawFrame(t) {
    t = clamp(t, 0, total);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if (t < tStart && media.length) { drawMedia(t); drawTitle(ramp(tStart - t, 0, 0.12)); return; }

    var i = 0;
    while (i < legs.length - 1 && t >= legs[i].t2) i++;
    var l = legs[i], s = ease(ramp(t, l.t0, l.t1)), out = t - tEnd, cam = cameraAt(t);
    var moving = t >= l.t0 && t < l.t1;

    // Đường bay: chặng hiện tại đậm, chặng cũ mảnh và mờ đi; cái kết thì sáng lại tất cả
    legs.forEach(function (q, j) {
      var u = q.line.material.uniforms, on = j <= i && t >= tStart;
      q.line.visible = on;
      if (q.shadow) q.shadow.visible = on && j === i && out < 0;
      if (!on) return;
      var old = j < i ? ramp(t, legs[j + 1].t0, legs[j + 1].t0 + 0.35) : 0, end = ease(out / 1.2);
      u.width.value = 5 - 2.4 * old + 1.4 * old * end;
      u.opacity.value = 1 - 0.35 * old * (1 - end);
      u.progress.value = j < i ? 1 : s;
      if (q.shadow) { q.shadow.material.uniforms.opacity.value = 0.3; q.shadow.material.uniforms.progress.value = s; }
    });

    // Quốc gia được tô sáng: nơi vừa rời và nơi sắp đến
    var near = l.a.code === l.b.code, glow = {};
    var add = function (c, a) { if (c) glow[c] = Math.max(glow[c] || 0, a); };
    if (t >= tStart) {
      add(l.a.code, near ? 1 : 1 - ramp(s, 0.02, 0.22));
      add(l.b.code, near ? 1 : ramp(s, 0.72, 0.92));
    }
    if (out > 0) for (var g in glow) glow[g] *= 1 - ramp(out, 0, 0.5);
    ctx.drawImage(G.drawGround(cam, Object.keys(glow).map(function (c) { return { code: c, alpha: glow[c] }; })), 0, 0);

    // Chấm địa điểm, chấm đảo, vòng sóng
    ctx.fillStyle = '#fff';
    var showVN = cfg.mode !== 'noithanh' && cam.d > 0.3;
    if (showVN) ISLANDS.forEach(function (is) { is.dots.forEach(function (p) { dot(G.vec(p[0], p[1]), out > 0.8 ? 1.4 : 2.6); }); });
    if (t >= tStart) {
      stops.slice(0, i + 2).forEach(function (p, j, a) { if (a.findIndex(function (q) { return q.id === p.id; }) === j) dot(p.v, 4.6); });
      pulse(l.b.v, t - l.t1);
      pulse(l.a.v, t - (i ? legs[i - 1].t1 : l.t0));
    }

    // Phương tiện: phóng to lúc xuất phát, thu nhỏ lúc tới nơi
    if (moving) {
      var at = along(l, s), base = window.VehicleModels.SIZE[l.vehicle];
      var p0 = G.project(l.a.v), p1 = G.project(l.b.v);
      if (l.framed) base = Math.min(base, Math.max(46, Math.hypot(p0.x - p1.x, p0.y - p1.y) * 0.5));
      var scale = ease(ramp(s, 0, 0.1)) * ease(ramp(1 - s, 0, 0.07));
      if (scale > 0.02) ctx.drawImage(G.drawVehicle({
        type: l.vehicle, pos: at.pos, fwd: at.fwd, size: base * scale,
        roll: l.vehicle === 'plane' ? 0.22 * Math.sin(s * Math.PI * 2) : 0
      }), 0, 0);
    }

    // Nhãn đảo
    if (showVN && t >= tStart) ISLANDS.forEach(function (is) {
      var p = G.project(G.vec(is.at[0], is.at[1]));
      if (p.hidden) return;
      var a = ramp(p.x, -20, 40) * ramp(W + 60 - p.x, 0, 60) * ramp(p.y, 40, 90) * ramp(H - p.y, 40, 90);
      pill(p.x, p.y, 'VN', is.full, 0, a * ramp(1.45 - cam.d, 0, 0.35), 17 * K * 0.98);
      var small = ramp(cam.d, 2.2, 3);
      if (small && out > 0) {
        ctx.save(); ctx.globalAlpha = small; ctx.font = '600 16px ' + FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        flag('VN', p.x + 8, p.y + 14, 17); ctx.fillStyle = '#fff'; ctx.shadowColor = '#000'; ctx.shadowBlur = 5;
        ctx.fillText(is.short, p.x + 30, p.y + 15); ctx.restore();
      }
    });

    // Nhãn nơi đi / nơi đến. Đầu nằm thấp hơn trên màn hình thì đặt nhãn dưới chấm
    if (t >= tStart) {
      var A = G.project(l.a.v), B = G.project(l.b.v), size = 19.5 * K;
      var tilt = clamp((A.y - B.y) / 90, -1, 1);                 // >0: nơi đi nằm dưới
      var k = moving ? ramp(s, 0, 0.12) * ramp(1 - s, 0, 0.12) : 0;
      if (l.framed && near) k = 1;
      var off = 29 * K;
      var shift = function (v) { return -off + 2 * off * ease(v * k); };
      var seen = function (p) { return p.hidden ? 0 : ramp(p.x, -30, 30) * ramp(W + 30 - p.x, 0, 60) * ramp(p.y, 10, 60) * ramp(H + 10 - p.y, 0, 60); };
      var keepA = l.framed ? 1 - (near ? 0 : ramp(s, 0.75, 0.95)) : 1 - ramp(s, 0.3, 0.5);
      if (out > 0) keepA = 0;
      pill(A.x, A.y + shift(Math.max(0, tilt)), l.a.code, l.a.name, l.a === stops[0] || l.a.id === stops[0].id ? 0 : l.a.visit, seen(A) * keepA, size);
      var showB = l.framed ? ramp(s, 0.02, 0.2) : ramp(s, 0.62, 0.8);
      if (l.b.id !== l.a.id) pill(B.x, B.y + shift(Math.max(0, -tilt)), l.b.code, l.b.name,
        l.b.id === stops[0].id ? 0 : l.b.visit - (t < l.t1 ? 1 : 0), out > 0 ? 1 : seen(B) * showB, size);
    }

    // Tên quốc gia: lộ dần từ trái sang phải rồi mờ đi khi rời
    var tl = l.title ? l : null, tt = tl ? ramp(t, tl.t0 + (tl.t1 - tl.t0) * 0.62, tl.t1 + 0.12) : 0, fade = 1;
    if (!tt && i && legs[i - 1].title) { tl = legs[i - 1]; tt = 1; fade = 1 - ramp(t, l.t0, l.t0 + 0.22); }
    if (tl && tt > 0 && fade > 0 && out < 0.3 && tl.b.code) {
      var name = countryName(tl.b.code);
      ctx.save();
      ctx.font = '600 ' + 36 * K + 'px ' + FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      var fw = 41 * K, w = fw + 12 * K + ctx.measureText(name).width, x = (W - w) / 2, y = H * 0.714;
      ctx.beginPath(); ctx.rect(x - 4, y - 60, (w + 12) * tt, 120); ctx.clip();
      ctx.globalAlpha = fade * (1 - ramp(out, 0, 0.3));
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2;
      flag(tl.b.code, x, y, fw);
      ctx.fillStyle = '#fff'; ctx.fillText(name, x + fw + 12 * K, y + 2);
      ctx.restore();
    }

    if (cfg.extras && out < 0 && t >= tStart) {
      var mo = (t < l.t1 ? l.a : l.b).month;
      if (mo) {
        ctx.save(); ctx.font = '600 40px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
        ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 10;
        ctx.fillText(window.t('month_label', { n: mo }), W / 2, 110); ctx.restore();
      }
    }

    if (out > 0) drawStats(out);
    if (t < tStart) drawTitle(ramp(tStart - t, 0, 0.35));

    ctx.save();
    ctx.font = '500 ' + 11.5 * K + 'px ' + FONT; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,.72)'; ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 3;
    ctx.fillText(window.t(cfg.mode === 'noithanh' ? 'credit_esri' : 'credit_nasa'), W / 2, H * 0.785);
    ctx.restore();
  }

  /* ========== API ========== */

  var controller = null;

  function stop() { if (controller) controller.dead = true; controller = null; media && media.forEach(function (m) { if (m.video) m.el.pause(); }); }

  window.AnimationEngine = {
    prepare: function (config, onProgress) { stop(); return prepare(config, onProgress); },
    play: function () {
      stop();
      var c = controller = { dead: false }, t = 0, last = performance.now(), playing = null;
      requestAnimationFrame(function tick(now) {
        if (c.dead) return;
        t += clamp((now - last) / 1000, 0, 0.1) * speed; last = now;
        var m = media.filter(function (q) { return t >= q.t0 && t < q.t0 + q.dur; })[0];
        if (m !== playing) {
          if (playing && playing.video) playing.el.pause();
          if (m && m.video) { m.el.currentTime = 0; m.el.playbackRate = speed; m.el.play().catch(function () {}); }
          playing = m;
        }
        if (t + 0.5 > tStart) G.prefetch(cameraAt(Math.min(total, t + 0.45 * speed)));
        drawFrame(t);
        if (t < total) requestAnimationFrame(tick);
      });
    },
    stop: stop,
    setSpeed: function (s) { speed = s; },
    getDuration: function () { return total / speed; },
    // Vẽ khung hình tại giây t của video xuất, chờ đủ ảnh vệ tinh và khung video mở đầu
    renderFrame: async function (t) {
      t *= speed;
      var m = t < tStart && media.filter(function (q) { return t < q.t0 + q.dur; })[0];
      if (m && m.video) {
        await new Promise(function (ok) {
          var done = function () { clearTimeout(timer); m.el.removeEventListener('seeked', done); ok(); };
          var timer = setTimeout(done, 1500);
          m.el.addEventListener('seeked', done);
          m.el.currentTime = Math.max(0.001, t - m.t0);
        });
      }
      if (!m) await G.ensure(cameraAt(clamp(t, 0, total)));
      drawFrame(t);
    },
    debug: function () { return { total: total, tStart: tStart, tEnd: tEnd, legs: legs }; }
  };
})();
