/**
 * AnimationEngine — điều phối toàn bộ animation cho video "Đi Đâu Rồi?"
 * Vanilla JS, IIFE, không build tools.
 */
;(function () {
  'use strict';

  // --- Easing ---
  var easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };
  var easeInOut = function (t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };

  // --- Formatter cho distance ---
  var distFmt = (typeof Intl !== 'undefined' && Intl.NumberFormat)
    ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })
    : { format: function (n) { return Math.round(n).toLocaleString(); } };

  // --- DOM helpers ---
  function $(id) { return document.getElementById(id); }

  function setOpacity(el, v) { if (el) el.style.opacity = v; }
  function setDisplay(el, v) { if (el) el.style.display = v; }
  function setTransform(el, v) { if (el) el.style.transform = v; }

  // --- State ---
  var config = null;      // AnimationConfig
  var timeline = [];      // [{start, end, update(progress)}]
  var totalDuration = 0;
  var labelEls = [];      // DOM elements cho location labels
  var mediaUrls = [];     // object URLs cho intro media

  // --- Tính duration ---
  function calcDuration(cfg) {
    var introMediaDur = cfg.introMedia ? cfg.introMedia.length * 1 : 0;
    var openingDur = 3; // phase 1
    var mapIntroDur = 2; // phase 2
    var nLocs = cfg.locations ? cfg.locations.length : 0;
    // ~2s mỗi location, min 8s, max 30s
    var routeDur = Math.max(8, Math.min(30, nLocs * 2));
    var closingDur = 12; // orbit ring + stats ending
    return introMediaDur + openingDur + mapIntroDur + routeDur + closingDur;
  }

  // --- Tính khoảng cách tích lũy cho route segments ---
  function cumulativeDistances(coords) {
    var dists = [0];
    for (var i = 1; i < coords.length; i++) {
      var dx = coords[i][0] - coords[i - 1][0];
      var dy = coords[i][1] - coords[i - 1][1];
      dists.push(dists[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    return dists;
  }

  // --- Nội suy vị trí trên route theo progress (0–1) ---
  function interpolateRoute(coords, cumDists, progress) {
    if (!coords.length) return [0, 0];
    if (progress <= 0) return coords[0];
    if (progress >= 1) return coords[coords.length - 1];
    var totalLen = cumDists[cumDists.length - 1];
    var target = progress * totalLen;
    for (var i = 1; i < cumDists.length; i++) {
      if (cumDists[i] >= target) {
        var segLen = cumDists[i] - cumDists[i - 1];
        var t = segLen > 0 ? (target - cumDists[i - 1]) / segLen : 0;
        return [
          coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t,
          coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t
        ];
      }
    }
    return coords[coords.length - 1];
  }

  // --- Tìm location nào đã "đi qua" dựa vào progress ---
  function findPassedLocations(locations, coords, cumDists, progress) {
    if (!locations || !locations.length) return [];
    var passed = [];
    var totalLen = cumDists[cumDists.length - 1] || 1;
    var currentDist = progress * totalLen;

    for (var i = 0; i < locations.length; i++) {
      // Tìm điểm gần nhất trên route với location này
      var loc = locations[i];
      var bestIdx = 0;
      var bestD = Infinity;
      for (var j = 0; j < coords.length; j++) {
        var dx = coords[j][0] - loc.lng;
        var dy = coords[j][1] - loc.lat;
        var d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; bestIdx = j; }
      }
      if (cumDists[bestIdx] <= currentDist) {
        passed.push(i);
      }
    }
    return passed;
  }

  // --- Cập nhật vị trí tất cả labels đang hiển thị ---
  function repositionLabels() {
    if (!window.MapEngine || !window.MapEngine.project) return;
    for (var i = 0; i < labelEls.length; i++) {
      var el = labelEls[i];
      if (!el || !el._loc) continue;
      var pos = window.MapEngine.project(el._loc.lng, el._loc.lat);
      if (pos) {
        el.style.left = (pos.x * 100) + '%';
        el.style.top = (pos.y * 100) + '%';
      }
    }
  }

  // --- Cờ quốc gia dựa trên tọa độ (đơn giản, dùng bounding box) ---
  var COUNTRY_FLAGS = [
    { flag: '🇻🇳', lat: [8, 24], lng: [102, 110] },
    { flag: '🇹🇭', lat: [5, 21], lng: [97, 106] },
    { flag: '🇰🇭', lat: [10, 15], lng: [102, 108] },
    { flag: '🇱🇦', lat: [14, 23], lng: [100, 108] },
    { flag: '🇲🇲', lat: [9, 29], lng: [92, 102] },
    { flag: '🇲🇾', lat: [0, 8], lng: [99, 120] },
    { flag: '🇸🇬', lat: [1, 2], lng: [103, 104.1] },
    { flag: '🇮🇩', lat: [-11, 6], lng: [95, 141] },
    { flag: '🇵🇭', lat: [5, 21], lng: [116, 127] },
    { flag: '🇯🇵', lat: [24, 46], lng: [122, 154] },
    { flag: '🇰🇷', lat: [33, 39], lng: [124, 132] },
    { flag: '🇨🇳', lat: [18, 54], lng: [73, 135] },
    { flag: '🇹🇼', lat: [21, 26], lng: [119, 123] },
    { flag: '🇮🇳', lat: [6, 36], lng: [68, 98] },
    { flag: '🇦🇺', lat: [-44, -10], lng: [112, 154] },
    { flag: '🇺🇸', lat: [24, 50], lng: [-125, -66] },
    { flag: '🇬🇧', lat: [49, 61], lng: [-8, 2] },
    { flag: '🇫🇷', lat: [41, 51], lng: [-5, 10] },
    { flag: '🇩🇪', lat: [47, 55], lng: [5, 16] }
  ];

  function getCountryFlag(lat, lng) {
    for (var i = 0; i < COUNTRY_FLAGS.length; i++) {
      var c = COUNTRY_FLAGS[i];
      if (lat >= c.lat[0] && lat <= c.lat[1] && lng >= c.lng[0] && lng <= c.lng[1]) {
        return c.flag;
      }
    }
    return null; // fallback: ngôi sao
  }

  // --- Tạo label element với cờ quốc gia ---
  function createLabel(loc, index) {
    var el = document.createElement('div');
    el.className = 'location-label';

    // Icon: cờ quốc gia nếu có tọa độ, ngôi sao nếu không
    var flagSpan = document.createElement('span');
    flagSpan.className = 'label-flag';
    var flag = (loc.lat && loc.lng) ? getCountryFlag(loc.lat, loc.lng) : null;
    if (flag) {
      flagSpan.textContent = flag;
    } else {
      flagSpan.textContent = '★';
      flagSpan.classList.add('star');
    }
    el.appendChild(flagSpan);

    var nameSpan = document.createElement('span');
    nameSpan.textContent = loc.name || loc.label || '';
    el.appendChild(nameSpan);

    el.style.position = 'absolute';
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'none';
    el._loc = loc;
    el._index = index;
    var container = $('location-labels');
    if (container) container.appendChild(el);
    return el;
  }

  // --- Tính góc xoay vehicle theo hướng di chuyển ---
  function getRouteAngle(coords, cumDists, progress) {
    if (coords.length < 2) return 0;
    var totalLen = cumDists[cumDists.length - 1];
    var target = progress * totalLen;
    // Tìm 2 điểm xung quanh vị trí hiện tại
    for (var i = 1; i < cumDists.length; i++) {
      if (cumDists[i] >= target) {
        var dx = coords[i][0] - coords[i - 1][0]; // lng diff
        var dy = coords[i][1] - coords[i - 1][1]; // lat diff
        // atan2: 0 = đông, PI/2 = bắc; SVG mặc định hướng lên (bắc)
        // nên cần xoay sao cho mũi vehicle trỏ theo hướng di chuyển
        var angle = Math.atan2(dx, dy) * (180 / Math.PI);
        return angle; // độ, 0 = bắc, 90 = đông
      }
    }
    return 0;
  }

  // --- Danh sách tất cả vehicle types ---
  var VEHICLE_TYPES = ['plane', 'moto', 'car', 'bicycle', 'train', 'boat'];

  // --- Chọn vehicle phù hợp dựa trên khoảng cách (auto mode) ---
  // <30km: xe đạp, <100km: xe máy, 100-300km: ô tô, >300km: máy bay
  function selectVehicle(mode, segmentDistKm) {
    if (mode === 'dixa' && segmentDistKm > 300) return 'plane';
    if (segmentDistKm < 30) return 'bicycle';
    if (segmentDistKm < 100) return 'moto';
    return 'car';
  }

  function showVehicleType(type) {
    for (var i = 0; i < VEHICLE_TYPES.length; i++) {
      var id = 'vehicle-' + VEHICLE_TYPES[i];
      var el = $(id);
      if (!el) continue;
      var show = (id === 'vehicle-' + type);
      el.style.display = show ? 'block' : 'none';
      el.setAttribute('class', show ? 'active' : '');
    }
  }

  // --- Great-circle arc interpolation ---
  // Tạo N điểm trung gian trên đường great-circle giữa 2 điểm (curved arc trên globe)
  function greatCircleArc(lng1, lat1, lng2, lat2, numPoints) {
    numPoints = numPoints || 50;
    var toRad = Math.PI / 180;
    var toDeg = 180 / Math.PI;
    var phi1 = lat1 * toRad, lam1 = lng1 * toRad;
    var phi2 = lat2 * toRad, lam2 = lng2 * toRad;
    // Angular distance (Haversine formula)
    var dPhi = phi2 - phi1, dLam = lam2 - lam1;
    var a = Math.sin(dPhi / 2) * Math.sin(dPhi / 2)
      + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLam / 2) * Math.sin(dLam / 2);
    var d = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    if (d < 1e-10) return [[lng1, lat1], [lng2, lat2]]; // điểm trùng
    var points = [];
    for (var i = 0; i <= numPoints; i++) {
      var f = i / numPoints;
      var A = Math.sin((1 - f) * d) / Math.sin(d);
      var B = Math.sin(f * d) / Math.sin(d);
      var x = A * Math.cos(phi1) * Math.cos(lam1) + B * Math.cos(phi2) * Math.cos(lam2);
      var y = A * Math.cos(phi1) * Math.sin(lam1) + B * Math.cos(phi2) * Math.sin(lam2);
      var z = A * Math.sin(phi1) + B * Math.sin(phi2);
      var lat = Math.atan2(z, Math.sqrt(x * x + y * y)) * toDeg;
      var lng = Math.atan2(y, x) * toDeg;
      points.push([lng, lat]);
    }
    return points;
  }

  // --- Cleanup ---
  function cleanupMediaUrls() {
    for (var i = 0; i < mediaUrls.length; i++) {
      try { URL.revokeObjectURL(mediaUrls[i]); } catch (e) { /* bỏ qua */ }
    }
    mediaUrls = [];
  }

  // --- Build timeline ---
  function buildTimeline(cfg) {
    timeline = [];
    var t = 0; // cursor thời gian

    var introMediaCount = cfg.introMedia ? cfg.introMedia.length : 0;
    var introMediaDur = Math.min(introMediaCount, 3) * 1; // tối đa 3 media, 1s mỗi cái

    // Phase 1a: Intro media (nếu có)
    if (introMediaDur > 0) {
      (function () {
        var start = t;
        var end = t + introMediaDur;
        var count = Math.min(introMediaCount, 3);
        // Tạo object URLs
        cleanupMediaUrls();
        for (var i = 0; i < count; i++) {
          mediaUrls.push(URL.createObjectURL(cfg.introMedia[i]));
        }
        timeline.push({
          start: start, end: end,
          update: function (p) {
            var overlay = $('opening-overlay');
            if (!overlay) return;
            setDisplay(overlay, 'flex');
            setOpacity(overlay, 1);
            // Hiển thị media thứ mấy
            var idx = Math.min(Math.floor(p * count), count - 1);
            var file = cfg.introMedia[idx];
            var url = mediaUrls[idx];
            var isVideo = file && file.type && file.type.startsWith('video');
            if (isVideo) {
              overlay.innerHTML = '<video src="' + url + '" style="max-width:100%;max-height:100%" muted autoplay></video>';
            } else {
              overlay.innerHTML = '<img src="' + url + '" style="max-width:100%;max-height:100%;object-fit:cover" />';
            }
          }
        });
        t = end;
      })();
    }

    // Phase 1b: Opening text (3s — fade in 0.5s, hold, fade out 0.5s)
    (function () {
      var start = t;
      var end = t + 3;
      timeline.push({
        start: start, end: end,
        update: function (p) {
          var overlay = $('opening-overlay');
          if (!overlay) return;
          setDisplay(overlay, 'flex');
          // Fade in đầu, fade out cuối
          var opacity;
          if (p < 0.17) { // ~0.5s fade in
            opacity = easeInOut(p / 0.17);
          } else if (p > 0.83) { // ~0.5s fade out
            opacity = easeInOut((1 - p) / 0.17);
          } else {
            opacity = 1;
          }
          setOpacity(overlay, opacity);
          overlay.innerHTML = '<div style="font-size:6cqw;font-weight:700;text-align:center;color:#fff">'
            + (cfg.openingText || '') + '</div>';
        }
      });
      t = end;
    })();

    // Ẩn opening overlay sau phase 1
    var afterOpeningT = t;

    // Phase 2: Globe/Map intro (2s)
    (function () {
      var start = t;
      var end = t + 2;
      var ME = window.MapEngine;
      var firstLoc = cfg.locations && cfg.locations[0];
      var flyTriggered = false; // chỉ gọi flyTo MỘT LẦN — tránh restart animation liên tục
      timeline.push({
        start: start, end: end,
        update: function (p) {
          // Ẩn opening overlay
          var overlay = $('opening-overlay');
          if (overlay) { setOpacity(overlay, 0); setDisplay(overlay, 'none'); }

          if (!ME) return;
          if (cfg.mode === 'dixa') {
            if (p < 0.4) {
              if (ME.startGlobeSpin) ME.startGlobeSpin();
            } else {
              if (ME.stopGlobeSpin) ME.stopGlobeSpin();
              // Chỉ gọi flyTo 1 lần — gọi lặp sẽ restart animation liên tục
              if (!flyTriggered && firstLoc && ME.flyTo) {
                ME.flyTo(firstLoc.lng, firstLoc.lat, 8, { speed: 1.5 });
                flyTriggered = true;
              }
            }
          } else {
            if (!flyTriggered && p > 0.1 && firstLoc && ME.flyTo) {
              ME.flyTo(firstLoc.lng, firstLoc.lat, 13, { speed: 1.0 });
              flyTriggered = true;
            }
          }
        }
      });
      t = end;
    })();

    // Phase 3: Route drawing (dynamic)
    (function () {
      var nLocs = cfg.locations ? cfg.locations.length : 0;
      var routeDur = Math.max(8, Math.min(30, nLocs * 2));
      var start = t;
      var end = t + routeDur;
      var coords = cfg.routeCoords || [];
      var cumDists = cumulativeDistances(coords);
      var ME = window.MapEngine;
      var lastCameraTime = 0; // throttle camera flyTo
      var shownLabels = {}; // index → true
      var lastFadeProgress = 0; // track xem đã fade route ở segment nào

      // Tính segment boundaries — mỗi segment là route giữa 2 locations liên tiếp
      // Khi vehicle quay về gần starting location → fade đoạn cũ
      var segmentStarts = []; // progress value khi bắt đầu mỗi segment mới
      if (cfg.locations && cfg.locations.length > 1 && coords.length > 1) {
        var totalLen = cumDists[cumDists.length - 1] || 1;
        for (var si = 0; si < cfg.locations.length; si++) {
          var loc = cfg.locations[si];
          var bestIdx = 0, bestD = Infinity;
          for (var sj = 0; sj < coords.length; sj++) {
            var sdx = coords[sj][0] - loc.lng;
            var sdy = coords[sj][1] - loc.lat;
            var sd = sdx * sdx + sdy * sdy;
            if (sd < bestD) { bestD = sd; bestIdx = sj; }
          }
          segmentStarts.push(cumDists[bestIdx] / totalLen);
        }
      }

      // Flag: đã cancel flyTo từ Phase 2 chưa
      var cancelledPrevFly = false;

      timeline.push({
        start: start, end: end,
        update: function (p) {
          // CRITICAL: cancel bất kỳ flyTo nào đang chạy từ Phase 2
          // MapLibre flyTo có animation nội bộ — nếu không stop, easeTo sẽ bị ignore
          if (!cancelledPrevFly && ME && ME.getMap) {
            var m0 = ME.getMap();
            if (m0) { m0.stop(); }
            cancelledPrevFly = true;
          }

          var routeProgress = easeInOut(p);

          // Tính segment hiện tại (dùng cho vehicleMap + route fading)
          var currentSeg = 0;
          for (var cs = segmentStarts.length - 1; cs >= 0; cs--) {
            if (routeProgress >= segmentStarts[cs]) { currentSeg = cs; break; }
          }

          // Vẽ route
          if (ME && ME.drawRouteProgress) {
            ME.drawRouteProgress(coords, routeProgress, cfg.routeColor || '#fff');
          }

          // Chọn loại vehicle — ưu tiên vehicleMap từ transport picker
          var vType;
          if (cfg.vehicleMap && cfg.vehicleMap[currentSeg] !== undefined) {
            vType = cfg.vehicleMap[currentSeg];
          } else {
            var avgSegKm = (cfg.totalDistanceKm || 0) / Math.max(1, (cfg.locations || []).length - 1);
            vType = selectVehicle(cfg.mode, avgSegKm);
          }
          showVehicleType(vType);

          // Di chuyển vehicle theo route
          var pos = interpolateRoute(coords, cumDists, routeProgress);
          var vehicle = $('vehicle-icon');
          if (vehicle) {
            // Camera đã easeTo center tại pos → vehicle luôn ở giữa viewport
            vehicle.style.left = '50%';
            vehicle.style.top = '50%';
            // Camera bearing đã xoay map theo hướng di chuyển
            // → icon chỉ cần trỏ lên (screen-north = hướng travel)
            vehicle.style.rotate = '0deg';
            vehicle.style.display = 'block';
            vehicle.style.opacity = '1';
            vehicle.style.visibility = 'visible';
          }

          // Route fading — khi vehicle quay lại gần origin, fade đoạn cũ
          if (ME && ME.fadeCurrentRoute && segmentStarts.length > 1) {
            // currentSeg đã tính ở trên
            // Nếu vehicle đã qua location 0 lần 2+ (quay lại origin)
            // thì fade route trước segment hiện tại
            if (currentSeg > lastFadeProgress && currentSeg > 0) {
              var endIdx = Math.round(coords.length * segmentStarts[currentSeg]);
              var oldCoords = coords.slice(0, endIdx);
              ME.fadeCurrentRoute(oldCoords);
              lastFadeProgress = currentSeg;
            }
          }

          // Distance counter — format "+XXX km" giống video gốc
          var distEl = $('distance-counter');
          if (distEl) {
            var km = routeProgress * (cfg.totalDistanceKm || 0);
            distEl.textContent = '+' + distFmt.format(km) + ' km';
            setDisplay(distEl, 'block');
            setOpacity(distEl, 1);
          }

          // Branding — hiển thị trong phase 3
          var brandEl = $('branding');
          if (brandEl) setOpacity(brandEl, 1);

          // Tính locations đã đi qua (dùng cho month label + labels)
          var passed = findPassedLocations(cfg.locations, coords, cumDists, routeProgress);

          // Month label — hiện tháng dựa trên location đang đi qua
          var monthEl = $('month-label');
          if (monthEl && cfg.locations) {
            var monthText = '';
            if (passed.length > 0) {
              var lastPassedIdx = passed[passed.length - 1];
              var loc = cfg.locations[lastPassedIdx];
              if (loc && loc.month) {
                monthText = 'tháng ' + loc.month;
              } else if (loc && loc.date) {
                var d = new Date(loc.date);
                if (!isNaN(d.getTime())) {
                  monthText = 'tháng ' + (d.getMonth() + 1);
                }
              }
            }
            // Fallback: nếu không có month data, ước lượng dựa theo progress
            if (!monthText) {
              var estMonth = Math.floor(routeProgress * 11) + 1; // 1-12
              monthText = 'tháng ' + estMonth;
            }
            monthEl.textContent = monthText;
            setDisplay(monthEl, 'block');
            setOpacity(monthEl, 1);
          }

          // Camera follow — bám sát vehicle, xoay bearing theo hướng đường
          var currentTime = start + p * (end - start);
          // Zoom gần hơn: dixa=11, bình thường=13
          var cameraZoom = cfg.mode === 'dixa' ? 11 : 13;
          // Tính segment index hiện tại từ routeProgress (interpolateRoute ko trả về index)
          var segIdx = 0;
          var totalRouteLen = cumDists[cumDists.length - 1] || 1;
          var targetDist = routeProgress * totalRouteLen;
          for (var si = 1; si < cumDists.length; si++) {
            if (cumDists[si] >= targetDist) { segIdx = si; break; }
          }
          if (segIdx === 0) segIdx = cumDists.length - 1;
          // Tính bearing chính xác từ segment trước → segment hiện tại
          var bearing = 0;
          if (segIdx > 0) {
            var prevPt = coords[segIdx - 1];
            var dLng = (pos[0] - prevPt[0]) * Math.PI / 180;
            var lat1r = prevPt[1] * Math.PI / 180;
            var lat2r = pos[1] * Math.PI / 180;
            var yB = Math.sin(dLng) * Math.cos(lat2r);
            var xB = Math.cos(lat1r) * Math.sin(lat2r) - Math.sin(lat1r) * Math.cos(lat2r) * Math.cos(dLng);
            bearing = Math.atan2(yB, xB) * 180 / Math.PI;
          }
          // Throttle 0.08s + duration 250ms → camera bám rất sát và mượt
          if (ME && ME.getMap && currentTime - lastCameraTime > 0.08) {
            var m = ME.getMap();
            if (m) {
              m.easeTo({
                center: [pos[0], pos[1]],
                zoom: cameraZoom,
                bearing: bearing,
                pitch: 45,  // Nghiêng nhẹ giống video tham khảo
                duration: 250
              });
            }
            lastCameraTime = currentTime;
            repositionLabels();
          }

          // Hiển thị location labels khi route đi qua
          for (var i = 0; i < passed.length; i++) {
            var idx = passed[i];
            if (!shownLabels[idx] && labelEls[idx]) {
              shownLabels[idx] = true;
            }
          }
          // Cập nhật opacity cho labels
          for (var j = 0; j < labelEls.length; j++) {
            if (shownLabels[j]) {
              setOpacity(labelEls[j], 1);
              setTransform(labelEls[j], 'translateY(0)');
            }
          }
        }
      });
      t = end;
    })();

    // Phase 4: Ending — zoom out → vẽ đường thẳng từ home → tất cả điểm đến (~10s)
    // Matching video tham khảo: overview map, straight lines, destination dots, labels
    (function () {
      var closingDur = 10;
      var start = t;
      var end = t + closingDur;
      var ME = window.MapEngine;
      var EARTH_CIRC = 40075;
      var totalKm = cfg.totalDistanceKm || 0;
      var earthLaps = totalKm / EARTH_CIRC;
      var zoomOutDone = false;
      var linesDrawn = false;

      // Home = điểm đầu tiên
      var homeLoc = cfg.locations && cfg.locations[0] ? cfg.locations[0] : null;
      // Destinations = tất cả điểm còn lại (unique by name)
      var dests = [];
      var seenNames = {};
      if (cfg.locations) {
        for (var di = 1; di < cfg.locations.length; di++) {
          var dl = cfg.locations[di];
          if (!seenNames[dl.name]) {
            seenNames[dl.name] = true;
            dests.push(dl);
          }
        }
      }

      // Thu thập unique country flags
      var uniqueFlags = [];
      var seenFlags = {};
      if (cfg.locations) {
        for (var fi = 0; fi < cfg.locations.length; fi++) {
          var loc = cfg.locations[fi];
          var flag = getCountryFlag(loc.lat, loc.lng);
          if (flag && !seenFlags[flag]) {
            seenFlags[flag] = true;
            uniqueFlags.push(flag);
          }
        }
      }
      var nCountries = uniqueFlags.length || 1;

      timeline.push({
        start: start, end: end,
        update: function (p) {
          // Ẩn các overlay Phase 3
          setDisplay($('vehicle-icon'), 'none');
          setOpacity($('month-label'), 0);

          // --- Sub-phase A (0–0.25, ~2.5s): Zoom out + fade out counter ---
          if (p < 0.25) {
            var zoomP = easeInOut(p / 0.25);
            setOpacity($('distance-counter'), 1 - zoomP);
            setOpacity($('earth-laps'), 0);
            setOpacity($('stats-overlay'), 0);
            // Ẩn labels Phase 3
            for (var li = 0; li < labelEls.length; li++) {
              setOpacity(labelEls[li], 0);
            }
            // Zoom out để thấy overview — center ở khu vực châu Á
            if (!zoomOutDone && ME && ME.getMap) {
              var m = ME.getMap();
              if (m) {
                ME.clearRoute();
                ME.clearOrbitRing();
                var cLng = homeLoc ? homeLoc.lng : 108;
                var cLat = homeLoc ? homeLoc.lat : 16;
                m.flyTo({ center: [cLng, cLat], zoom: 3.5, speed: 0.5, curve: 1.2, duration: 2500 });
              }
              zoomOutDone = true;
            }
            return;
          }

          // Ẩn distance counter, earth-laps hoàn toàn
          setOpacity($('distance-counter'), 0);
          setOpacity($('earth-laps'), 0);
          for (var lj = 0; lj < labelEls.length; lj++) {
            setOpacity(labelEls[lj], 0);
          }

          // --- Sub-phase B (0.25–0.75, ~5s): Vẽ đường thẳng từ home → destinations ---
          if (p < 0.75) {
            var lineP = (p - 0.25) / 0.5; // 0→1

            // Vẽ straight lines trên map (GeoJSON)
            if (!linesDrawn && ME && ME.getMap && homeLoc) {
              var m2 = ME.getMap();
              if (m2) {
                // Source cho straight lines
                if (!m2.getSource('ending-lines')) {
                  m2.addSource('ending-lines', {
                    type: 'geojson',
                    data: { type: 'FeatureCollection', features: [] }
                  });
                  m2.addLayer({
                    id: 'ending-lines-layer',
                    type: 'line',
                    source: 'ending-lines',
                    paint: {
                      'line-color': '#4da6ff',
                      'line-width': 2,
                      'line-opacity': 0.8
                    }
                  });
                }
                // Source cho destination dots
                if (!m2.getSource('ending-dots')) {
                  m2.addSource('ending-dots', {
                    type: 'geojson',
                    data: { type: 'FeatureCollection', features: [] }
                  });
                  m2.addLayer({
                    id: 'ending-dots-layer',
                    type: 'circle',
                    source: 'ending-dots',
                    paint: {
                      'circle-radius': 4,
                      'circle-color': '#ffffff',
                      'circle-stroke-color': '#4da6ff',
                      'circle-stroke-width': 1.5
                    }
                  });
                  // Home dot lớn hơn
                  m2.addSource('ending-home', {
                    type: 'geojson',
                    data: {
                      type: 'Feature',
                      geometry: { type: 'Point', coordinates: [homeLoc.lng, homeLoc.lat] }
                    }
                  });
                  m2.addLayer({
                    id: 'ending-home-layer',
                    type: 'circle',
                    source: 'ending-home',
                    paint: {
                      'circle-radius': 6,
                      'circle-color': '#ff6b6b',
                      'circle-stroke-color': '#fff',
                      'circle-stroke-width': 2
                    }
                  });
                }
                linesDrawn = true;
              }
            }

            // Animate lines: hiện dần từng đường
            if (linesDrawn && ME && ME.getMap && homeLoc) {
              var m3 = ME.getMap();
              var lineSrc = m3 ? m3.getSource('ending-lines') : null;
              var dotSrc = m3 ? m3.getSource('ending-dots') : null;
              if (lineSrc && dotSrc) {
                // Số đường thẳng hiện tại (animated)
                var nShow = Math.ceil(lineP * dests.length);
                var features = [];
                var dotFeatures = [];
                for (var k = 0; k < nShow && k < dests.length; k++) {
                  // Great-circle arc thay vì đường thẳng — curved tự nhiên trên globe
                  var arcCoords = greatCircleArc(
                    homeLoc.lng, homeLoc.lat,
                    dests[k].lng, dests[k].lat,
                    60  // 60 điểm trung gian cho đường cong mượt
                  );
                  features.push({
                    type: 'Feature',
                    geometry: {
                      type: 'LineString',
                      coordinates: arcCoords
                    }
                  });
                  dotFeatures.push({
                    type: 'Feature',
                    geometry: { type: 'Point', coordinates: [dests[k].lng, dests[k].lat] }
                  });
                }
                lineSrc.setData({ type: 'FeatureCollection', features: features });
                dotSrc.setData({ type: 'FeatureCollection', features: dotFeatures });
              }
            }

            // Hiện máy bay lớn ở giữa
            var vehicle = $('vehicle-icon');
            if (vehicle) {
              vehicle.style.left = '50%';
              vehicle.style.top = '45%';
              vehicle.style.rotate = '0deg';
              setDisplay(vehicle, 'block');
              showVehicleType('plane');
            }

            // Hiện distance counter với total km
            var distEl = $('distance-counter');
            if (distEl) {
              distEl.textContent = distFmt.format(totalKm) + ' km';
              setOpacity(distEl, 1);
            }

            // Ẩn stats overlay
            setOpacity($('stats-overlay'), 0);
            return;
          }

          // --- Sub-phase C (0.75–1, ~2.5s): Stats overlay fade in ---
          setDisplay($('vehicle-icon'), 'none');
          var statsP = (p - 0.75) / 0.25;
          var fadeStats = statsP < 0.4 ? easeInOut(statsP / 0.4) : 1;

          // Distance counter vẫn hiện
          var distEl2 = $('distance-counter');
          if (distEl2) {
            distEl2.textContent = distFmt.format(totalKm) + ' km';
            setOpacity(distEl2, 1);
          }

          // Earth-laps counter — hiện giá trị cuối
          var lapsEl = $('earth-laps');
          var lapsNumEl = $('earth-laps-number');
          if (lapsEl && lapsNumEl) {
            setDisplay(lapsEl, 'block');
            setOpacity(lapsEl, fadeStats);
            lapsNumEl.textContent = earthLaps.toFixed(2).replace('.', ',');
          }

          // Stats overlay fade in
          var statsOv = $('stats-overlay');
          if (statsOv) {
            setDisplay(statsOv, 'flex');
            setOpacity(statsOv, fadeStats);
            var nTrips = cfg.locations ? cfg.locations.length : 0;
            var statsDetailEl = $('stats-detail');
            var statsFlagsEl = $('stats-flags');
            var statsBadgeEl = $('stats-badge');
            var statsKmEl = $('stats-km');
            if (statsDetailEl) {
              statsDetailEl.textContent = nTrips + ' chuyến · ' + nCountries + ' quốc gia';
            }
            if (statsFlagsEl) {
              statsFlagsEl.textContent = uniqueFlags.join(' ');
            }
            var badge = cfg.endBadge || 'stats';
            if (statsBadgeEl) {
              var badgeText = '';
              if ((badge === 'custom' || badge === 'both') && cfg.customEndText) {
                badgeText = cfg.customEndText;
              } else if (badge === 'stats' || badge === 'both') {
                var homeCity = homeLoc ? homeLoc.name : '';
                if (homeCity) badgeText = 'Khách quen ' + homeCity;
              }
              if (badgeText) {
                statsBadgeEl.textContent = badgeText;
                setDisplay(statsBadgeEl, 'block');
              } else {
                setDisplay(statsBadgeEl, 'none');
              }
            }
            if (statsKmEl) setDisplay(statsKmEl, 'none');
          }

          // Branding + watermark
          var brandEnd = $('branding');
          if (brandEnd) setOpacity(brandEnd, fadeStats * 0.7);
          var watermarkEl = $('watermark');
          if (watermarkEl) {
            setDisplay(watermarkEl, 'block');
            setOpacity(watermarkEl, fadeStats * 0.5);
          }
        }
      });
      t = end;
    })();

    totalDuration = t;
  }

  // --- Render frame tại thời điểm t ---
  // Lỗi đầu tiên trong animation sẽ hiển thị lên màn hình (debug trên mobile)
  var firstError = null;

  function renderFrameAt(timeSec) {
    for (var i = 0; i < timeline.length; i++) {
      var seg = timeline[i];
      if (timeSec < seg.start || timeSec > seg.end) continue;
      var dur = seg.end - seg.start;
      var p = dur > 0 ? (timeSec - seg.start) / dur : 1;
      p = Math.max(0, Math.min(1, p));
      // Bọc try-catch: 1 lỗi trong 1 phase không được phép giết toàn bộ animation loop
      try {
        seg.update(p);
      } catch (err) {
        console.error('[AnimationEngine] Phase error:', err);
        if (!firstError) {
          firstError = err;
          // Hiển thị lỗi trên màn hình cho mobile debug
          var debugEl = document.getElementById('animation-debug');
          if (debugEl) debugEl.textContent = '⚠ ' + err.message;
        }
      }
    }
  }

  // --- Reset tất cả overlay ---
  function resetAll() {
    var ids = ['opening-overlay', 'closing-overlay', 'distance-counter', 'vehicle-icon',
                'earth-laps', 'stats-overlay', 'month-label', 'branding', 'watermark'];
    for (var i = 0; i < ids.length; i++) {
      var el = $(ids[i]);
      if (el) {
        setOpacity(el, 0);
        if (ids[i] !== 'branding') setDisplay(el, 'none');
        if (ids[i] === 'opening-overlay' || ids[i] === 'closing-overlay') {
          el.innerHTML = '';
        }
      }
    }
    // Reset stats overlay content
    var statsKm = $('stats-km');
    var statsDetail = $('stats-detail');
    var statsFlags = $('stats-flags');
    var statsBadge = $('stats-badge');
    if (statsKm) statsKm.textContent = '';
    if (statsDetail) statsDetail.textContent = '';
    if (statsFlags) statsFlags.textContent = '';
    if (statsBadge) statsBadge.textContent = '';
    // Reset earth-laps counter
    var lapsNum = $('earth-laps-number');
    if (lapsNum) lapsNum.textContent = '0,00';
    // Xóa orbit ring + ending layers trên map
    var ME = window.MapEngine;
    if (ME && ME.clearOrbitRing) ME.clearOrbitRing();
    // Xóa ending straight lines + dots nếu tồn tại
    if (ME && ME.getMap) {
      var m = ME.getMap();
      if (m) {
        try {
          if (m.getLayer('ending-lines-layer')) m.removeLayer('ending-lines-layer');
          if (m.getSource('ending-lines')) m.removeSource('ending-lines');
          if (m.getLayer('ending-dots-layer')) m.removeLayer('ending-dots-layer');
          if (m.getSource('ending-dots')) m.removeSource('ending-dots');
          if (m.getLayer('ending-home-layer')) m.removeLayer('ending-home-layer');
          if (m.getSource('ending-home')) m.removeSource('ending-home');
        } catch (e) { /* ignore */ }
      }
    }
    // Xóa labels
    var labelsContainer = $('location-labels');
    if (labelsContainer) labelsContainer.innerHTML = '';
    labelEls = [];
    cleanupMediaUrls();
  }

  // --- Tốc độ phát (1 = bình thường) ---
  var playbackSpeed = 1;

  // --- Public API ---
  window.AnimationEngine = {

    setSpeed: function (s) { playbackSpeed = Math.max(0.25, Math.min(4, s)); },
    getSpeed: function () { return playbackSpeed; },

    prepare: function (cfg) {
      config = cfg;
      resetAll();

      // Tạo label elements
      labelEls = [];
      if (cfg.locations) {
        for (var i = 0; i < cfg.locations.length; i++) {
          labelEls.push(createLabel(cfg.locations[i], i));
        }
      }
      buildTimeline(cfg);
    },

    play: function (onFrame) {
      var startTime = null;
      var paused = false;
      var stopped = false;
      var pausedAt = 0;
      var resolveComplete;
      var completePromise = new Promise(function (resolve) { resolveComplete = resolve; });

      function tick(timestamp) {
        if (stopped) return;
        if (paused) return;
        if (!startTime) startTime = timestamp;
        // Nhân playbackSpeed để tăng/giảm tốc độ phát
        var elapsed = (timestamp - startTime) / 1000 * playbackSpeed;
        if (elapsed > totalDuration) elapsed = totalDuration;

        renderFrameAt(elapsed);
        if (onFrame) onFrame(elapsed);

        if (elapsed >= totalDuration) {
          resolveComplete();
          return;
        }
        requestAnimationFrame(tick);
      }

      requestAnimationFrame(tick);

      return {
        pause: function () {
          if (!paused) {
            paused = true;
            pausedAt = performance.now();
          }
        },
        resume: function () {
          if (paused) {
            paused = false;
            // Bù thời gian pause (giữ nguyên vị trí animation)
            startTime += (performance.now() - pausedAt);
            requestAnimationFrame(tick);
          }
        },
        seek: function (timeSec) {
          startTime = performance.now() - timeSec * 1000;
          renderFrameAt(timeSec);
          if (onFrame) onFrame(timeSec);
        },
        stop: function () {
          stopped = true;
          resetAll();
        },
        onComplete: completePromise
      };
    },

    getDuration: function () {
      return totalDuration || (config ? calcDuration(config) : 0);
    },

    renderFrame: function (timeSec) {
      renderFrameAt(timeSec);
    },

    reset: function () {
      resetAll();
    }
  };
})();
