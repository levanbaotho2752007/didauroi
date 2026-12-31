// App Controller — nối tất cả module lại, xử lý tương tác người dùng
;(function () {
  'use strict';

  var state = {
    mode: 'dixa',
    home: null,            // { name, lat, lng }
    locations: [],         // [{ name, lat, lng }]
    introMediaFiles: [],   // File objects
    animController: null
  };

  // Cache cho autocomplete: input → { lat, lng }
  var pendingGeocode = {};
  var debounceTimers = {};
  // Touch drag state cho mobile reorder
  var touchDragFrom = null;
  var touchDragTo = null;

  /* ========== Helpers ========== */

  function $(id) { return document.getElementById(id); }
  var t = function (k, p) { return window.t ? window.t(k, p) : k; };

  // Nominatim cho phép tối đa 1 request/giây
  var lastNominatimCall = 0;
  function nominatimFetch(query) {
    var now = Date.now();
    var wait = Math.max(0, 1000 - (now - lastNominatimCall));
    return new Promise(function (resolve) {
      setTimeout(function () {
        lastNominatimCall = Date.now();
        fetch('https://nominatim.openstreetmap.org/search?format=json&q='
          + encodeURIComponent(query) + '&limit=5')
          .then(function (r) { return r.json(); })
          .then(resolve)
          .catch(function () { resolve([]); });
      }, wait);
    });
  }

  /* ========== Chuyển chế độ ========== */

  function setMode(mode) {
    state.mode = mode;
    $('btn-dixa').classList.toggle('active', mode === 'dixa');
    $('btn-noithanh').classList.toggle('active', mode === 'noithanh');
  }

  /* ========== Chuyển màn hình ========== */

  function showScreen(id) {
    document.querySelectorAll('.screen').forEach(function (el) {
      el.classList.toggle('active', el.id === id);
    });
  }

  /* ========== Autocomplete ========== */

  function setupAutocomplete(inputId, suggestionsId, onSelect) {
    var input = $(inputId);
    var dropdown = $(suggestionsId);
    if (!input || !dropdown) return;

    input.addEventListener('input', function () {
      var q = input.value.trim();
      clearTimeout(debounceTimers[inputId]);
      if (q.length < 2) { dropdown.innerHTML = ''; return; }

      debounceTimers[inputId] = setTimeout(function () {
        nominatimFetch(q).then(function (results) {
          dropdown.innerHTML = '';
          results.forEach(function (r) {
            var div = document.createElement('div');
            div.className = 'suggestion-item';
            div.textContent = r.display_name;
            div.addEventListener('mousedown', function (e) {
              e.preventDefault(); // giữ focus, tránh blur đóng dropdown trước
              input.value = r.display_name.split(',')[0].trim();
              onSelect({
                name: r.display_name.split(',')[0].trim(),
                lat: parseFloat(r.lat),
                lng: parseFloat(r.lon)
              });
              dropdown.innerHTML = '';
            });
            dropdown.appendChild(div);
          });
        });
      }, 300);
    });

    // Đóng dropdown khi blur (delay nhỏ cho click kịp fire)
    input.addEventListener('blur', function () {
      setTimeout(function () { dropdown.innerHTML = ''; }, 200);
    });
  }

  /* ========== Danh sách địa điểm ========== */

  function renderLocationList() {
    var list = $('locations-list');
    if (!list) return;
    list.innerHTML = '';

    state.locations.forEach(function (loc, idx) {
      var div = document.createElement('div');
      div.className = 'location-item';
      div.draggable = true;
      div.dataset.idx = idx;

      div.innerHTML = '<span class="grip"></span>'
        + '<span class="location-name"></span>'
        + '<button class="delete-btn" type="button">\u2715</button>';

      // Tên lấy từ file JSON của người dùng nên gán bằng textContent, không chèn vào HTML
      div.querySelector('.location-name').textContent = loc.name || t('unnamed') + ' (' + loc.lat.toFixed(3) + ', ' + loc.lng.toFixed(3) + ')';

      // Xóa
      div.querySelector('.delete-btn').addEventListener('click', function () {
        state.locations.splice(idx, 1);
        renderLocationList();
      });

      // Drag & drop reorder (desktop)
      div.addEventListener('dragstart', function (e) {
        e.dataTransfer.setData('text/plain', idx);
        div.classList.add('dragging');
      });
      div.addEventListener('dragend', function () {
        div.classList.remove('dragging');
      });
      div.addEventListener('dragover', function (e) { e.preventDefault(); });
      div.addEventListener('drop', function (e) {
        e.preventDefault();
        var fromIdx = parseInt(e.dataTransfer.getData('text/plain'));
        var toIdx = idx;
        if (fromIdx === toIdx) return;
        var item = state.locations.splice(fromIdx, 1)[0];
        state.locations.splice(toIdx, 0, item);
        renderLocationList();
      });

      // Touch drag reorder (mobile — HTML5 drag không hoạt động trên touch)
      var grip = div.querySelector('.grip');
      grip.addEventListener('touchstart', function (e) {
        e.preventDefault();
        touchDragFrom = idx;
        div.classList.add('dragging');
      }, { passive: false });
      grip.addEventListener('touchmove', function (e) {
        e.preventDefault();
        var touch = e.touches[0];
        var el = document.elementFromPoint(touch.clientX, touch.clientY);
        var target = el ? el.closest('.location-item') : null;
        if (target && target.dataset.idx !== undefined) {
          touchDragTo = parseInt(target.dataset.idx);
        }
      }, { passive: false });
      grip.addEventListener('touchend', function () {
        div.classList.remove('dragging');
        if (touchDragFrom !== null && touchDragTo !== null && touchDragFrom !== touchDragTo) {
          var item = state.locations.splice(touchDragFrom, 1)[0];
          state.locations.splice(touchDragTo, 0, item);
          renderLocationList();
        }
        touchDragFrom = null;
        touchDragTo = null;
      });

      list.appendChild(div);
    });
  }

  /* ========== Thêm địa điểm ========== */

  // Lưu tạm kết quả geocode từ autocomplete
  var addLocationPending = null;

  function addLocationFromInput() {
    var input = $('add-location-input');
    var name = input.value.trim();
    if (!name) return;

    if (addLocationPending && addLocationPending.name === name) {
      // Đã geocode qua autocomplete
      state.locations.push(addLocationPending);
      addLocationPending = null;
      input.value = '';
      renderLocationList();
      return;
    }

    // Geocode thủ công
    nominatimFetch(name).then(function (results) {
      if (!results.length) { alert(t('err_geocode_fail')); return; }
      var r = results[0];
      state.locations.push({
        name: r.display_name.split(',')[0].trim(),
        lat: parseFloat(r.lat),
        lng: parseFloat(r.lon)
      });
      input.value = '';
      renderLocationList();
    });
  }

  /* ========== Media upload ========== */

  function handleMediaUpload(event) {
    var files = Array.from(event.target.files || []).slice(0, 3);
    state.introMediaFiles = files;

    var preview = $('media-preview');
    if (!preview) return;
    preview.innerHTML = '';

    files.forEach(function (file) {
      var el;
      if (file.type.startsWith('video/')) {
        el = document.createElement('video');
        el.muted = true;
        el.controls = true;
      } else {
        el = document.createElement('img');
      }
      el.src = URL.createObjectURL(file);
      el.className = 'media-thumb';
      preview.appendChild(el);
    });
  }

  /* ========== Import từ Google Maps JSON ========== */

  window.onLocationsImported = function (locations) {
    state.locations = state.locations.concat(locations);
    renderLocationList();
  };

  /* ========== Transport Picker ========== */

  // Tính khoảng cách Haversine giữa 2 điểm (km)
  function haversineDist(lat1, lng1, lat2, lng2) {
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLng = (lng2 - lng1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
        * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // Tự chọn vehicle mặc định dựa vào khoảng cách
  function autoVehicle(distKm) {
    if (distKm > 500) return 'plane';
    return distKm > 100 ? 'car' : 'moto';
  }

  // Lập lộ trình: xuất phát từ nhà, và (nếu bật) quay về nhà giữa các chuyến.
  // Nơi kế tiếp gần nơi đang đứng hơn là gần nhà → coi như cùng một chuyến, đi thẳng.
  function buildItinerary() {
    var home = state.home, out = [home], back = $('return-home').checked;
    var d = function (a, b) { return haversineDist(a.lat, a.lng, b.lat, b.lng); };
    state.locations.forEach(function (loc) {
      if (d(loc, home) < 0.3) return; // điểm trùng với nhà trong file JSON
      var cur = out[out.length - 1];
      if (back && d(cur, home) > 1 && d(loc, home) > 1 && d(cur, loc) >= Math.min(d(cur, home), d(loc, home))) out.push(home);
      out.push(loc);
    });
    if (back && d(out[out.length - 1], home) > 1) out.push(home);
    return out;
  }

  // Đường bộ: lấy đường đi thật từ OSRM; lỗi mạng hoặc phải qua biển thì engine tự vẽ đường cong
  async function fetchRoad(a, b) {
    try {
      var r = await fetch('https://router.project-osrm.org/route/v1/driving/' + a.lng + ',' + a.lat + ';' + b.lng + ',' + b.lat + '?geometries=geojson&overview=full', { signal: AbortSignal.timeout(9000) });
      var route = (await r.json()).routes[0];
      return { coords: route.geometry.coordinates, km: route.distance / 1000 };
    } catch (e) {
      console.warn('OSRM lỗi, dùng đường cong', e);
      return null;
    }
  }

  // Hiện bảng chọn phương tiện cho mỗi chặng
  function showTransportPicker(allLocations) {
    return new Promise(function (resolve) {
      var overlay = document.createElement('div');
      overlay.id = 'transport-picker-overlay';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto';

      var panel = document.createElement('div');
      panel.style.cssText = 'background:#1a1a2e;border-radius:16px;padding:20px;max-width:420px;width:100%;max-height:85vh;overflow-y:auto;color:#fff';

      var title = document.createElement('h3');
      title.textContent = t('transport_title') || 'Chọn phương tiện mỗi chặng';
      title.style.cssText = 'margin:0 0 16px;font-size:18px;text-align:center';
      panel.appendChild(title);

      var ICONS = {
        plane: '✈️', moto: '🏍️', car: '🚗', bicycle: '🚲', train: '🚂', boat: '⛵'
      };
      var LABELS = {
        plane: 'Máy bay', moto: 'Xe máy', car: 'Ô tô', bicycle: 'Xe đạp', train: 'Tàu hỏa', boat: 'Thuyền'
      };
      var TYPES = ['plane', 'car', 'moto', 'bicycle', 'train', 'boat'];

      var segments = [];
      for (var i = 0; i < allLocations.length - 1; i++) {
        var from = allLocations[i];
        var to = allLocations[i + 1];
        var dist = haversineDist(from.lat, from.lng, to.lat, to.lng);
        segments.push({ from: from.name, to: to.name, dist: dist, vehicle: autoVehicle(dist) });
      }

      // Render từng chặng
      segments.forEach(function (seg, idx) {
        var row = document.createElement('div');
        row.style.cssText = 'margin-bottom:12px;padding:10px;background:rgba(255,255,255,.08);border-radius:10px';

        var label = document.createElement('div');
        label.style.cssText = 'font-size:13px;margin-bottom:8px;color:#ccc';
        label.textContent = (seg.from || t('unnamed')) + ' → ' + (seg.to || t('unnamed')) + ' (' + Math.round(seg.dist) + 'km)';
        row.appendChild(label);

        var btns = document.createElement('div');
        btns.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';

        TYPES.forEach(function (type) {
          var b = document.createElement('button');
          b.type = 'button';
          b.textContent = ICONS[type] + ' ' + LABELS[type];
          b.style.cssText = 'padding:6px 10px;border:2px solid transparent;border-radius:8px;background:rgba(255,255,255,.12);color:#fff;font-size:12px;cursor:pointer;transition:all .2s';
          if (seg.vehicle === type) {
            b.style.borderColor = '#4da6ff';
            b.style.background = 'rgba(77,166,255,.25)';
          }
          b.addEventListener('click', function () {
            seg.vehicle = type;
            // Update UI
            var allBtns = btns.querySelectorAll('button');
            for (var bi = 0; bi < allBtns.length; bi++) {
              allBtns[bi].style.borderColor = 'transparent';
              allBtns[bi].style.background = 'rgba(255,255,255,.12)';
            }
            b.style.borderColor = '#4da6ff';
            b.style.background = 'rgba(77,166,255,.25)';
          });
          btns.appendChild(b);
        });

        row.appendChild(btns);
        panel.appendChild(row);
      });

      // Nút xác nhận
      var confirmBtn = document.createElement('button');
      confirmBtn.textContent = t('transport_confirm') || 'Bắt đầu dựng video ▶';
      confirmBtn.style.cssText = 'display:block;width:100%;padding:14px;margin-top:16px;border:none;border-radius:12px;background:linear-gradient(135deg,#4da6ff,#7c3aed);color:#fff;font-size:16px;font-weight:700;cursor:pointer';
      confirmBtn.addEventListener('click', function () {
        var vehicleMap = {};
        segments.forEach(function (seg, idx) {
          vehicleMap[idx] = seg.vehicle;
        });
        document.body.removeChild(overlay);
        resolve(vehicleMap);
      });
      panel.appendChild(confirmBtn);

      overlay.appendChild(panel);
      document.body.appendChild(overlay);
    });
  }

  /* ========== Sinh video ========== */

  async function startGeneration() {
    if (!state.home) { alert(t('err_no_home')); return; }
    if (!state.locations.length) { alert(t('err_no_locations')); return; }

    var btn = $('btn-generate');
    var origText = btn ? btn.textContent : '';

    // Bộ đếm thời gian: hiển thị số giây đã trôi qua trên nút
    var elapsed = 0;
    var timer = setInterval(function () {
      elapsed++;
      if (btn) btn.textContent = t('status_elapsed').replace('{s}', elapsed);
    }, 1000);

    // Geocode các điểm chưa có tọa độ (phải xong trước khi tính khoảng cách từng chặng)
    var needGeocode = [state.home].concat(state.locations)
      .filter(function (loc) { return !loc.lat || !loc.lng; });

    if (needGeocode.length) {
      if (btn) btn.textContent = t('status_geocoding');
      for (var i = 0; i < needGeocode.length; i++) {
        var results = await nominatimFetch(needGeocode[i].name);
        if (results.length) {
          needGeocode[i].lat = parseFloat(results[0].lat);
          needGeocode[i].lng = parseFloat(results[0].lon);
        }
      }
    }

    clearInterval(timer);
    if (btn) btn.textContent = origText;

    var itinerary = buildItinerary();
    var vehicleMap = await showTransportPicker(itinerary);

    showScreen('preview-screen');
    setBusy(true);
    try {
      var km = 0, stops = itinerary.map(function (l, i) { return Object.assign({}, l, { vehicle: vehicleMap[i] || 'plane' }); });
      showProgress(0, t('status_routing'));
      var next = 0, loadLeg = async function () { // tối đa 3 yêu cầu cùng lúc cho nhẹ máy chủ OSRM
        while (next + 1 < stops.length) {
          var a = stops[next], b = stops[++next], onRoad = ['car', 'moto', 'bicycle'].indexOf(a.vehicle) >= 0;
          var road = onRoad ? await fetchRoad(a, b) : null;
          if (road) a.road = road.coords;
          a.km = road ? road.km : haversineDist(a.lat, a.lng, b.lat, b.lng);
        }
      };
      await Promise.all([loadLeg(), loadLeg(), loadLeg()]);
      stops.forEach(function (s) { km += s.km || 0; });
      await AnimationEngine.prepare({
        canvas: $('stage'),
        stops: stops,
        totalDistanceKm: km,
        mode: state.mode,
        routeColor: $('route-color').value,
        openingText: $('opening-text').value,
        closingText: $('closing-text').value,
        endBadge: document.querySelector('input[name="end-badge"]:checked').value,
        customEndText: $('custom-end-text').value,
        extras: $('show-extras').checked,
        year: $('year-input').value || 2026,
        introMedia: state.introMediaFiles
      }, function (p) { showProgress(p, t('status_loading_map')); });
      showProgress(null);
      updateDuration();
      AnimationEngine.play();
    } catch (e) {
      console.error(e);
      showProgress(0, '⚠ ' + (e.message || e));
      return;
    } finally {
      setBusy(false);
    }
  }

  function setBusy(busy) {
    $('btn-play').disabled = $('btn-export').disabled = busy;
  }

  // p = null: ẩn thanh tiến trình
  function showProgress(p, text) {
    $('export-progress').style.display = p === null ? 'none' : '';
    if (p === null) return;
    $('progress-fill').style.width = Math.round(p * 100) + '%';
    $('progress-text').textContent = text + (p ? ' ' + Math.round(p * 100) + '%' : '');
  }

  function updateDuration() {
    var d = AnimationEngine.debug();
    if (!d.legs) return; // chọn độ dài trước khi dựng
    $('video-duration').textContent = t('video_duration', { s: Math.round(d.total) })
      + (d.legs.length < d.all.length ? ' · ' + t('video_highlights', { n: d.legs.length, all: d.all.length }) : '');
  }

  function backToForm() {
    AnimationEngine.stop();
    showScreen('app-screen');
  }

  function playAnimation() { AnimationEngine.play(); }

  async function exportVideo() {
    setBusy(true);
    showProgress(0, t('export_processing'));
    try {
      var blob = await VideoExport.export($('stage'), function (p, left) {
        showProgress(p, t('export_eta', { s: left }));
      });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'di-dau-roi-' + ($('year-input').value || 2026) + (blob.type === 'video/webm' ? '.webm' : '.mp4');
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
      showProgress(1, t('export_done'));
    } catch (e) {
      console.error(e);
      showProgress(0, '⚠ ' + (e.message || e));
    } finally {
      setBusy(false);
    }
  }

  /* ========== Dữ liệu mẫu ========== */

  function loadSample() {
    // Lộ trình rút gọn của video mẫu
    state.home = { name: 'Hà Nội', lat: 21.0285, lng: 105.8542 };
    state.locations = [
      { name: 'Las Vegas', lat: 36.17, lng: -115.14 },
      { name: 'TP. Hồ Chí Minh', lat: 10.8231, lng: 106.6297 },
      { name: 'Thượng Hải', lat: 31.23, lng: 121.47 },
      { name: 'Melbourne', lat: -37.81, lng: 144.96 },
      { name: 'TP. Hồ Chí Minh', lat: 10.8231, lng: 106.6297 },
      { name: 'Kuala Lumpur', lat: 3.139, lng: 101.687 },
      { name: 'Thành Đô', lat: 30.57, lng: 104.07 },
      { name: 'Cửu Trại Câu', lat: 33.26, lng: 103.92 },
      { name: 'Paris', lat: 48.857, lng: 2.352 },
      { name: 'Brussels', lat: 50.85, lng: 4.352 },
      { name: 'Amsterdam', lat: 52.37, lng: 4.895 },
      { name: 'Huế', lat: 16.46, lng: 107.59 }
    ];
    $('home-input').value = state.home.name;
    renderLocationList();
  }

  /* ========== Fix branding emoji bị mất khi đổi ngôn ngữ ========== */

  var origSetLang = window.setLang;
  window.setLang = function (lang) {
    origSetLang(lang);
    var branding = $('branding');
    if (branding) branding.textContent = '\uD83D\uDDFA\uFE0F ' + branding.textContent;
  };

  /* ========== Khởi tạo autocomplete ========== */

  setupAutocomplete('home-input', 'home-suggestions', function (loc) {
    state.home = loc;
  });

  setupAutocomplete('add-location-input', 'add-suggestions', function (loc) {
    addLocationPending = loc;
  });

  // Enter để thêm địa điểm nhanh
  var addInput = $('add-location-input');
  if (addInput) {
    addInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addLocationFromInput(); }
    });
  }

  // Đóng dropdown khi click bên ngoài
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.autocomplete')) {
      document.querySelectorAll('.suggestions-dropdown').forEach(function (d) {
        d.innerHTML = '';
      });
    }
  });

  /* ========== Thời lượng clip ========== */

  // sec = 0: để tool tự tính theo số chặng
  function setClipDuration(sec) {
    sec = sec ? Math.max(8, Math.min(180, sec)) : 0;
    document.querySelectorAll('.speed-btn').forEach(function (b) { b.classList.toggle('active', Number(b.dataset.sec) === sec); });
    var preset = document.querySelector('.speed-btn.active');
    $('custom-sec').value = preset ? '' : sec;
    AnimationEngine.setDuration(sec);
    if ($('btn-play').disabled) return; // chưa dựng xong: áp dụng khi dựng
    showProgress(null); // ẩn dòng "Xong!" của lần xuất trước vì độ dài đã đổi
    updateDuration();
    AnimationEngine.play();
  }

  /* ========== Export lên window ========== */

  window.setMode = setMode;
  window.backToForm = backToForm;
  window.showScreen = showScreen;
  window.addLocationFromInput = addLocationFromInput;
  window.handleMediaUpload = handleMediaUpload;
  window.startGeneration = startGeneration;
  window.playAnimation = playAnimation;
  window.exportVideo = exportVideo;
  window.loadSample = loadSample;
  window.setClipDuration = setClipDuration;
})();
