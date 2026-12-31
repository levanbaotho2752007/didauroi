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

  // --- Chọn vehicle phù hợp dựa trên khoảng cách ---
  function selectVehicle(mode, segmentDistKm) {
    // dixa + chặng > 200km → máy bay, còn lại → xe
    if (mode === 'dixa' && segmentDistKm > 200) return 'plane';
    return 'car';
  }

  function showVehicleType(type) {
    var plane = $('vehicle-plane');
    var car = $('vehicle-car');
    // SVG dùng setAttribute('class') vì svg.className là SVGAnimatedString
    if (plane) {
      plane.style.display = (type === 'plane') ? 'block' : 'none';
      plane.setAttribute('class', (type === 'plane') ? 'active' : '');
    }
    if (car) {
      car.style.display = (type === 'car') ? 'block' : 'none';
      car.setAttribute('class', (type === 'car') ? 'active' : '');
    }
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
      timeline.push({
        start: start, end: end,
        update: function (p) {
          // Ẩn opening overlay
          var overlay = $('opening-overlay');
          if (overlay) { setOpacity(overlay, 0); setDisplay(overlay, 'none'); }

          if (!ME) return;
          if (cfg.mode === 'dixa') {
            // Globe spin rồi fly to first location
            if (p < 0.4) {
              if (ME.startGlobeSpin) ME.startGlobeSpin();
            } else {
              if (ME.stopGlobeSpin) ME.stopGlobeSpin();
              // Fly thẳng tới zoom 8 (match Phase 3 camera zoom)
              if (firstLoc && ME.flyTo) {
                ME.flyTo(firstLoc.lng, firstLoc.lat, 8, { speed: 1.5 });
              }
            }
          } else {
            // noithanh: fly to first location ở zoom city
            if (p > 0.1 && firstLoc && ME.flyTo) {
              ME.flyTo(firstLoc.lng, firstLoc.lat, 13, { speed: 1.0 });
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

      timeline.push({
        start: start, end: end,
        update: function (p) {
          var routeProgress = easeInOut(p);

          // Vẽ route
          if (ME && ME.drawRouteProgress) {
            ME.drawRouteProgress(coords, routeProgress, cfg.routeColor || '#fff');
          }

          // Chọn loại vehicle trước khi hiển thị
          var avgSegKm = (cfg.totalDistanceKm || 0) / Math.max(1, (cfg.locations || []).length - 1);
          var vType = selectVehicle(cfg.mode, avgSegKm);
          showVehicleType(vType);

          // Di chuyển vehicle theo route
          var pos = interpolateRoute(coords, cumDists, routeProgress);
          var vehicle = $('vehicle-icon');
          if (vehicle) {
            // Camera đã easeTo center tại pos → vehicle luôn ở giữa viewport
            vehicle.style.left = '50%';
            vehicle.style.top = '50%';
            // Xoay theo hướng di chuyển
            var angle = getRouteAngle(coords, cumDists, routeProgress);
            vehicle.style.rotate = angle + 'deg';
            vehicle.style.display = 'block';
            vehicle.style.opacity = '1';
            vehicle.style.visibility = 'visible';
          }

          // Route fading — khi vehicle quay lại gần origin, fade đoạn cũ
          if (ME && ME.fadeCurrentRoute && segmentStarts.length > 1) {
            // Tìm segment hiện tại
            var currentSeg = 0;
            for (var fs = segmentStarts.length - 1; fs >= 0; fs--) {
              if (routeProgress >= segmentStarts[fs]) { currentSeg = fs; break; }
            }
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

          // Camera follow — bám sát vehicle bằng easeTo (mượt, nhanh hơn flyTo)
          var currentTime = start + p * (end - start);
          var cameraZoom = cfg.mode === 'dixa' ? 8 : 13;
          if (ME && ME.getMap && currentTime - lastCameraTime > 0.3) {
            var m = ME.getMap();
            if (m) {
              // easeTo: mượt + vehicle luôn nằm giữa viewport
              m.easeTo({ center: [pos[0], pos[1]], zoom: cameraZoom, duration: 600 });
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

    // Phase 4: Ending — zoom out → orbit ring → stats (~12s)
    (function () {
      var closingDur = 12;
      var start = t;
      var end = t + closingDur;
      var ME = window.MapEngine;
      var EARTH_CIRC = 40075; // km
      var totalKm = cfg.totalDistanceKm || 0;
      var earthLaps = totalKm / EARTH_CIRC;
      var zoomOutDone = false;
      var orbitStarted = false;

      // Thu thập unique country flags từ locations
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
          // Ẩn vehicle, branding, month label, labels
          setDisplay($('vehicle-icon'), 'none');
          setOpacity($('branding'), 0);
          setOpacity($('month-label'), 0);
          for (var li = 0; li < labelEls.length; li++) {
            setOpacity(labelEls[li], 0);
          }

          // --- Sub-phase A (0–0.17, ~2s): Zoom out về globe, ẩn counter, xóa route ---
          if (p < 0.17) {
            var zoomP = easeInOut(p / 0.17);
            // Fade out distance counter
            setOpacity($('distance-counter'), 1 - zoomP);
            // Zoom out
            if (!zoomOutDone && ME && ME.zoomToGlobe) {
              ME.clearRoute();
              ME.zoomToGlobe(50, 20, 2000);
              zoomOutDone = true;
            }
            // Ẩn earth-laps, stats
            setOpacity($('earth-laps'), 0);
            setOpacity($('stats-overlay'), 0);
            return;
          }

          // Ẩn distance counter hoàn toàn
          setOpacity($('distance-counter'), 0);

          // --- Sub-phase B (0.17–0.67, ~6s): Orbit ring + "vòng Trái Đất" counter ---
          if (p < 0.67) {
            var orbitP = (p - 0.17) / 0.5; // 0–1 trong sub-phase B

            // Vẽ orbit ring trên map
            if (ME && ME.drawOrbitRing) {
              ME.drawOrbitRing(orbitP * earthLaps, 15);
            }

            // Vehicle ở tip của orbit ring
            var vehicle = $('vehicle-icon');
            if (vehicle && ME && ME.getOrbitTip && ME.project) {
              var tip = ME.getOrbitTip(orbitP * earthLaps, 15);
              var px = ME.project(tip.lng, tip.lat);
              if (px) {
                vehicle.style.left = (px.x * 100) + '%';
                vehicle.style.top = (px.y * 100) + '%';
                // Hướng theo orbit (luôn bay về đông)
                vehicle.style.rotate = '90deg';
                setDisplay(vehicle, 'block');
                showVehicleType('plane');
              }
            }

            // Hiện distance counter ở trên — total km (không có dấu +)
            var distEl = $('distance-counter');
            if (distEl) {
              distEl.textContent = distFmt.format(totalKm) + ' km';
              setOpacity(distEl, 1);
            }

            // Animate earth-laps counter
            var lapsEl = $('earth-laps');
            var lapsNumEl = $('earth-laps-number');
            if (lapsEl && lapsNumEl) {
              setDisplay(lapsEl, 'block');
              setOpacity(lapsEl, 1);
              var currentLaps = orbitP * earthLaps;
              lapsNumEl.textContent = currentLaps.toFixed(2).replace('.', ',');
            }

            // Ẩn stats
            setOpacity($('stats-overlay'), 0);
            return;
          }

          // --- Sub-phase C (0.67–1, ~4s): Stats overlay ---
          // Giữ orbit ring, ẩn vehicle
          setDisplay($('vehicle-icon'), 'none');
          var statsP = (p - 0.67) / 0.33;
          var fadeStats = statsP < 0.3 ? easeInOut(statsP / 0.3) : 1;

          // Distance counter vẫn hiện ở trên
          var distEl2 = $('distance-counter');
          if (distEl2) {
            distEl2.textContent = distFmt.format(totalKm) + ' km';
            setOpacity(distEl2, 1);
          }

          // Earth-laps counter — giữ giá trị cuối
          var lapsEl2 = $('earth-laps');
          var lapsNumEl2 = $('earth-laps-number');
          if (lapsEl2 && lapsNumEl2) {
            setDisplay(lapsEl2, 'block');
            setOpacity(lapsEl2, 1);
            lapsNumEl2.textContent = earthLaps.toFixed(2).replace('.', ',');
          }

          // Stats overlay — fade in
          var statsOv = $('stats-overlay');
          if (statsOv) {
            setDisplay(statsOv, 'flex');
            setOpacity(statsOv, fadeStats);
            var nTrips = cfg.locations ? cfg.locations.length : 0;
            var statsKmEl = $('stats-km');
            var statsDetailEl = $('stats-detail');
            var statsFlagsEl = $('stats-flags');
            var statsBadgeEl = $('stats-badge');
            // Nội dung giống video gốc: "XX chuyến · X quốc gia"
            if (statsDetailEl) {
              statsDetailEl.textContent = nTrips + ' chuyến · ' + nCountries + ' quốc gia';
            }
            if (statsFlagsEl) {
              statsFlagsEl.textContent = uniqueFlags.join(' ');
            }
            // Badge text — "Khách quen [City]" hoặc custom text
            var badge = cfg.endBadge || 'stats';
            if (statsBadgeEl) {
              var badgeText = '';
              if ((badge === 'custom' || badge === 'both') && cfg.customEndText) {
                badgeText = cfg.customEndText;
              } else if (badge === 'stats' || badge === 'both') {
                // Auto: "Khách quen [home city]"
                var homeCity = cfg.locations && cfg.locations[0] ? cfg.locations[0].name : '';
                if (homeCity) badgeText = 'Khách quen ' + homeCity;
              }
              if (badgeText) {
                statsBadgeEl.textContent = badgeText;
                setDisplay(statsBadgeEl, 'block');
              } else {
                setDisplay(statsBadgeEl, 'none');
              }
            }
            // km ở stats overlay không cần (đã hiện ở distance-counter trên cùng)
            if (statsKmEl) setDisplay(statsKmEl, 'none');
          }

          // Branding cuối (nhỏ, ở dưới cùng)
          var brandEnd = $('branding');
          if (brandEnd) {
            setOpacity(brandEnd, fadeStats * 0.7);
          }
          // Watermark cuối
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
    // Xóa orbit ring trên map
    var ME = window.MapEngine;
    if (ME && ME.clearOrbitRing) ME.clearOrbitRing();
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
