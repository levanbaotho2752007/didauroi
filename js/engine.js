/**
 * AnimationEngine — kịch bản video: tiêu đề → từng chặng đi → cái kết (js/ending.js).
 * drawFrame(t) vẽ trọn khung hình tại giây t lên canvas 720×1280.
 */
;(function () {
  'use strict';

  var G = window.Globe, W = G.W, H = G.H, K = W / 576; // K: tỉ lệ so với video mẫu rộng 576px
  var STEP = 1 / 60;
  var FONT = '"Be Vietnam Pro", system-ui, sans-serif';
  var END = window.Ending;
  // Mỗi chuyến trong phố một màu để các đường sát nhau vẫn phân biệt được
  var CITY_COLORS = ['#ff9a3d', '#5cc8ff', '#ff6fae', '#8be28b', '#b79bff', '#ffd84d'];

  // allLegs: mọi chặng; legs: các chặng được chiếu (rút gọn khi clip ngắn)
  var cfg, stops, allLegs, legs, media, track, total, tStart, tEnd, endRate, target = 0, info, flags = {}, ctx;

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

  // Dạt đường sang hai bên theo số lần đi lại, để các chuyến trùng nhau xòe ra
  function laneShift(lane) { return (lane % 2 ? 1 : -1) * Math.ceil(lane / 2); }

  function buildLeg(a, b, i, lane) {
    var theta = a.v.angleTo(b.v), fly = a.vehicle === 'plane', pts = [], ground = [], n, k;
    if (a.road && a.road.length > 1) { // đường bộ thật, uốn lượn theo đường sá
      var road = a.road, stride = Math.ceil(road.length / 500);
      ground = road.filter(function (p, j) { return j % stride === 0 || j === road.length - 1; }).map(function (p) { return G.vec(p[0], p[1]); });
      ground.unshift(a.v.clone()); ground.push(b.v.clone());
      if (lane) {
        var off = laneShift(lane) * 0.011 * theta;
        ground = ground.map(function (p, j) {
          var d = ground[Math.min(ground.length - 1, j + 2)].clone().sub(ground[Math.max(0, j - 2)]);
          var edge = Math.min(1, 8 * Math.min(j, ground.length - 1 - j) / ground.length);
          return d.lengthSq() ? p.clone().addScaledVector(d.cross(p).normalize(), off * edge).normalize() : p;
        });
      }
      pts = ground;
    } else {
      n = clamp(Math.round(theta * 90), 60, 160);
      var side = a.v.clone().cross(b.v).normalize();
      // Luôn cong nhẹ kể cả chuyến đầu; chiều cong đổi theo chặng cho tự nhiên
      var bow = (0.075 * (i % 2 ? -1 : 1) + laneShift(lane) * 0.016) * theta;
      var height = fly ? 0.075 * theta * theta + 0.02 * theta : 0;
      for (k = 0; k <= n; k++) {
        var t = k / n, p = G.slerp(a.v, b.v, t).addScaledVector(side, bow * Math.sin(Math.PI * t)).normalize();
        ground.push(p);
        pts.push(p.clone().multiplyScalar(1 + height * 4 * t * (1 - t)));
      }
    }
    var len = [0];
    for (n = 1; n < pts.length; n++) len.push(len[n - 1] + pts[n].distanceTo(pts[n - 1]));
    var city = cfg.mode === 'noithanh' && /^#fff/i.test(cfg.routeColor);
    var leg = {
      a: a, b: b, theta: theta, pts: pts, len: len, vehicle: a.vehicle, km: a.km,
      // Chặng thường: khung hình ôm vừa sát hai đầu. Chặng rất dài: camera bay theo máy bay
      framed: theta < (a.code && a.code === b.code ? 0.26 : 0.17),
      line: G.addLine(G.makeLine(pts, city ? CITY_COLORS[i % CITY_COLORS.length] : cfg.routeColor, 5.5)),
      shadow: fly ? G.addLine(G.makeLine(ground, '#000000', 3)) : null
    };
    leg.bearing = legBearing(leg);
    if (leg.framed) leg.fit = fit(ground, leg.bearing);
    return leg;
  }

  // Khung nhìn nhỏ nhất chứa trọn các điểm: tâm + khoảng cách camera
  function fit(points, bearing) {
    var c = new THREE.Vector3();
    points.forEach(function (p) { c.add(p); });
    c.normalize();
    var f = G.frameAt(c), up = f.north.clone().multiplyScalar(Math.cos(bearing)).addScaledVector(f.east, Math.sin(bearing));
    var right = up.clone().cross(c), x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    points.forEach(function (p) {
      var x = p.dot(right), y = p.dot(up);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    });
    return {
      focus: c.addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2).normalize(),
      d: clamp(Math.max((x1 - x0) / 0.225, (y1 - y0) / 0.30), MIN_DIST, 2.5)
    };
  }

  var MIN_DIST = 0.0008, STOP_DIST = 0.16; // ~5 km và ~1.000 km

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

  var MIN_LEG = 0.62; // giây; chiếu nhanh hơn mức này thì mắt không theo kịp

  // Clip ngắn mà nhiều chặng: giữ chặng đáng xem nhất (nước mới, nơi mới, có tên, đường dài)
  function pickLegs(count) {
    if (allLegs.length <= count) return allLegs;
    var seen = {}, codes = {};
    codes[stops[0].code] = 1;
    var ranked = allLegs.map(function (l, i) {
      // Vùng khoảng 50 km: vùng mới được cộng điểm, càng lặp lại càng bị trừ
      var area = Math.round(l.b.lat * 2) + ',' + Math.round(l.b.lng * 2), again = seen[area] || 0;
      var score = Math.log(1 + l.km) / 3 + (codes[l.b.code] ? 0 : 10) + (again ? -0.8 * again : 4) + (l.b.name ? 1.5 : 0);
      codes[l.b.code] = 1; seen[area] = again + 1;
      return { l: l, score: i === allLegs.length - 1 ? 99 : score }; // chặng cuối nối vào cái kết
    });
    ranked.sort(function (x, y) { return y.score - x.score || x.l.n - y.l.n; });
    return ranked.slice(0, count).map(function (r) { return r.l; }).sort(function (x, y) { return x.n - y.n; });
  }

  function schedule() {
    var ending = END.plan(info).end, room = target ? target - tStart : 0;
    endRate = target && room - ending < allLegs.length * 0.9 ? 1 / 0.75 : 1;
    room -= ending / endRate;
    legs = target ? pickLegs(Math.max(2, Math.floor(room / MIN_LEG))) : allLegs;
    var nominal = 0;
    legs.forEach(function (l, i) {
      var firstAbroad = l.b.code !== l.a.code && l.b.code !== stops[0].code, next = legs[i + 1];
      l.fly = l.framed ? 0.62 : 0.62 + 0.22 * l.theta;
      // Độ zoom hai chặng kề nhau càng chênh thì càng cần thời gian chuyển cảnh
      l.dwell = (next ? 0.16 + 0.12 * Math.abs(Math.log(pose(next, 0).d / pose(l, 1).d)) : 0.45) + (firstAbroad ? 0.3 : 0);
      // Tên nước hiện khi sang nước khác, và lần đầu đi trong nước
      l.title = cfg.mode !== 'noithanh' && (firstAbroad || (l.a.code === l.b.code && !legs.slice(0, i).some(function (q) { return q.a.code === q.b.code; })));
      nominal += l.fly + l.dwell;
    });
    // Người dùng chọn thời lượng thì co giãn cho vừa khít; tự động thì ít chặng đi chậm, nhiều chặng đi nhanh
    var k = target ? Math.max(1.2, room) / nominal : clamp(45 / nominal, 1, 2.3);
    var t = tStart;
    legs.forEach(function (l) { l.t0 = t; l.t1 = t += l.fly * k; l.t2 = t += l.dwell * k; });
    tEnd = t;
    total = tEnd + ending / endRate;
  }

  /* ========== Camera ========== */

  function legBearing(leg) { // camera nghiêng nhẹ theo hướng đi
    var f = G.frameAt(leg.a.v), d = leg.b.v.clone().sub(leg.a.v);
    return Math.sin(Math.atan2(d.dot(f.east), d.dot(f.north))) * 0.22;
  }

  // Vị trí camera lý tưởng khi xe đã đi được s (0–1) của chặng
  function pose(l, s) {
    var at = along(l, s).pos.normalize();
    if (l.framed) return { focus: l.fit.focus.clone().lerp(at, 0.22).normalize(), d: l.fit.d };
    return { focus: at, d: STOP_DIST + (0.66 * l.theta * l.theta + 0.15 * l.theta) * Math.pow(Math.sin(Math.PI * s), 1.3) };
  }

  function desired(t) {
    var i = 0;
    while (i < legs.length - 1 && t >= legs[i].t2) i++;
    var l = legs[i], next = legs[i + 1], c = pose(l, ease(ramp(t, l.t0, l.t1))), turn = l.bearing;
    if (next && t > l.t1) { // lúc dừng: chuyển sang khung hình của chặng kế tiếp
      var n = pose(next, 0), e = ease(ramp(t, l.t1 + (l.t2 - l.t1) * 0.12, l.t2));
      var d = Math.exp(Math.log(c.d) * (1 - e) + Math.log(n.d) * e);
      // Độ dời tâm đi theo độ zoom, nhờ vậy nơi đang đứng không bị văng khỏi khung
      var w = Math.abs(n.d / c.d - 1) > 0.05 ? (d - c.d) / (n.d - c.d) : e;
      c = { focus: G.slerp(c.focus, n.focus, w), d: d };
      turn += (next.bearing - turn) * e;
    }
    return { focus: c.focus, ld: Math.log(c.d), bearing: turn + 0.05 * Math.sin(t * 0.55), pitch: 0.5 };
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
    if (t > tEnd) return END.camera((t - tEnd) * endRate, info, out);
    if (t < tStart && !media.length) { // tiêu đề nằm trên quả địa cầu rồi lao xuống nơi xuất phát
      var q = 1 - ease(ramp(t, tStart * 0.42, tStart)), far = G.vec(home.lng - 28 + t * 2, clamp(home.lat * 0.6 + 8, -30, 45));
      out.d = Math.exp(c.ld * (1 - q) + Math.log(END.FAR) * q);
      out.focus = G.slerp(c.focus, far, clamp((out.d - Math.exp(c.ld)) / (END.FAR - Math.exp(c.ld)), 0, 1) * ease(q * 1.5));
      out.pitch = c.pitch * (1 - q); out.bearing = c.bearing * (1 - q); out.fy = 0.43 + 0.04 * q;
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

  // Số liệu cho cái kết
  function summarize() {
    var home = stops[0], uniq = function (list) { return list.filter(function (c, i) { return c && list.indexOf(c) === i; }); };
    var codes = uniq(stops.map(function (s) { return s.code; }));
    var places = stops.filter(function (s, i) { return stops.findIndex(function (q) { return q.id === s.id; }) === i; });
    // "Khách quen": nơi có tên được ghé nhiều nhất, không tính nhà
    var fav = null;
    stops.forEach(function (s) { if (s.name && s.id !== home.id && (!fav || s.visit > fav.visit)) fav = s; });
    var local = cfg.mode === 'noithanh', T = window.t;
    var auto = local ? (home.name ? T('badge_local', { name: home.name }) : '') : fav ? T('badge_regular', { name: fav.name }) : '';
    return {
      local: local, home: home, legs: allLegs, places: places, codes: codes, flags: flags,
      km: cfg.totalDistanceKm, laps: cfg.totalDistanceKm / 40075, trips: allLegs.length,
      detail: T('end_detail', { trips: allLegs.length, countries: codes.length }),
      badge: (cfg.endBadge !== 'stats' && cfg.customEndText) || (cfg.endBadge !== 'custom' ? auto : ''),
      stampSub: T('stamp_sub', { year: cfg.year, km: Math.round(cfg.totalDistanceKm).toLocaleString(window.currentLang === 'en' ? 'en-US' : 'vi-VN') }),
      footer: cfg.closingText || T('end_footer'),
      fit: local ? localFit(places) : null
    };
  }

  function localFit(places) {
    var f = fit(places.map(function (p) { return p.v; }), 0);
    return { focus: f.focus, d: Math.max(f.d * 1.5, 0.004) };
  }

  async function prepare(config, onProgress) {
    cfg = config;
    ctx = cfg.canvas.getContext('2d');

    geoIndex = geoIndex || await getJson('assets/geo/index.json');
    media = await openMedia(cfg.introMedia);
    var m0 = 0;
    media.forEach(function (m) { m.t0 = m0; m0 += m.dur; });
    tStart = m0 || (cfg.openingText ? 2.6 : 1.4);

    var visits = {};
    stops = cfg.stops.map(function (s, i) {
      var id = s.lat.toFixed(3) + ',' + s.lng.toFixed(3);
      if (i) visits[id] = (visits[id] || 0) + 1;
      return {
        name: s.name, lat: s.lat, lng: s.lng, month: s.month, road: s.road, km: s.km, vehicle: s.vehicle,
        // count: tổng số lần ghé lấy từ file JSON; không có thì đếm theo lộ trình
        id: id, count: s.count || 0, visit: s.count || visits[id] || 0, v: G.vec(s.lng, s.lat), code: countryAt(s.lng, s.lat)
      };
    });

    await G.init();
    var codes = stops.map(function (s) { return s.code; }).concat('VN')
      .filter(function (c, i, a) { return c && a.indexOf(c) === i; });
    await Promise.all(codes.map(async function (c) {
      await loadFlag(c);
      if (!G.hasCountry(c)) {
        try { G.addCountry(c, await getJson('assets/geo/' + c + '.json')); } catch (e) { console.warn('Thiếu biên giới', c, e); }
      }
    }));
    if (document.fonts) {
      await Promise.all(['600 24px "Be Vietnam Pro"', '700 40px "Be Vietnam Pro"', '800 90px "Be Vietnam Pro"', '700 90px "Josefin Sans"', '80px MonteCarlo'].map(function (f) {
        return document.fonts.load(f, 'ĐịađiểmRecap2026').catch(function () {});
      }));
    }

    var lanes = {};
    allLegs = [];
    for (var i = 0; i + 1 < stops.length; i++) {
      if (stops[i].id === stops[i + 1].id) continue;
      var pair = [stops[i].id, stops[i + 1].id].sort().join('|');
      lanes[pair] = lanes[pair] === undefined ? 0 : lanes[pair] + 1;
      var leg = buildLeg(stops[i], stops[i + 1], i, lanes[pair]);
      leg.n = allLegs.length;
      allLegs.push(leg);
    }
    // Bỏ điểm trùng liên tiếp để chỉ số stops khớp với legs
    stops = allLegs.length ? [allLegs[0].a].concat(allLegs.map(function (l) { return l.b; })) : stops;
    if (!allLegs.length) throw new Error(window.t('err_no_locations'));

    info = summarize();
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
    // Nơi không rõ tên: chỉ ghi số lần đã ghé
    text = text || (count ? '' : '•');
    var tw = ctx.measureText(text).width, cs = count > 1 || !text ? (text ? ' ×' : '×') + Math.max(1, count) : '';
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

  function lastVisit(id) { return stops.reduce(function (m, s) { return s.id === id ? Math.max(m, s.visit) : m; }, 0) * (id === stops[0].id ? 0 : 1); }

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

  // Không có ảnh mở đầu: chữ trắng đậm phía trên địa cầu, từ đầu tiên một dòng, phần còn lại dòng dưới
  function drawPlainTitle(alpha) {
    var words = (cfg.openingText || '').trim().split(/\s+/);
    END.text(ctx, words[0], H * 0.137, 84, '#f2f2f2', alpha);
    END.text(ctx, words.slice(1).join(' '), H * 0.196, 58, '#f2f2f2', alpha);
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

  // Rung khung hình lúc đóng dấu: vẽ lại chính khung đó lệch đi vài pixel
  function shake(px) {
    if (!px) return;
    ctx.drawImage(cfg.canvas, px, -px * 0.7);
  }

  /* ========== Vẽ một khung hình ========== */

  function drawFrame(t) {
    t = clamp(t, 0, total);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if (t < tStart && media.length) { drawMedia(t); drawTitle(ramp(tStart - t, 0, 0.12)); return; }

    var i = 0;
    while (i < legs.length - 1 && t >= legs[i].t2) i++;
    var l = legs[i], s = ease(ramp(t, l.t0, l.t1)), out = (t - tEnd) * endRate, cam = cameraAt(t);
    var moving = t >= l.t0 && t < l.t1;

    // Đường bay: chặng hiện tại đậm, chặng cũ mảnh và mờ đi; cái kết thì sáng lại tất cả
    var shown = 0;
    allLegs.forEach(function (q, all) {
      while (shown < legs.length && legs[shown].n < q.n) shown++;
      // j: thứ tự chiếu. Chặng bị lược (skip) vẽ lướt lên bản đồ khi chặng được chiếu kế tiếp bắt đầu
      var j = shown, skip = legs[j] !== q;
      var u = q.line.material.uniforms, on = j <= i && t >= tStart;
      q.line.visible = on;
      if (q.shadow) q.shadow.visible = on && !skip && j === i && out < 0;
      if (!on) return;
      var old = skip ? 1 : j < i ? ramp(t, legs[j + 1].t0, legs[j + 1].t0 + 0.35) : 0, city = cfg.mode === 'noithanh';
      u.width.value = 5.5 - (city ? 1 : 2.9) * old;
      u.opacity.value = 1 - (city ? 0.12 : 0.5) * old;
      // Cái kết: đường trên mặt đất biến mất dần khi bị cuộn vào cuộn len
      if (out > 0 && !info.local) { u.width.value += 1.5; u.opacity.value = Math.max(u.opacity.value, 0.85) * (1 - ramp(out, 0.75 + 0.5 * all / allLegs.length, 1.05 + 0.5 * all / allLegs.length)); }
      u.progress.value = j < i ? 1 : skip ? ramp(t, l.t0, l.t1) : s;
      if (q.shadow) { q.shadow.material.uniforms.opacity.value = 0.3; q.shadow.material.uniforms.progress.value = s; }
    });

    // Quốc gia được tô sáng: nơi vừa rời và nơi sắp đến
    var near = l.a.code === l.b.code, glow = {};
    var add = function (c, a) { if (c) glow[c] = Math.max(glow[c] || 0, a); };
    if (t >= tStart) {
      add(l.a.code, near ? 1 : 1 - ramp(s, 0.02, 0.22));
      add(l.b.code, near ? 1 : ramp(s, 0.72, 0.92));
    }
    // Zoom sát trong phố thì bỏ lớp tô và đường biên cho rõ ảnh vệ tinh
    for (var g in glow) glow[g] *= ramp(cam.d, 0.012, 0.03) * (out > 0 ? 1 - ramp(out, 0, 0.5) : 1);
    G.setCamera(cam);
    END.updateTrail(out, info);
    ctx.drawImage(G.drawGround(cam, Object.keys(glow).map(function (c) { return { code: c, alpha: glow[c] }; })), 0, 0);

    // Chấm địa điểm, chấm đảo, vòng sóng
    ctx.fillStyle = '#fff';
    var showVN = cam.d > 0.16 && out < 0.35;
    if (showVN) ISLANDS.forEach(function (is) { is.dots.forEach(function (p) { dot(G.vec(p[0], p[1]), 2.6 * clamp(0.5 / cam.d, 0.4, 1)); }); });
    if (t >= tStart && (out < 0.7 || info.local)) {
      stops.slice(0, l.n + 2).forEach(function (p, j, a) { if (a.findIndex(function (q) { return q.id === p.id; }) === j) dot(p.v, 4.6); });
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

    // Nhãn đảo và Biển Đông
    if (showVN && t >= tStart) {
      var fadeIsl = ramp(1.5 - cam.d, 0, 0.35) * (1 - ramp(out, 0, 0.3)), edge = function (p) {
        return p.hidden ? 0 : ramp(p.x, -20, 40) * ramp(W + 60 - p.x, 0, 60) * ramp(p.y, 40, 90) * ramp(H - p.y, 40, 90);
      };
      ISLANDS.forEach(function (is) {
        var p = G.project(G.vec(is.at[0], is.at[1]));
        pill(p.x, p.y, 'VN', is.full, 0, edge(p) * fadeIsl, 20);
      });
      var sea = G.project(G.vec(112.6, 14));
      ctx.save(); ctx.globalAlpha = edge(sea) * fadeIsl * 0.9; ctx.font = '700 22px ' + FONT; ctx.textAlign = 'center';
      ctx.fillStyle = '#fff'; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 5;
      ctx.fillText(window.t('east_sea'), sea.x, sea.y); ctx.restore();
    }

    // Nhãn nơi đi / nơi đến. Đầu nằm thấp hơn trên màn hình thì đặt nhãn dưới chấm
    if (t >= tStart && out > 0 && info.local) info.places.forEach(function (p) {
      var q = G.project(p.v);
      pill(q.x, q.y - 34, p.code, p.name, lastVisit(p.id), ramp(out, 0.2, 0.6), 21);
    });
    else if (t >= tStart && out < 0.4) {
      var A = G.project(l.a.v), B = G.project(l.b.v), size = 19.5 * K;
      var tilt = clamp((A.y - B.y) / 90, -1, 1);                 // >0: nơi đi nằm dưới
      var k = l.framed ? 1 : moving ? ramp(s, 0, 0.12) * ramp(1 - s, 0, 0.12) : 0;
      var off = 29 * K;
      var shift = function (v) { return -off + 2 * off * ease(v * k); };
      var seen = function (p) { return p.hidden ? 0 : ramp(p.x, -30, 30) * ramp(W + 30 - p.x, 0, 60) * ramp(p.y, 10, 60) * ramp(H + 10 - p.y, 0, 60); };
      var keepA = l.framed ? 1 - (near ? 0 : ramp(s, 0.75, 0.95)) : 1 - ramp(s, 0.3, 0.5);
      // Đang chuyển cảnh sang chặng sau: nhãn nơi vừa rời mờ đi
      if (t > l.t1) keepA *= 1 - ramp(t, l.t1, l.t1 + (l.t2 - l.t1) * 0.5);
      pill(A.x, A.y + shift(Math.max(0, tilt)), l.a.code, l.a.name, l.a.id === stops[0].id && l.a.name ? 0 : l.a.visit, seen(A) * keepA, size);
      var showB = l.framed ? ramp(s, 0.02, 0.2) : ramp(s, 0.62, 0.8);
      if (l.b.id !== l.a.id) pill(B.x, B.y + shift(Math.max(0, -tilt)), l.b.code, l.b.name,
        l.b.id === stops[0].id && l.b.name ? 0 : l.b.visit - (t < l.t1 && l.b.name && !l.b.count ? 1 : 0), seen(B) * showB * (1 - ramp(out, 0.1, 0.4)), size);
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

    // "+XXX km" của chặng đang đi, nảy nhẹ khi sang chặng mới
    if (t >= tStart && out < 0.25) {
      var mo = cfg.extras && (t < l.t1 ? l.a : l.b).month, fk = 1 - ramp(out, 0, 0.25);
      END.text(ctx, '+' + (l.km < 10 ? Math.round(l.km * 10) / 10 : Math.round(l.km)).toLocaleString(window.currentLang === 'en' ? 'en-US' : 'vi-VN') + ' km', H * 0.123, 44, '#ecca5a', ramp(t, l.t0, l.t0 + 0.08) * fk, END.pop(t - l.t0));
      END.text(ctx, mo ? window.t('month_label', { n: mo }) : window.t('branding'), H * 0.161, mo ? 26 : 19, '#fff', 0.9 * fk, 1, 700);
    }

    if (out > 0) { END.draw(ctx, out, info); shake(END.shake(out, info)); }
    if (t < tStart) drawPlainTitle(ramp(tStart - t, 0.3, 0.9));

    ctx.save();
    ctx.font = '500 ' + 11.5 * K + 'px ' + FONT; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,.72)'; ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 3;
    ctx.fillText(window.t(G.usesEsri(cam.d) ? 'credit_esri' : 'credit_nasa'), W / 2, out > 0 ? H * 0.982 : H * 0.785);
    ctx.restore();
  }

  /* ========== API ========== */

  var controller = null;

  function stop() { if (controller) controller.dead = true; controller = null; media && media.forEach(function (m) { if (m.video) m.el.pause(); }); }

  window.AnimationEngine = {
    prepare: function (config, onProgress) { stop(); return prepare(config, onProgress); },
    play: function () {
      stop();
      if (!track) return; // chưa dựng xong
      var c = controller = { dead: false }, t = 0, last = performance.now(), playing = null;
      requestAnimationFrame(function tick(now) {
        if (c.dead) return;
        t += clamp((now - last) / 1000, 0, 0.1); last = now;
        var m = media.filter(function (q) { return t >= q.t0 && t < q.t0 + q.dur; })[0];
        if (m !== playing) {
          if (playing && playing.video) playing.el.pause();
          if (m && m.video) { m.el.currentTime = 0; m.el.play().catch(function () {}); }
          playing = m;
        }
        if (t + 0.5 > tStart) G.prefetch(cameraAt(Math.min(total, t + 0.45)));
        drawFrame(t);
        if (t < total) requestAnimationFrame(tick);
      });
    },
    stop: stop,
    // sec = 0: tự động. Gọi được cả trước lẫn sau khi dựng
    setDuration: function (sec) { target = sec; if (track) { schedule(); buildTrack(); } },
    getDuration: function () { return total; },
    // Vẽ khung hình tại giây t của video xuất, chờ đủ ảnh vệ tinh và khung video mở đầu
    renderFrame: async function (t) {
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
    debug: function () { return { total: total, tStart: tStart, tEnd: tEnd, legs: legs, all: allLegs }; }
  };
})();
