// nammoadidaphat dung bug nua
/**
 * AnimationEngine: đạo diễn kiêm quay phim kiêm bưng nước của cả cái clip.
 *
 * Tiêu đề → chạy hết từng chặng → cái kết (phần này nằm bên ending.js).
 * Luật nhà này có một điều: drawFrame(t) chỉ được nghe lời t. Random hay setTimeout là ra ngủ ngoài hiên.
 * Nhờ vậy xem trước đẹp sao thì MP4 ra y chang, không có vụ hàng trên mạng với hàng nhận về.
 */
;(function () {
  'use strict';

  const G = window.Globe;
  const END = window.Ending;
  const W = G.W, H = G.H;
  const FONT = '"Be Vietnam Pro", system-ui, sans-serif';
  const STEP = 1 / 60;            // mỗi giây tính camera 60 lần, chăm hơn tui đi học

  const MIN_DIST = 0.0008;        // zoom sát nhất cỡ 5 km, sát nữa là vô nhà người ta
  const STOP_DIST = 0.16;         // độ cao nền khi bay đường dài, cỡ 1.000 km, cao hơn cả giá vàng

  // Đường trong phố rối như tô mì, mỗi chuyến một màu cho dễ gắp
  const CITY_COLORS = ['#ff9a3d', '#5cc8ff', '#ff6fae', '#8be28b', '#b79bff', '#ffd84d'];

  let cfg, ctx, stops, legs, media, info;
  let track;                      // camera đứng đâu tính sẵn hết rồi, khỏi ứng biến
  let tStart, tEnd, total;        // mốc giây: hết tiêu đề, hết đường đi, hết clip
  let endRate = 1;                // cái kết phải chạy lẹ hơn mấy lần
  let target = 0;                 // khách đòi mấy giây, 0 là "sao cũng được"
  const flags = {};

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ramp = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
  const ease = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const easeOut = x => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
  const lerp = (a, b, t) => a + (b - a) * t;
  const logLerp = (a, b, t) => Math.exp(lerp(Math.log(a), Math.log(b), t)); // zoom phải kiểu này mới đều tay, kiểu thường là lắc như xe lam
  const locale = () => window.currentLang === 'en' ? 'en-US' : 'vi-VN';

  /* ========== Hoàng Sa, Trường Sa ========== */

  var ISLANDS = [
    { full: 'Quần đảo Hoàng Sa', short: 'Hoàng Sa', at: [111.9, 17.35], dots: [[112.33, 16.83], [112.27, 16.97], [112.34, 16.96], [111.61, 16.53], [111.6, 16.45], [111.71, 16.45], [111.2, 15.78], [112.73, 16.67], [111.76, 17.1], [112.54, 16.33]] },
    { full: 'Quần đảo Trường Sa', short: 'Trường Sa', at: [112.9, 11.75], dots: [[111.92, 8.64], [114.33, 11.43], [114.28, 11.05], [114.36, 10.38], [114.48, 10.37], [115.8, 10.73], [115.03, 11.08], [112.92, 8.86], [113.84, 7.37], [114.25, 9.88], [112.85, 9.55], [113.3, 8.87], [114.1, 10.9], [111.66, 8.12], [114.7, 9.72]] }
  ];


  /* ========== Quốc gia: đang đứng đất nước nào, cờ màu gì ========== */

  let geoIndex = null;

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
          if (d < bestD) { bestD = d; best = code; } // đứng sát biển hay bị tính là đang bơi: lấy nước gần nhất vớt lên
          if ((r[i + 1] > lat) !== (r[j + 1] > lat) &&
              lng < (r[j] - r[i]) * (lat - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
        }
      });
      if (inside) return code;
    }
    return bestD < 4 ? best : null;
  }
  // Bắn một tia sang ngang rồi đếm số lần cắt biên giới: lẻ là ở trong, chẵn là ở ngoài.
  // Toán lớp 12 nói sẽ có ngày dùng tới, ai dè là hôm nay.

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
      // Safari với Firefox tiểu thư lắm, SVG phải khai rõ dài rộng mới chịu vẽ
      var svg = (await r.text()).replace('<svg ', '<svg width="160" height="120" ');
      var img = new Image();
      img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      await img.decode();
      flags[code] = img;
    } catch (e) { console.warn('Không tải được cờ', code, e); }
  }


  /* ========== Trải nhựa từng chặng ========== */

  // Chuyến 0 đi giữa, chuyến 1 dạt phải, chuyến 2 dạt trái... đi đi về về mà không ủi nhau
  function laneShift(lane) {
    return (lane % 2 ? 1 : -1) * Math.ceil(lane / 2);
  }

  // Đường bộ: OSRM chỉ sao đi vậy, cấm leo lề
  function roadPoints(a, b, theta, lane) {
    const stride = Math.ceil(a.road.length / 500);
    const last = a.road.length - 1;
    const pts = a.road
      .filter((p, i) => i % stride === 0 || i === last)
      .map(p => G.vec(p[0], p[1]));
    pts.unshift(a.v.clone());
    pts.push(b.v.clone());
    if (!lane) return pts;

    const offset = laneShift(lane) * 0.011 * theta;
    return pts.map((p, i) => {
      const dir = pts[Math.min(pts.length - 1, i + 2)].clone().sub(pts[Math.max(0, i - 2)]);
      if (!dir.lengthSq()) return p;
      const edge = Math.min(1, 8 * Math.min(i, pts.length - 1 - i) / pts.length); // hai đầu vẫn chụm lại, dạt đâu thì dạt nhớ đường về
      return p.clone().addScaledVector(dir.cross(p).normalize(), offset * edge).normalize();
    });
  }

  // Máy bay, tàu, thuyền: cong theo cung tròn lớn, bẻ thêm chút sang bên cho nó mềm như bún
  function arcPoints(a, b, theta, index, lane, fly) {
    const n = clamp(Math.round(theta * 90), 60, 160);
    const side = a.v.clone().cross(b.v).normalize();
    const bow = (0.075 * (index % 2 ? -1 : 1) + laneShift(lane) * 0.016) * theta;
    const height = fly ? 0.075 * theta * theta + 0.02 * theta : 0;
    const ground = [], air = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = G.slerp(a.v, b.v, t).addScaledVector(side, bow * Math.sin(Math.PI * t)).normalize();
      ground.push(p);
      air.push(p.clone().multiplyScalar(1 + height * 4 * t * (1 - t)));
    }
    return { ground, air };
  }

  function buildLeg(a, b, index, lane) {
    const theta = a.v.angleTo(b.v);
    const fly = a.vehicle === 'plane';
    let ground, pts;
    if (a.road && a.road.length > 1) {
      ground = pts = roadPoints(a, b, theta, lane);
    } else {
      const arc = arcPoints(a, b, theta, index, lane, fly);
      ground = arc.ground;
      pts = arc.air;
    }

    const len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));

    const colorful = cfg.mode === 'noithanh' && /^#fff/i.test(cfg.routeColor);
    const sameCountry = a.code && a.code === b.code;
    return {
      a, b, theta, pts, len, vehicle: a.vehicle, km: a.km,
      outline: ground.filter((p, i) => i % 6 === 0 || i === ground.length - 1), // bản tóm tắt để tính khung hình, ai rảnh đọc hết
      // Chặng thường thì ôm trọn hai đầu vô hình, chặng siêu dài thì camera xách dép chạy theo máy bay
      framed: theta < (sameCountry ? 0.26 : 0.17),
      far: theta * 6371 > FAR_KM,
      bearing: legBearing(a, b),
      line: G.addLine(G.makeLine(pts, colorful ? CITY_COLORS[index % CITY_COLORS.length] : cfg.routeColor, 5.5)),
      shadow: fly ? G.addLine(G.makeLine(ground, '#000000', 3)) : null
    };
  }

  // Camera nghiêng nhẹ theo hướng đi, tối đa cỡ 12 độ thôi, hơn nữa là say xe
  function legBearing(a, b) {
    const f = G.frameAt(a.v), d = b.v.clone().sub(a.v);
    return Math.sin(Math.atan2(d.dot(f.east), d.dot(f.north))) * 0.22;
  }

  // Khung nhỏ nhất mà nhét đủ mọi người, kiểu chụp hình gia đình ngày Tết
  function fit(points, bearing) {
    const c = new THREE.Vector3();
    points.forEach(p => c.add(p));
    c.normalize();
    const f = G.frameAt(c);
    const up = f.north.clone().multiplyScalar(Math.cos(bearing)).addScaledVector(f.east, Math.sin(bearing));
    const right = up.clone().cross(c);
    const xs = points.map(p => p.dot(right)), ys = points.map(p => p.dot(up));
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return {
      focus: c.addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2).normalize(),
      d: clamp(Math.max((x1 - x0) / 0.225, (y1 - y0) / 0.30), MIN_DIST, 2.5)
    };
  }
  // 0.225 với 0.30 ở đâu ra? Ngồi canh cho hai cái nhãn không văng khỏi màn hình đó.
  // Đừng sửa. Sửa là Hà Nội trôi ra Biển Đông.

  // Đi được s phần chặng (0–1) rồi thì xe đang ở đâu, mặt ngó hướng nào
  function along(leg, s) {
    const last = leg.len.length - 1;
    const want = clamp(s, 0, 1) * leg.len[last];
    let lo = 1, hi = last;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (leg.len[mid] < want) lo = mid + 1; else hi = mid;
    }
    const seg = leg.len[lo] - leg.len[lo - 1];
    const f = seg ? (want - leg.len[lo - 1]) / seg : 0;

    // Lấy hướng trung bình của một đoạn quanh xe, chứ lấy từng khúc thì xe giật như uống bảy lon cà phê
    const w = Math.max(1, Math.round(leg.pts.length / 60));
    let i0 = Math.max(0, lo - w), i1 = Math.min(last, lo + w - 1);
    if (i1 <= i0) { i0 = lo - 1; i1 = lo; }
    return {
      pos: leg.pts[lo - 1].clone().lerp(leg.pts[lo], f),
      fwd: leg.pts[i1].clone().sub(leg.pts[i0]).normalize()
    };
  }

  /* ========== Chia thời gian (khó hơn chia tay) ========== */

  // Xe máy là 1, số càng lớn thì chiếu càng lâu. Khách chỉnh được ở màn xem trước, đừng cãi khách.
  let pace = { moto: 1, bicycle: 1, car: 4, train: 4, boat: 4, plane: 8 };

  const TURN = 0.45;      // giây để camera quay xe từ vùng này sang vùng khác
  const LINGER = 0.75;    // ở mỗi vùng ít nhất chừng này giây, không thì chưa kịp thấy gì đã đi
  const FAR_KM = 200;     // xa hơn chừng này là luôn zoom ra rồi zoom vô tận nơi, lệnh sếp Ken, miễn bàn
  const FLY = 1.5;        // zoom ra, bay, zoom vào: ít hơn chừng này giây là chóng mặt
  const NEAR = 0.014;     // độ cao lúc sà xuống nơi, khung rộng cỡ 30 km, gần thấy được mùi phở

  function makeView(list) {
    const alone = list.length === 1;
    const area = fit(alone ? list[0].outline : list.flatMap(l => l.outline), 0);
    return { legs: list, d: area.d, area, fresh: list.some(l => l.fresh), far: list.some(l => l.far) };
  }

  // Mấy chặng cùng xóm thì ngồi chung một khung hình: lòng vòng Sài Gòn là một khung,
  // bay ra Hà Nội là một khung, xe máy ngoài Hà Nội khung khác. Chặng xa thì VIP, luôn ngồi riêng.
  function groupViews(limit) {
    const CITY = 0.03; // cỡ một thành phố, trong tầm này thì gom như gom đồ sale
    const views = [];
    legs.forEach(l => {
      const one = makeView([l]), last = views[views.length - 1];
      if (last && !last.far && !l.far) {
        const both = makeView([...last.legs, l]);
        if (both.d <= Math.max(CITY, 2.2 * Math.min(last.small, one.d))) {
          both.small = Math.min(last.small, one.d);
          views[views.length - 1] = both;
          return;
        }
      }
      one.small = one.d;
      views.push(one);
    });

    // Clip ngắn quá thì phải ngồi ghép bàn: cặp nào ghép vô đỡ kỳ nhất thì ghép trước,
    // chỗ nào lần đầu tới thì ráng chừa bàn riêng
    const price = (x, y) => {
      if (x.far || y.far) return Infinity;
      const small = x.small < y.small ? x : y;
      return Math.log(makeView([...x.legs, ...y.legs]).d / small.small) * (small.fresh ? 3 : 1);
    };
    const prices = views.slice(1).map((v, i) => price(views[i], v));
    while (views.length > limit) {
      const cheapest = Math.min(...prices);
      if (cheapest === Infinity) break; // còn toàn khách VIP, hết ghép bàn được
      const i = prices.indexOf(cheapest);
      const both = makeView([...views[i].legs, ...views[i + 1].legs]);
      both.small = Math.min(views[i].small, views[i + 1].small);
      views.splice(i, 2, both);
      prices.splice(i, 1);
      if (i > 0) prices[i - 1] = price(views[i - 1], both);
      if (i < prices.length) prices[i] = price(both, views[i + 1]);
    }

    views.forEach(v => {
      const only = v.legs.length === 1 ? v.legs[0] : null;
      const bearing = only ? only.bearing : 0;
      const area = only && !only.framed ? null : only ? fit(only.outline, bearing) : v.area;
      v.legs.forEach(l => { l.view = area; l.turn = bearing; });
    });
    return views;
  }
  // Đi 100 chỗ ở Sài Gòn mà camera zoom vô zoom ra 100 lần thì người xem ói trước khi tới cái kết.

  function schedule() {
    const ending = END.plan(info).end;
    const home = stops[0].code;
    const known = {}, regions = {};
    let toldHome = false;

    legs.forEach((l, i) => {
      l.weight = pace[l.vehicle] || 1;
      l.pause = i === legs.length - 1 ? 0.4 : 0;
      l.abroad = l.b.code !== l.a.code && l.b.code !== home;
      l.title = cfg.mode !== 'noithanh' && (l.abroad || (!toldHome && l.a.code === l.b.code));
      if (l.a.code === l.b.code) toldHome = true;
      if (l.abroad && !known[l.b.code]) l.pause += 0.35; // lần đầu đặt chân tới thì đứng lại check-in chút
      known[l.b.code] = true;
      const region = Math.round(l.b.lat) + ',' + Math.round(l.b.lng);
      l.fresh = !regions[region];
      regions[region] = true;
    });

    // Clip ngắn mà đi nhiều quá thì cái kết cũng phải chạy lẹ lên một chút, chia lửa với anh em
    const weights = legs.reduce((sum, l) => sum + l.weight, 0);
    const room = target ? target - tStart : 0;
    endRate = target && room - ending < weights * 0.15 ? 1 / 0.75 : 1;
    let travel = Math.max(1.2, room - ending / endRate);

    const flights = legs.filter(l => l.far).length;
    const roomLeft = travel * 0.85 - flights * (TURN + FLY) * 0.75; // chặng xa chịu nhanh hơn tí, nhường chỗ cho xe máy
    const views = groupViews(target ? flights + Math.max(1, Math.floor(roomLeft / (TURN + LINGER))) : Infinity);
    let fixed = (views.length - 1) * TURN + legs.reduce((sum, l) => sum + l.pause, 0);
    views.forEach(v => { v.least = v.far ? FLY : LINGER; });
    const least = views.reduce((sum, v) => sum + v.least, 0);
    if (!target) travel = fixed + Math.max(least * 1.25, weights * clamp((38 - fixed) / weights, 0.16, 0.45));
    const squeeze = Math.min(1, travel * 0.45 / fixed);
    fixed *= squeeze;

    // Chia phần còn lại theo hệ số xe. Vùng nào đói quá thì xin bớt của vùng giàu, giống lì xì mẹ giữ giùm nhưng có trả lại.
    const moving = travel - fixed;
    const tight = Math.min(1, moving * 0.8 / least);
    views.forEach(v => { v.least *= tight; });
    views.forEach(v => { v.weight = v.legs.reduce((sum, l) => sum + l.weight, 0); v.short = false; });
    let unit = 0;
    for (let again = true; again;) {
      again = false;
      const rest = views.filter(v => !v.short);
      unit = (moving - views.reduce((sum, v) => sum + (v.short ? v.least : 0), 0)) / rest.reduce((sum, v) => sum + v.weight, 0);
      rest.forEach(v => { if (v.weight * unit < v.least) v.short = again = true; });
    }

    let t = tStart, km = 0;
    views.forEach((v, n) => v.legs.forEach((l, i) => {
      const time = l.weight * (v.short ? v.least / v.weight : unit);
      const leaving = i === v.legs.length - 1 && n < views.length - 1;
      l.t0 = t;
      l.t1 = t += time * 0.86;
      l.t2 = t += time * 0.14 + (l.pause + (leaving ? TURN : 0)) * squeeze;
      l.sumKm = km += l.km;
      l.quick = l.t1 - l.t0 < 0.28; // lướt nhanh, khỏi hiện chữ kẻo nhấp nháy như đèn đám cưới
    }));
    tEnd = t;
    total = tEnd + ending / endRate;
  }
  // Tổng lúc nào cũng khít số giây người ta chọn. Lệch một khung hình là TikTok nó cười cho.

  function legAt(t) {
    let i = 0;
    while (i < legs.length - 1 && t >= legs[i].t2) i++;
    return i;
  }

  /* ========== Camera (ông nội khó chiều nhất file này) ========== */

  // Xe đi được s phần chặng rồi thì camera nên đứng đâu cho khỏi vướng
  function pose(l, s) {
    const at = along(l, s).pos.normalize();
    if (l.far) { // cất cánh sát đất, lên cao ngắm trọn đường bay, rồi sà xuống tận cửa nhà
      const climb = 0.66 * l.theta * l.theta + 0.15 * l.theta;
      const wide = l.view || { focus: at, d: STOP_DIST + climb };
      // Còn xa thì còn ở trên cao, tới gần mới hạ. Hạ sớm quá là cày luôn ruộng người ta mà chưa tới nơi
      const d = Math.min(wide.d, NEAR + 8 * Math.min(at.angleTo(l.a.v), at.angleTo(l.b.v)));
      return { focus: G.slerp(at, wide.focus, (d - NEAR) / (wide.d - NEAR)), d };
    }
    return { focus: l.view.focus.clone().lerp(at, l.quick ? 0.05 : 0.22).normalize(), d: l.view.d };
  }
  // Hạ cánh xong phải thấy mái nhà người ta. Đứng trên trời chỉ tay "đó, Huế đó" thì ai mà tin.

  function desired(t) {
    const i = legAt(t), l = legs[i], next = legs[i + 1];
    let { focus, d } = pose(l, ease(ramp(t, l.t0, l.t1)));
    let turn = l.turn;

    if (next && t > l.t1) { // xe dừng thì quay phim chạy trước, nghề này bạc lắm
      const n = pose(next, 0);
      const e = ease(ramp(t, lerp(l.t1, l.t2, 0.12), l.t2));
      const zoomed = logLerp(d, n.d, e);
      const w = Math.abs(n.d / d - 1) > 0.05 ? (zoomed - d) / (n.d - d) : e;
      focus = G.slerp(focus, n.focus, w);
      d = zoomed;
      turn = lerp(turn, next.turn, e);
    }
    return { focus, ld: Math.log(d), bearing: turn + 0.05 * Math.sin(t * 0.55), pitch: 0.5 };
  }
  // Cái w ở trên: dời tâm theo tốc độ zoom, không phải theo thời gian. Zoom vào thì dời trước, zoom ra thì dời sau.
  // Mất nguyên buổi tối mới ngộ ra. Trước đó camera cứ zoom thẳng xuống biển.

  // Camera đuổi theo chỗ lý tưởng qua hai lớp trễ. Đuổi hoài không kịp, nhưng được cái mượt.
  // Tính sẵn một lần thành mảng, muốn tua giây nào cũng có, cuộc đời mà được vậy thì đỡ.
  function buildTrack() {
    const tau = 0.075, a = 1 - Math.exp(-STEP / tau);
    const copy = c => ({ focus: c.focus.clone(), ld: c.ld, bearing: c.bearing, pitch: c.pitch });
    const chase = (c, to) => {
      c.focus.lerp(to.focus, a).normalize();
      c.ld = lerp(c.ld, to.ld, a);
      c.bearing = lerp(c.bearing, to.bearing, a);
      c.pitch = lerp(c.pitch, to.pitch, a);
    };
    const first = desired(tStart), second = copy(first);
    track = [];
    for (let t = tStart; t <= tEnd + STEP; t += STEP) {
      chase(first, desired(t + 2 * tau)); // ngó trước 2τ để bù phần đi trễ, ai hay trễ học tập đi
      chase(second, first);
      track.push(copy(second));
    }
  }
  // Anh quay phim này không lương, không ngủ, không rung tay. Mỗi tội cái gì cũng phải báo trước 0,15 giây.

  function cameraAt(t) {
    const c = track[clamp(Math.round((t - tStart) / STEP), 0, track.length - 1)];
    const cam = { focus: c.focus, d: Math.exp(c.ld), pitch: c.pitch, bearing: c.bearing };
    if (t > tEnd) return END.camera((t - tEnd) * endRate, info, cam);

    if (t < tStart && !media.length) { // đang ngắm Trái Đất thì cắm đầu lao thẳng về nhà
      const home = stops[0], near = cam.d;
      const away = 1 - ease(ramp(t, tStart * 0.42, tStart));
      const far = G.vec(home.lng - 28 + t * 2, clamp(home.lat * 0.6 + 8, -30, 45));
      cam.d = logLerp(near, END.FAR, away);
      cam.focus = G.slerp(c.focus, far, clamp((cam.d - near) / (END.FAR - near), 0, 1) * ease(away * 1.5));
      cam.pitch *= 1 - away;
      cam.bearing *= 1 - away;
      cam.fy = 0.43 + 0.04 * away;
    }
    return cam;
  }

  /* ========== Hậu trường, đi chợ trước khi nấu ========== */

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

  function readStops(list) {
    const visits = {};
    return list.map((s, i) => {
      const id = s.lat.toFixed(3) + ',' + s.lng.toFixed(3);
      const first = !(id in visits);
      visits[id] = (visits[id] || 0) + (i ? 1 : 0);
      return {
        id, first,
        name: shorten(s.name), lat: s.lat, lng: s.lng, month: s.month,
        road: s.road, km: s.km, vehicle: s.vehicle,
        // File JSON đếm sẵn thì xài luôn, không thì bấm ngón tay đếm
        count: s.count || 0,
        visit: s.count || visits[id],
        v: G.vec(s.lng, s.lat),
        code: countryAt(s.lng, s.lat)
      };
    });
  }

  function buildLegs() {
    const lanes = {};
    legs = [];
    for (let i = 0; i + 1 < stops.length; i++) {
      const a = stops[i], b = stops[i + 1];
      if (a.id === b.id) continue;
      const pair = [a.id, b.id].sort().join('|');
      lanes[pair] = pair in lanes ? lanes[pair] + 1 : 0;
      legs.push(buildLeg(a, b, i, lanes[pair]));
    }
    if (!legs.length) throw new Error(window.t('err_no_locations'));
  }

  async function loadCountries() {
    const codes = [...new Set(stops.map(s => s.code).concat('VN'))].filter(Boolean);
    await Promise.all(codes.map(async code => {
      await loadFlag(code);
      if (G.hasCountry(code)) return;
      try { G.addCountry(code, await getJson('assets/geo/' + code + '.json')); }
      catch (e) { console.warn('Thiếu biên giới', code, e); }
    }));
  }

  // Canvas không tự chờ font như HTML, vẽ sớm là ra Times New Roman liền
  function loadFonts() {
    if (!document.fonts) return;
    const need = ['600 24px "Be Vietnam Pro"', '700 40px "Be Vietnam Pro"', '800 90px "Be Vietnam Pro"', '700 90px "Josefin Sans"', '80px MonteCarlo'];
    return Promise.all(need.map(f => document.fonts.load(f, 'ĐịađiểmRecap2026').catch(() => {})));
  }

  // Số liệu để cuối clip đem ra lòe thiên hạ
  function summarize() {
    const t = window.t, home = stops[0], local = cfg.mode === 'noithanh';
    const places = stops.filter(s => s.first);
    const codes = [...new Set(stops.map(s => s.code))].filter(Boolean);

    // "Khách quen": chỗ ghé nhiều nhất. Nhà mình không tính, ở nhà mà đòi khách quen gì
    const named = stops.filter(s => s.name && s.id !== home.id);
    const fav = named.reduce((best, s) => !best || s.visit > best.visit ? s : best, null);
    let badge = '';
    if (local && home.name) badge = t('badge_local', { name: home.name });
    if (!local && fav) badge = t('badge_regular', { name: fav.name });
    if (cfg.endBadge === 'custom') badge = cfg.customEndText;
    if (cfg.endBadge === 'both') badge = cfg.customEndText || badge;

    const area = local ? fit(places.map(p => p.v), 0) : null;
    if (area) area.d = Math.max(area.d * 1.5, 0.004);

    const km = cfg.totalDistanceKm;
    return {
      local, home, legs, places, codes, flags, badge, km,
      laps: km / 40075,
      trips: legs.length,
      detail: t('end_detail', { trips: legs.length, countries: codes.length }),
      stampSub: t('stamp_sub', { year: cfg.year, km: Math.round(km).toLocaleString(locale()) }),
      closing: (cfg.closingText || '').trim(),
      fit: area
    };
  }

  async function prepare(config, onProgress) {
    cfg = config;
    ctx = cfg.canvas.getContext('2d');
    track = null;

    geoIndex = geoIndex || await getJson('assets/geo/index.json');
    media = await openMedia(cfg.introMedia);
    let intro = 0;
    media.forEach(m => { m.t0 = intro; intro += m.dur; });
    tStart = intro || (cfg.openingText ? 2.6 : 1.4);

    stops = readStops(cfg.stops);
    await G.init();
    await Promise.all([loadCountries(), loadFonts()]);
    buildLegs();
    info = summarize();
    schedule();
    buildTrack();

    // Chạy nháp một vòng coi cần ảnh vệ tinh nào, tải hết rồi mới chiếu, khỏi vừa chiếu vừa chạy đi mua
    const cams = [];
    for (let t = media.length ? tStart : 0; t < total; t += 0.12) cams.push(cameraAt(t));
    await G.preload(cams, onProgress || (() => {}));
    await G.ensure(cameraAt(media.length ? tStart : 0));
  }

  /* ========== Đồ nghề họa sĩ vườn ========== */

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

  // Tên dài quá thì hớt bớt đuôi, cắt đúng kẽ chữ chứ không chém ngang lưng
  function shorten(name, max = 26) {
    if (!name || name.length <= max) return name;
    const cut = name.slice(0, max), space = cut.lastIndexOf(' ');
    return (space > 8 ? cut.slice(0, space) : cut).trimEnd() + '…';
  }

  // Bảng tên: cờ + tên + ×số lần. Không khai tên thì đeo mỗi con số, như áo đá banh.
  function pill(x, y, code, name, count, alpha, size) {
    if (alpha <= 0.01) return;
    const label = name || (count ? '' : '•');
    const times = count > 1 || !label ? (label ? ' ×' : '×') + Math.max(1, count) : '';
    const big = `600 ${size}px ${FONT}`, small = `600 ${size * 0.86}px ${FONT}`;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = big;
    const labelW = ctx.measureText(label).width;
    ctx.font = small;
    const timesW = times ? ctx.measureText(times).width : 0;
    const flagW = code && flags[code] ? size * 1.08 : 0;
    const gap = flagW ? size * 0.38 : 0, pad = size * 0.4;
    const w = pad * 2 + flagW + gap + labelW + timesW, h = size * 1.68;
    const left = clamp(x, w / 2 + 16, W - w / 2 - 16) - w / 2;
    const textX = left + pad + flagW + gap;

    ctx.fillStyle = 'rgba(32,38,44,.80)';
    rrect(left, y - h / 2, w, h, size * 0.28);
    ctx.fill();
    flag(code, left + pad, y, flagW);
    ctx.fillStyle = '#9cc3ff';
    ctx.fillText(times, textX + labelW, y + 1);
    ctx.font = big;
    ctx.fillStyle = '#fff';
    ctx.fillText(label, textX, y + 1);
    ctx.restore();
  }

  function dot(v, r) {
    var p = G.project(v);
    if (p.hidden) return;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
  }

  // Vòng sóng lan quanh điểm v, kiểu "ê tui tới rồi nè"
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

  /* ========== Từng lớp khung hình, đắp từ dưới lên như bánh kem ========== */

  function drawIntro(t) {
    const m = media.find(q => t < q.t0 + q.dur) || media[media.length - 1];
    const zoom = m.video ? 1 : 1 + 0.06 * (t - m.t0) / m.dur;
    const s = Math.max(W / m.w, H / m.h) * zoom;
    ctx.drawImage(m.el, (W - m.w * s) / 2, (H - m.h * s) / 2, m.w * s, m.h * s);
    const alpha = ramp(tStart - t, 0, 0.12);
    drawScriptTitle(alpha);
    drawMadeBy(H * 0.028, alpha * ramp(t, 0, 0.25));
  }

  // Có ảnh mở đầu thì diện bộ chữ này cho sang
  function drawScriptTitle(alpha) {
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
    ctx.strokeStyle = '#fbe19a'; ctx.lineWidth = 1.6; // độn thêm tí nét cho đỡ ốm nhom
    ctx.fillText(top, W / 2 - 6, 272 - size * 0.76); ctx.strokeText(top, W / 2 - 6, 272 - size * 0.76);
    ctx.font = '112px MonteCarlo, cursive';
    ctx.fillText(bottom, W / 2 - 4, 272 + 52); ctx.strokeText(bottom, W / 2 - 4, 272 + 52);
    ctx.restore();
  }

  // Không có ảnh thì chữ trắng bự chà bá phía trên địa cầu
  function drawPlainTitle(t) {
    const out = ramp(tStart - t, 0.3, 0.9);
    const alpha = out * ramp(t, 0.4, 0.7); // link ra trước, chữ ra sau, lúc về thì về chung một chuyến
    const words = (cfg.openingText || '').trim().split(/\s+/);
    drawMadeBy(H * 0.04, out * ramp(t, 0, 0.25));
    END.text(ctx, words[0], H * 0.137, 84, '#f2f2f2', alpha);
    END.text(ctx, words.slice(1).join(' '), H * 0.196, 58, '#f2f2f2', alpha);
  }

  function drawMadeBy(y, alpha) {
    END.text(ctx, window.t('made_by'), y, 24, '#ffffff', alpha, 1, 600);
    END.text(ctx, window.t('site_url'), y + 38, 32, '#ffd23f', alpha, 1, 800);
  }

  // Link web dính dưới đáy từ giây đầu tới giây cuối. Người ta lướt qua khúc nào cũng phải thấy, bám dai như đỉa
  function drawSiteLink() {
    END.text(ctx, window.t('end_footer'), H * 0.967, 21, '#ffffff', 0.92, 1, 600);
  }

  // Chặng đang đi thì đậm, chặng cũ mờ dần như crush cấp ba
  function styleRoutes(s) {
    const { t, i, l, out } = s, city = cfg.mode === 'noithanh';
    legs.forEach((q, j) => {
      const on = j <= i && t >= tStart;
      const u = q.line.material.uniforms;
      q.line.visible = on;
      if (q.shadow) q.shadow.visible = on && j === i && out < 0;
      if (!on) return;

      const old = j < i ? ramp(t, legs[j + 1].t0, legs[j + 1].t0 + 0.35) : 0;
      let width = 5.5 - (city ? 1 : 2.9) * old;
      let opacity = 1 - (city ? 0.12 : 0.5) * old;
      if (out > 0 && !info.local) { // cái kết: từng đường bị hút vô quả cầu như tiền vô Shopee
        const turn = 0.5 * j / legs.length;
        width += 1.5;
        opacity = Math.max(opacity, 0.85) * (1 - ramp(out, 0.75 + turn, 1.05 + turn));
      }
      u.width.value = width;
      u.opacity.value = opacity;
      u.progress.value = j < i ? 1 : s.gone;
      if (q.shadow) {
        q.shadow.material.uniforms.opacity.value = 0.3;
        q.shadow.material.uniforms.progress.value = s.gone;
      }
    });
  }

  // Nước nào đang đứng hoặc sắp tới thì bật đèn đón khách
  function litCountries(s) {
    if (s.t < tStart) return [];
    const { a, b } = s.l, glow = {};
    if (a.code) glow[a.code] = s.near ? 1 : 1 - ramp(s.gone, 0.02, 0.22);
    if (b.code) glow[b.code] = Math.max(glow[b.code] || 0, s.near ? 1 : ramp(s.gone, 0.72, 0.92));
    // Zoom sát trong phố thì tắt, để người ta còn tìm nóc nhà mình
    const fade = ramp(s.cam.d, 0.012, 0.03) * (s.out > 0 ? 1 - ramp(s.out, 0, 0.5) : 1);
    return Object.keys(glow).map(code => ({ code, alpha: glow[code] * fade }));
  }

  function drawDots(s) {
    ctx.fillStyle = '#fff';
    if (s.showSea) {
      const r = 2.6 * clamp(0.5 / s.cam.d, 0.4, 1);
      ISLANDS.forEach(is => is.dots.forEach(p => dot(G.vec(p[0], p[1]), r)));
    }
    if (s.t < tStart || (s.out >= 0.7 && !info.local)) return;
    if (stops[0].first) dot(stops[0].v, 4.6);
    legs.slice(0, s.i + 1).forEach(q => { if (q.b.first) dot(q.b.v, 4.6); });
    if (s.l.quick) return;
    pulse(s.l.b.v, s.t - s.l.t1);
    pulse(s.l.a.v, s.t - (s.i ? legs[s.i - 1].t1 : s.l.t0));
  }

  function drawVehicle(s) {
    if (s.t < s.l.t0 || s.t >= s.l.t1) return;
    const at = along(s.l, s.gone);
    let size = window.VehicleModels.SIZE[s.l.vehicle];
    if (s.l.view) {
      const p0 = G.project(s.l.a.v), p1 = G.project(s.l.b.v);
      size = Math.min(size, Math.max(46, Math.hypot(p0.x - p1.x, p0.y - p1.y) * 0.5)); // chặng ngắn thì xe teo lại, không là cái xe đè bẹp cả quận
    }
    size *= ease(ramp(s.gone, 0, 0.1)) * ease(ramp(1 - s.gone, 0, 0.07));
    if (size < 2) return;
    const roll = s.l.vehicle === 'plane' ? 0.22 * Math.sin(s.gone * Math.PI * 2) : 0; // phi công thích thể hiện
    ctx.drawImage(G.drawVehicle({ type: s.l.vehicle, pos: at.pos, fwd: at.fwd, size, roll }), 0, 0);
  }

  // 0 là lọt ra ngoài, 1 là ngồi ngay ngắn trong khung
  function inside(p) {
    if (p.hidden) return 0;
    return ramp(p.x, -30, 30) * ramp(W + 30 - p.x, 0, 60) * ramp(p.y, 10, 60) * ramp(H + 10 - p.y, 0, 60);
  }

  function drawEastSea(s) {
    if (!s.showSea || s.t < tStart) return;
    const fade = ramp(1.5 - s.cam.d, 0, 0.35) * (1 - ramp(s.out, 0, 0.3));
    ISLANDS.forEach(is => {
      const p = G.project(G.vec(is.at[0], is.at[1]));
      pill(p.x, p.y, 'VN', is.full, 0, inside(p) * fade, 20);
    });
    const sea = G.project(G.vec(112.6, 14));
    ctx.save();
    ctx.globalAlpha = inside(sea) * fade * 0.9;
    ctx.font = `700 22px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,.6)';
    ctx.shadowBlur = 5;
    ctx.fillText(window.t('east_sea'), sea.x, sea.y);
    ctx.restore();
  }

  function drawPlaceLabels(s) {
    const { t, l, out, gone } = s;
    if (t < tStart) return;

    if (out > 0 && info.local) { // cái kết nội thành: điểm danh hết, đừng hòng trốn
      const most = id => Math.max(...stops.filter(q => q.id === id).map(q => q.visit));
      info.places.forEach(p => {
        const q = G.project(p.v);
        pill(q.x, q.y - 34, p.code, p.name, p.id === stops[0].id ? 0 : most(p.id), ramp(out, 0.2, 0.6), 21);
      });
      return;
    }
    if (out >= 0.4 || l.quick) return;

    const A = G.project(l.a.v), B = G.project(l.b.v);
    const GAP = 36, SIZE = 24;
    // Đứa nào đứng thấp thì đeo bảng tên phía dưới, khỏi che đường người ta đi
    const tilt = clamp((A.y - B.y) / 90, -1, 1);
    const settled = l.view ? 1 : ramp(gone, 0, 0.12) * ramp(1 - gone, 0, 0.12);
    const side = low => -GAP + 2 * GAP * ease(Math.max(0, low) * settled);
    const visits = p => p.id === stops[0].id && p.name ? 0 : p.visit;

    let showA = l.view ? 1 - (s.near ? 0 : ramp(gone, 0.75, 0.95)) : 1 - ramp(gone, 0.3, 0.5);
    if (t > l.t1) showA *= 1 - ramp(t, l.t1, lerp(l.t1, l.t2, 0.5));
    pill(A.x, A.y + side(tilt), l.a.code, l.a.name, visits(l.a), inside(A) * showA, SIZE);

    const notYet = t < l.t1 && l.b.name && !l.b.count && visits(l.b) ? 1 : 0; // chưa tới nơi thì chưa tính, đừng có khai khống
    const showB = (l.view ? ramp(gone, 0.02, 0.2) : ramp(gone, 0.62, 0.8)) * (1 - ramp(out, 0.1, 0.4));
    pill(B.x, B.y + side(-tilt), l.b.code, l.b.name, visits(l.b) - notYet, inside(B) * showB, SIZE);
  }

  // Tên nước kéo màn từ trái qua phải, đi rồi thì mờ dần, tình nghĩa vậy thôi
  function drawCountryTitle(s) {
    const { t, i, l, out } = s;
    let leg = l, open = 0, fade = 1;
    if (l.title && !l.quick) open = ramp(t, lerp(l.t0, l.t1, 0.62), l.t1 + 0.12);
    const prev = legs[i - 1];
    if (!open && prev && prev.title && !prev.quick) {
      leg = prev;
      open = 1;
      fade = 1 - ramp(t, l.t0, l.t0 + 0.22);
    }
    if (!open || !fade || out >= 0.3 || !leg.b.code) return;

    const name = countryName(leg.b.code), y = H * 0.714;
    ctx.save();
    ctx.font = `600 45px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const flagW = 51, gap = 15, w = flagW + gap + ctx.measureText(name).width, x = (W - w) / 2;
    ctx.beginPath();
    ctx.rect(x - 4, y - 60, (w + 12) * open, 120);
    ctx.clip();
    ctx.globalAlpha = fade * (1 - ramp(out, 0, 0.3));
    ctx.shadowColor = 'rgba(0,0,0,.45)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;
    flag(leg.b.code, x, y, flagW);
    ctx.fillStyle = '#fff';
    ctx.fillText(name, x + flagW + gap, y + 2);
    ctx.restore();
  }

  // Chặng bình thường ghi "+120 km". Chặng lướt nhanh thì cộng dồn, nhìn như đồng hồ xe ôm
  function drawKm(s) {
    const { t, l, out } = s;
    if (t < tStart || out >= 0.25) return;
    const fade = 1 - ramp(out, 0, 0.25);
    const say = km => (km < 10 ? Math.round(km * 10) / 10 : Math.round(km)).toLocaleString(locale()) + ' km';
    if (l.quick) END.text(ctx, say(l.sumKm - l.km * (1 - s.gone)), H * 0.123, 44, '#ecca5a', fade);
    else END.text(ctx, '+' + say(l.km), H * 0.123, 44, '#ecca5a', ramp(t, l.t0, l.t0 + 0.08) * fade, END.pop(t - l.t0));

    const month = cfg.extras && (t < l.t1 ? l.a : l.b).month;
    END.text(ctx, month ? window.t('month_label', { n: month }) : window.t('branding'),
      H * 0.161, month ? 26 : 19, '#fff', 0.9 * fade, 1, 700);
  }

  function drawImageryCredit(s) {
    ctx.save();
    ctx.font = `500 14px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    ctx.shadowColor = 'rgba(0,0,0,.5)';
    ctx.shadowBlur = 3;
    ctx.fillText(window.t(G.usesEsri(s.cam.d) ? 'credit_esri' : 'credit_nasa'), W / 2, s.out > 0 ? H * 0.986 : H * 0.785);
    ctx.restore();
  }

  // Đóng dấu cái cộp thì khung hình cũng phải giật mình
  function shake(px) {
    if (px) ctx.drawImage(cfg.canvas, px, -px * 0.7);
  }

  function drawFrame(t) {
    t = clamp(t, 0, total);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if (t < tStart && media.length) { drawIntro(t); drawSiteLink(); return; }

    const i = legAt(t), l = legs[i];
    const cam = cameraAt(t);
    const out = (t - tEnd) * endRate;          // giây tính từ lúc vô cái kết, âm là còn đang mải chơi
    const s = {
      t, i, l, cam, out,
      gone: ease(ramp(t, l.t0, l.t1)),         // đi được mấy phần đường rồi, "sắp tới rồi" đó
      near: l.a.code === l.b.code,
      showSea: cam.d > 0.16 && out < 0.35
    };

    styleRoutes(s);
    G.setCamera(cam);
    END.updateTrail(out, info);
    ctx.drawImage(G.drawGround(cam, litCountries(s)), 0, 0);
    drawDots(s);
    drawVehicle(s);
    drawEastSea(s);
    drawPlaceLabels(s);
    drawCountryTitle(s);
    drawKm(s);
    if (out > 0) { END.draw(ctx, out, info); shake(END.shake(out, info)); }
    if (t < tStart) drawPlainTitle(t);
    drawImageryCredit(s);
    drawSiteLink();
  }
  // Thứ tự ở trên là thứ tự đè lên nhau. Đổi chỗ hai dòng là máy bay chui xuống dưới lòng đất.

  /* ========== API, quầy giao dịch với bên ngoài ========== */

  let controller = null;

  function stop() {
    if (controller) controller.dead = true;
    controller = null;
    (media || []).forEach(m => { if (m.video) m.el.pause(); });
  }

  window.AnimationEngine = {
    prepare: function (config, onProgress) { stop(); return prepare(config, onProgress); },
    play: function () {
      stop();
      if (!track) return; // chưa dựng xong mà đòi xem, từ từ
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
    // sec = 0: tự động. Gọi trước hay sau khi dựng đều được, dễ tính lắm
    setDuration: function (sec) { target = sec; if (track) { schedule(); buildTrack(); } },
    // { moto: 1, car: 4, plane: 8 }: số càng lớn thì đi càng lề mề
    setPace: function (next) { pace = Object.assign({}, pace, next); if (track) { schedule(); buildTrack(); } },
    getPace: function () { return Object.assign({}, pace); },
    getDuration: function () { return total; },
    // Vẽ khung hình tại giây t lúc xuất. Chờ đủ ảnh vệ tinh mới vẽ, thiếu người không khai tiệc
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
    debug: function () { return { total, tStart, tEnd, legs, cameraAt }; } // cho người tò mò gõ trong console
  };
})();
