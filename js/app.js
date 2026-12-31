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
        + '<span class="location-name">' + loc.name + '</span>'
        + '<button class="delete-btn" type="button">\u2715</button>';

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
    if (distKm > 300) return 'plane';
    if (distKm < 30) return 'bicycle';
    if (distKm < 100) return 'moto';
    return 'car';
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
        label.textContent = seg.from + ' → ' + seg.to + ' (' + Math.round(seg.dist) + 'km)';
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

    var allLocations = [state.home].concat(state.locations);

    // Hiện transport picker trước — user chọn phương tiện mỗi chặng
    var vehicleMap = await showTransportPicker(allLocations);

    var btn = $('btn-generate');
    var origText = btn ? btn.textContent : '';

    // Bộ đếm thời gian: hiển thị số giây đã trôi qua trên nút
    var elapsed = 0;
    var timer = setInterval(function () {
      elapsed++;
      if (btn) btn.textContent = t('status_elapsed').replace('{s}', elapsed);
    }, 1000);

    // Geocode các điểm chưa có tọa độ
    var needGeocode = allLocations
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

    showScreen('preview-screen');

    // Đợi browser layout xong preview-screen trước khi khởi tạo map
    // (nếu không, container có thể có kích thước 0 → map.project trả sai)
    await new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(resolve); }); });

    MapEngine.init(state.mode);

    // Chờ map load xong
    await new Promise(function (resolve) {
      var m = MapEngine.getMap();
      if (m.loaded()) resolve();
      else m.on('load', resolve);
    });

    if (btn) btn.textContent = t('status_routing');
    var route = await MapEngine.calculateRoute(allLocations);

    MapEngine.setLocations(allLocations);

    var config = {
      locations: allLocations,
      routeCoords: route.coordinates,
      totalDistanceKm: route.totalDistanceKm,
      mode: state.mode,
      routeColor: $('route-color').value,
      openingText: $('opening-text').value,
      closingText: $('closing-text').value,
      year: parseInt($('year-input').value) || 2026,
      endBadge: document.querySelector('input[name="end-badge"]:checked').value,
      customEndText: $('custom-end-text').value,
      introMedia: state.introMediaFiles,
      vehicleMap: vehicleMap  // Bản đồ phương tiện cho mỗi chặng: { segIdx: 'plane'|'car'|... }
    };

    AnimationEngine.prepare(config);
    state.animController = AnimationEngine.play();

    // Dừng bộ đếm, khôi phục text nút
    clearInterval(timer);
    if (btn) btn.textContent = origText;
  }

  function playAnimation() {
    if (state.animController) state.animController.stop();
    state.animController = AnimationEngine.play();
  }

  async function exportVideo() {
    if (!window.VideoExport) { alert('VideoExport chưa sẵn sàng'); return; }

    var exportBtn = $('btn-export');
    if (exportBtn) {
      exportBtn.disabled = true;
      exportBtn.textContent = '⏳ Đang chuẩn bị...';
    }

    // Chạy preview animation trước để user xem kết quả
    if (state.animController) state.animController.stop();
    state.animController = AnimationEngine.play();

    // Đợi animation chạy xong
    try {
      await state.animController.onComplete;
    } catch (_) { /* bỏ qua */ }

    // Bắt đầu export
    if (exportBtn) exportBtn.textContent = '📥 Đang xuất...';

    var progressEl = $('export-progress');
    var textEl = $('progress-text');
    if (progressEl) progressEl.style.display = '';

    try {
      await VideoExport.export({
        year: parseInt($('year-input').value) || 2026,
        onProgress: function () {},
        onComplete: function () {
          if (textEl) textEl.textContent = t('export_done');
        }
      });
    } catch (_) { /* lỗi đã được xử lý trong video.js */ }

    // Khôi phục button
    if (exportBtn) {
      exportBtn.disabled = false;
      exportBtn.textContent = '📥 ' + t('btn_export').replace(/^📥\s*/, '');
    }
  }

  /* ========== Dữ liệu mẫu ========== */

  function loadSample() {
    state.home = { name: 'TP. Hồ Chí Minh', lat: 10.8231, lng: 106.6297 };
    state.locations = [
      { name: 'Hà Nội', lat: 21.0285, lng: 105.8542 },
      { name: 'Đà Nẵng', lat: 16.0544, lng: 108.2022 },
      { name: 'Hội An', lat: 15.8801, lng: 108.3380 },
      { name: 'Nha Trang', lat: 12.2388, lng: 109.1967 },
      { name: 'Đà Lạt', lat: 11.9465, lng: 108.4419 }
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

  /* ========== Tốc độ phát ========== */
  function setPlaySpeed(speed) {
    if (window.AnimationEngine) window.AnimationEngine.setSpeed(speed);
    // Highlight nút active
    var btns = document.querySelectorAll('.speed-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', parseFloat(btns[i].textContent) === speed);
    }
  }

  /* ========== Export lên window ========== */

  window.setMode = setMode;
  window.showScreen = showScreen;
  window.addLocationFromInput = addLocationFromInput;
  window.handleMediaUpload = handleMediaUpload;
  window.startGeneration = startGeneration;
  window.playAnimation = playAnimation;
  window.exportVideo = exportVideo;
  window.loadSample = loadSample;
  window.setPlaySpeed = setPlaySpeed;
})();
