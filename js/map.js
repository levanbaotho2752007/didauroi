/**
 * Map Engine — bọc MapLibre GL JS cho "Đi Đâu Rồi?"
 * Satellite tiles (Esri), OSRM routing, globe/mercator.
 */
;(function () {
  'use strict';

  let map = null;
  let spinRAF = null;      // id của requestAnimationFrame cho globe spin
  let currentMode = null;  // 'dixa' | 'noithanh'

  // Tile source vệ tinh
  const ESRI_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  const EOX_TILES  = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg';

  // Esri Reference overlay — nhãn + biên giới (cùng provider satellite, miễn phí)
  const ESRI_REF = 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';

  // Font cho nhãn vector (đảo Việt Nam)
  const MAP_GLYPHS = 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf';

  // OSRM demo server
  const OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving';

  // Dữ liệu các đảo Việt Nam cần đánh dấu trên bản đồ
  var VN_ISLANDS = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [112.0, 16.5] },
        properties: { name: 'Quần đảo Hoàng Sa\n(Việt Nam)', rank: 1 } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [111.92, 8.63] },
        properties: { name: 'Quần đảo Trường Sa\n(Việt Nam)', rank: 1 } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [103.96, 10.22] },
        properties: { name: 'Đảo Phú Quốc', rank: 2 } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [106.6, 8.68] },
        properties: { name: 'Côn Đảo', rank: 2 } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [109.09, 15.38] },
        properties: { name: 'Đảo Lý Sơn', rank: 2 } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [107.05, 20.73] },
        properties: { name: 'Cát Bà', rank: 2 } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [107.73, 20.13] },
        properties: { name: 'Bạch Long Vĩ', rank: 2 } }
    ]
  };

  /* ========== Khởi tạo ========== */

  function init(mode) {
    currentMode = mode || 'dixa';
    const isGlobe = currentMode === 'dixa';

    map = new maplibregl.Map({
      container: 'map',
      style: {
        version: 8,
        glyphs: MAP_GLYPHS,
        sources: {
          'satellite': {
            type: 'raster',
            tiles: [ESRI_TILES],
            tileSize: 256,
            attribution: '&copy; Esri'
          },
          'esri-ref': {
            type: 'raster',
            tiles: [ESRI_REF],
            tileSize: 256
          },
          'vn-islands': {
            type: 'geojson',
            data: VN_ISLANDS
          }
        },
        layers: [
          // 1. Ảnh vệ tinh nền
          {
            id: 'satellite-layer',
            type: 'raster',
            source: 'satellite'
          },
          // 2. Esri Reference overlay — biên giới + tên quốc gia/thành phố
          {
            id: 'esri-ref-layer',
            type: 'raster',
            source: 'esri-ref',
            paint: { 'raster-opacity': 0.85 }
          },
          // 3. Nhãn đảo Việt Nam — Hoàng Sa, Trường Sa, Phú Quốc...
          {
            id: 'vn-islands-label',
            type: 'symbol',
            source: 'vn-islands',
            layout: {
              'text-field': ['get', 'name'],
              'text-font': ['Open Sans Regular'],
              'text-size': ['match', ['get', 'rank'], 1, 13, 11],
              'text-anchor': 'center',
              'text-allow-overlap': true
            },
            paint: {
              'text-color': '#ffd700',
              'text-halo-color': 'rgba(0, 0, 0, 0.85)',
              'text-halo-width': 2
            },
            minzoom: 3
          }
        ]
      },
      center: [106.6297, 10.8231], // HCM mặc định
      zoom: isGlobe ? 2 : 12,
      projection: isGlobe ? 'globe' : 'mercator',
      attributionControl: false,
      preserveDrawingBuffer: true // cần cho renderToCanvas
    });

    // Khí quyển cho globe
    if (isGlobe) {
      map.on('style.load', function () {
        map.setFog({
          color: '#0a0a1a',
          'high-color': '#1a1a3e',
          'horizon-blend': 0.08,
          'space-color': '#000010',
          'star-intensity': 0.6
        });
      });
    }

    // Thêm source/layer cho route khi map load (hoặc lazy init qua ensureRouteLayer)
    map.on('load', function () {
      ensureRouteLayer(); // safe — kiểm tra getSource trước khi add
    });

    return map;
  }

  /* ========== Markers (qua overlay DOM, không dùng Marker) ========== */

  function setLocations(locations) {
    // Xoá labels cũ
    var container = document.getElementById('location-labels');
    if (container) container.innerHTML = '';

    if (!locations || !locations.length) return;

    // Tạo label DOM cho mỗi điểm (vị trí sẽ do animation engine cập nhật qua project())
    locations.forEach(function (loc, i) {
      var el = document.createElement('div');
      el.className = 'location-label';
      el.textContent = loc.name;
      el.dataset.index = i;
      el.dataset.lng = loc.lng;
      el.dataset.lat = loc.lat;
      el.style.position = 'absolute';
      el.style.display = 'none'; // ẩn cho đến khi animation hiện
      container.appendChild(el);
    });
  }

  /* ========== Routing (OSRM) ========== */

  async function calculateRoute(locations) {
    if (!locations || locations.length < 2) {
      return { coordinates: [], totalDistanceKm: 0 };
    }

    var allCoords = [];
    var totalMeters = 0;

    // Route từng cặp liên tiếp
    for (var i = 0; i < locations.length - 1; i++) {
      var a = locations[i];
      var b = locations[i + 1];
      var segment = await _fetchRoute(a, b);
      // Ghép coords, bỏ điểm trùng đầu nếu không phải đoạn đầu
      var coords = segment.coordinates;
      if (i > 0 && allCoords.length > 0 && coords.length > 0) {
        coords = coords.slice(1);
      }
      allCoords = allCoords.concat(coords);
      totalMeters += segment.distanceMeters;
    }

    return {
      coordinates: allCoords,
      totalDistanceKm: Math.round(totalMeters / 100) / 10 // 1 chữ số thập phân
    };
  }

  // Gọi OSRM, fallback đường thẳng nếu lỗi
  async function _fetchRoute(a, b) {
    var straight = {
      coordinates: [[a.lng, a.lat], [b.lng, b.lat]],
      distanceMeters: _haversine(a.lat, a.lng, b.lat, b.lng)
    };

    try {
      var url = OSRM_BASE + '/' + a.lng + ',' + a.lat + ';' + b.lng + ',' + b.lat
        + '?geometries=geojson&overview=full';
      var resp = await fetch(url);
      if (!resp.ok) throw new Error('OSRM ' + resp.status);
      var data = await resp.json();
      if (!data.routes || !data.routes.length) throw new Error('Không có route');
      return {
        coordinates: data.routes[0].geometry.coordinates,
        distanceMeters: data.routes[0].distance
      };
    } catch (err) {
      console.warn('[MapEngine] OSRM lỗi, dùng đường thẳng:', err.message);
      return straight;
    }
  }

  // Tính khoảng cách Haversine (mét)
  function _haversine(lat1, lng1, lat2, lng2) {
    var R = 6371000;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLng = (lng2 - lng1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
        * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /* ========== Vẽ route theo tiến trình ========== */

  // Tạo route source/layer nếu chưa có (lazy init — tránh race condition với map.on('load'))
  function ensureRouteLayer() {
    if (!map) return;
    if (map.getSource('route')) return; // đã có rồi
    try {
      // Layer route cũ (mờ) — hiện các đoạn đã đi qua trước đó
      map.addSource('route-old', {
        type: 'geojson',
        data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }
      });
      map.addLayer({
        id: 'route-old-glow', type: 'line', source: 'route-old',
        paint: { 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.1, 'line-blur': 4 }
      });
      map.addLayer({
        id: 'route-old-line', type: 'line', source: 'route-old',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-opacity': 0.25 }
      });

      // Layer route hiện tại (sáng)
      map.addSource('route', {
        type: 'geojson',
        data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }
      });
      map.addLayer({
        id: 'route-glow', type: 'line', source: 'route',
        paint: { 'line-color': '#ffffff', 'line-width': 8, 'line-opacity': 0.25, 'line-blur': 4 }
      });
      map.addLayer({
        id: 'route-line', type: 'line', source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 3.5, 'line-opacity': 1 }
      });
    } catch (e) {
      console.warn('[MapEngine] ensureRouteLayer error:', e);
    }
  }

  function drawRouteProgress(coordinates, progress, color) {
    if (!map || !coordinates || !coordinates.length) return;

    // Đảm bảo route source/layer tồn tại (lazy init)
    ensureRouteLayer();

    // Cập nhật màu nếu khác — bọc try-catch phòng layer chưa ready
    if (color) {
      try {
        map.setPaintProperty('route-line', 'line-color', color);
        map.setPaintProperty('route-glow', 'line-color', color);
      } catch (e) { /* layer chưa sẵn sàng, bỏ qua */ }
    }

    // Cắt mảng toạ độ theo progress (0–1)
    var endIdx = Math.max(1, Math.round(coordinates.length * Math.min(1, Math.max(0, progress))));
    var sliced = coordinates.slice(0, endIdx);

    var src = map.getSource('route');
    if (src) {
      src.setData({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: sliced }
      });
    }
  }

  /* ========== Camera ========== */

  function flyTo(lng, lat, zoom, options) {
    if (!map) return;
    map.flyTo(Object.assign({
      center: [lng, lat],
      zoom: zoom || (currentMode === 'dixa' ? 5 : 13),
      speed: 0.8,
      curve: 1.4
    }, options || {}));
  }

  function fitAllPoints(locations, padding) {
    if (!map || !locations || locations.length < 2) return;

    var bounds = new maplibregl.LngLatBounds();
    locations.forEach(function (loc) {
      bounds.extend([loc.lng, loc.lat]);
    });

    map.fitBounds(bounds, {
      padding: padding || 60,
      maxZoom: currentMode === 'dixa' ? 8 : 16,
      duration: 1500
    });
  }

  /* ========== Globe spin ========== */

  function startGlobeSpin() {
    if (spinRAF) return; // đang quay rồi
    var speed = 0.15; // độ/frame

    function spin() {
      if (!map) return;
      var center = map.getCenter();
      center.lng += speed;
      map.setCenter(center);
      spinRAF = requestAnimationFrame(spin);
    }
    spinRAF = requestAnimationFrame(spin);
  }

  function stopGlobeSpin() {
    if (spinRAF) {
      cancelAnimationFrame(spinRAF);
      spinRAF = null;
    }
  }

  /* ========== Projection (lngLat → fraction 0–1) ========== */

  function project(lng, lat) {
    if (!map) return { x: 0.5, y: 0.5 };
    try {
      var container = map.getContainer();
      var w = container.offsetWidth || 1;
      var h = container.offsetHeight || 1;
      var px = map.project([lng, lat]);
      return { x: px.x / w, y: px.y / h };
    } catch (e) {
      // map.project có thể throw nếu map chưa render xong
      return { x: 0.5, y: 0.5 };
    }
  }

  /* ========== Render map lên canvas 720×1280 ========== */

  function renderToCanvas(ctx) {
    if (!map) return;
    var glCanvas = map.getCanvas();
    // Vẽ map canvas lên record-canvas, scale từ preview → 720×1280
    ctx.drawImage(glCanvas, 0, 0, 720, 1280);
  }

  /* ========== Orbit ring quanh Trái Đất (ending) ========== */

  // Vẽ orbit ring (vòng quanh globe) theo progress 0–1
  function drawOrbitRing(progress, centerLat) {
    if (!map) return;
    var lat = centerLat || 15; // vĩ độ orbit
    var numPoints = Math.max(2, Math.round(360 * Math.min(1, progress)));
    var coords = [];
    for (var i = 0; i <= numPoints; i++) {
      var lng = -180 + (360 * i / 360); // từ -180 → đến progress * 360 - 180
      lng = -180 + (progress * 360) * (i / numPoints);
      coords.push([lng, lat]);
    }

    // Dùng source 'orbit' riêng, tạo nếu chưa có
    if (!map.getSource('orbit')) {
      map.addSource('orbit', {
        type: 'geojson',
        data: { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } }
      });
      map.addLayer({
        id: 'orbit-glow',
        type: 'line',
        source: 'orbit',
        paint: { 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.3, 'line-blur': 3 }
      });
      map.addLayer({
        id: 'orbit-line',
        type: 'line',
        source: 'orbit',
        layout: { 'line-cap': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-opacity': 0.9 }
      });
    } else {
      map.getSource('orbit').setData({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords }
      });
    }
  }

  // Lấy vị trí đầu orbit ring (tip) theo progress
  function getOrbitTip(progress, centerLat) {
    var lat = centerLat || 15;
    var lng = -180 + progress * 360;
    if (lng > 180) lng -= 360;
    return { lng: lng, lat: lat };
  }

  // Xóa orbit ring
  function clearOrbitRing() {
    if (!map) return;
    if (map.getLayer('orbit-line')) map.removeLayer('orbit-line');
    if (map.getLayer('orbit-glow')) map.removeLayer('orbit-glow');
    if (map.getSource('orbit')) map.removeSource('orbit');
  }

  // Chuyển route hiện tại thành route cũ (mờ) rồi clear route chính
  function fadeCurrentRoute(currentCoords) {
    if (!map) return;
    var oldSrc = map.getSource('route-old');
    if (oldSrc && currentCoords && currentCoords.length > 1) {
      // Nối thêm vào route-old (giữ tất cả đường cũ)
      oldSrc.setData({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: currentCoords.slice() }
      });
    }
    // Clear route chính
    var src = map.getSource('route');
    if (src) {
      src.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
    }
  }

  // Xóa route trên bản đồ
  function clearRoute() {
    if (!map) return;
    var src = map.getSource('route');
    if (src) {
      src.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
    }
    var oldSrc = map.getSource('route-old');
    if (oldSrc) {
      oldSrc.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
    }
  }

  // Zoom ra globe view từ từ
  function zoomToGlobe(centerLng, centerLat, duration) {
    if (!map) return;
    map.flyTo({
      center: [centerLng || 50, centerLat || 20],
      zoom: 1.5,
      speed: 0.4,
      curve: 1.2,
      duration: duration || 2000
    });
  }

  /* ========== Dọn dẹp ========== */

  function destroy() {
    stopGlobeSpin();
    if (map) {
      map.remove();
      map = null;
    }
    currentMode = null;
  }

  /* ========== Export API ========== */

  window.MapEngine = {
    init: init,
    setLocations: setLocations,
    calculateRoute: calculateRoute,
    drawRouteProgress: drawRouteProgress,
    fadeCurrentRoute: fadeCurrentRoute,
    flyTo: flyTo,
    fitAllPoints: fitAllPoints,
    startGlobeSpin: startGlobeSpin,
    stopGlobeSpin: stopGlobeSpin,
    project: project,
    renderToCanvas: renderToCanvas,
    drawOrbitRing: drawOrbitRing,
    getOrbitTip: getOrbitTip,
    clearOrbitRing: clearOrbitRing,
    clearRoute: clearRoute,
    zoomToGlobe: zoomToGlobe,
    getMap: function () { return map; },
    destroy: destroy
  };
})();
