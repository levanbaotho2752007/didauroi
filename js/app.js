// nammoadidaphat dung bug nua
/**
 * App: mọi thứ người dùng bấm được trên trang đều đi qua đây.
 * Phần vẽ video nằm ở engine.js, file này chỉ lo hỏi han và chạy việc vặt.
 */
;(function () {
  'use strict';

  const state = {
    mode: 'dixa',
    home: null,        // { name, lat, lng }
    places: [],        // [{ name, lat, lng, count?, month? }]
    introFiles: []
  };

  const VEHICLES = ['moto', 'car', 'plane', 'train', 'bicycle', 'boat'];
  const ROAD_VEHICLES = ['moto', 'car', 'bicycle'];

  const $ = id => document.getElementById(id);
  const t = (key, params) => window.t(key, params);
  const sleep = ms => new Promise(ok => setTimeout(ok, ms));

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text; // luôn textContent: tên địa điểm đến từ file của người lạ
    return node;
  }

  /* ========== Thông báo ========== */

  let toastTimer;
  function toast(message) {
    const box = $('toast');
    box.textContent = message;
    box.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove('show'), 3500);
  }

  /* ========== Tìm địa điểm (Nominatim) ========== */

  // Nominatim miễn phí nhưng khó tính: mỗi giây chỉ hỏi một câu
  let lastAsk = 0;
  async function askNominatim(path) {
    const wait = Math.max(0, lastAsk + 1000 - Date.now());
    lastAsk = Date.now() + wait;
    await sleep(wait);
    return (await fetch('https://nominatim.openstreetmap.org/' + path)).json();
  }

  async function searchPlace(query) {
    try {
      return (await askNominatim('search?format=json&limit=5&q=' + encodeURIComponent(query))).map(p => ({
        name: p.display_name.split(',')[0].trim(),
        full: p.display_name,
        lat: parseFloat(p.lat),
        lng: parseFloat(p.lon)
      }));
    } catch (e) {
      console.warn('Không tìm được địa điểm', e);
      return [];
    }
  }

  function setupSearch(inputId, listId, onPick) {
    const input = $(inputId), list = $(listId);
    const close = () => { list.innerHTML = ''; };
    let timer, round = 0;

    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      const mine = ++round;
      if (q.length < 2) return close();
      timer = setTimeout(async () => {
        const found = await searchPlace(q);
        if (mine !== round) return; // người ta gõ tiếp rồi, kết quả cũ bỏ
        close();
        found.forEach(p => {
          const item = el('div', 'suggestion-item', p.full);
          item.addEventListener('mousedown', e => {
            e.preventDefault(); // giữ con trỏ trong ô nhập, không thì danh sách biến mất trước khi kịp bấm
            round++;
            close();
            onPick({ name: p.name, lat: p.lat, lng: p.lng });
          });
          list.appendChild(item);
        });
      }, 300);
    });
    input.addEventListener('blur', () => setTimeout(close, 200));
  }

  /* ========== Những con dấu ========== */

  // Khoảng cách đường chim bay, công thức haversine
  function kmBetween(a, b) {
    const rad = Math.PI / 180;
    const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
      + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }

  const nameOf = p => p.name || t('unnamed');

  function movePlace(from, to) {
    if (from === to || from === null || to === null) return;
    state.places.splice(to, 0, state.places.splice(from, 1)[0]);
    renderPlaces();
  }

  function stamp(place, index) {
    const row = el('li', 'location-item');
    row.draggable = true;
    row.dataset.idx = index;

    const ink = el('button', 'ink');
    ink.type = 'button';
    ink.addEventListener('click', () => openPlace(place));
    ink.append(el('span', 'location-name', nameOf(place)));
    if (state.home) ink.append(el('b', '', Math.round(kmBetween(state.home, place)).toLocaleString('vi-VN') + ' km'));
    const note = place.count ? t('visited', { n: place.count }) : place.name ? '' : place.lat.toFixed(3) + ', ' + place.lng.toFixed(3);
    if (note) ink.append(el('small', '', note));

    const grip = el('span', 'grip');
    grip.setAttribute('aria-hidden', 'true');
    const remove = el('button', 'delete-btn', '✕');
    remove.type = 'button';
    remove.setAttribute('aria-label', t('remove_place', { name: nameOf(place) }));
    remove.addEventListener('click', () => { state.places.splice(index, 1); renderPlaces(); });

    row.append(ink, grip, remove);
    makeDraggable(row, grip, index);
    return row;
  }

  function makeDraggable(row, grip, index) {
    // Máy tính: kéo thả kiểu HTML5
    row.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', index); row.classList.add('dragging'); });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.addEventListener('dragover', e => e.preventDefault());
    row.addEventListener('drop', e => { e.preventDefault(); movePlace(Number(e.dataTransfer.getData('text/plain')), index); });

    // Điện thoại: tự theo dõi ngón tay
    let over = null;
    grip.addEventListener('touchstart', e => { e.preventDefault(); over = null; row.classList.add('dragging'); }, { passive: false });
    grip.addEventListener('touchmove', e => {
      e.preventDefault();
      const finger = e.touches[0];
      const target = document.elementFromPoint(finger.clientX, finger.clientY)?.closest('.location-item');
      if (target) over = Number(target.dataset.idx);
    }, { passive: false });
    grip.addEventListener('touchend', () => { row.classList.remove('dragging'); movePlace(index, over); });
  }
  // HTML5 có sẵn kéo thả, nhưng trên điện thoại thì "có sẵn" nghĩa là "tự làm đi em".

  /* ---------- Chạm vào con dấu: xem trên bản đồ, đặt lại tên ---------- */

  // Tên tự đặt được nhớ theo tọa độ, lần sau nhập lại file Google Maps khỏi gõ lại từ đầu
  const spotKey = p => p.lat.toFixed(3) + ',' + p.lng.toFixed(3);
  let myNames = {};
  try { myNames = JSON.parse(localStorage.getItem('place-names')) || {}; } catch (e) { /* trình duyệt cấm thì thôi, chỉ là không nhớ */ }

  function rename(place, name) {
    place.name = name;
    myNames[spotKey(place)] = name;
    try { localStorage.setItem('place-names', JSON.stringify(myNames)); } catch (e) { console.warn('Không lưu được tên', e); }
    renderPlaces();
  }

  let opened = null; // nơi đang mở trong hộp thoại

  function openPlace(place) {
    opened = place;
    const { lat, lng } = place, pad = 0.004; // rộng cỡ vài con phố
    const box = [lng - pad, lat - pad, lng + pad, lat + pad].join(',');
    // replace: đổi src thẳng thì mỗi lần mở lại đẻ thêm một nấc trong nút Back
    $('place-map').contentWindow.location.replace(`https://www.openstreetmap.org/export/embed.html?bbox=${box}&layer=mapnik&marker=${lat},${lng}`);
    $('place-gmap').href = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    $('place-name').value = place.name;
    $('place-info').textContent = [
      state.home && t('from_home', { km: Math.round(kmBetween(state.home, place)).toLocaleString('vi-VN') }),
      place.count && t('visited', { n: place.count })
    ].filter(Boolean).join(', ');
    $('place-suggest').hidden = true;
    $('place-dialog').showModal();
    $('place-dialog').focus(); // đừng nhảy vào ô nhập, bàn phím bật lên che mất bản đồ
    suggestName(place);
  }

  // Hỏi OpenStreetMap xem chỗ này tên gì, có thì gợi ý chứ không tự điền
  async function suggestName(place) {
    try {
      const r = await askNominatim(`reverse?format=json&zoom=18&accept-language=${window.currentLang}&lat=${place.lat}&lon=${place.lng}`);
      const name = r.name || (r.display_name || '').split(',').slice(0, 2).join(',').trim();
      if (opened !== place || !name || name === place.name) return;
      const b = $('place-suggest');
      b.textContent = t('use_name', { name });
      b.onclick = () => { $('place-name').value = name; b.hidden = true; };
      b.hidden = false;
    } catch (e) {
      console.warn('Không gợi ý được tên', e);
    }
  }
  // Nó gợi ý "Hẻm 97" thì đừng giận. Nó đâu biết đó là nhà người yêu cũ.

  // Ô trống nét đứt, bấm vào là nhảy lên chỗ nhập
  function emptySlot() {
    const slot = el('li', 'next-stamp');
    const b = el('button', '', t('next_stamp'));
    b.type = 'button';
    b.addEventListener('click', () => $('add-location-input').focus());
    slot.append(b);
    return slot;
  }

  const PER_PAGE = 8;
  let page = 0;

  function renderPlaces() {
    const n = state.places.length, pages = Math.max(1, Math.ceil(n / PER_PAGE));
    page = Math.max(0, Math.min(page, pages - 1));
    const first = page * PER_PAGE;
    const stamps = state.places.slice(first, first + PER_PAGE).map((p, i) => stamp(p, first + i));
    if (stamps.length < PER_PAGE) stamps.push(emptySlot());
    $('locations-list').replaceChildren(...stamps);
    $('places-count').textContent = n ? t('places_count', { n }) : '';
    $('pager').hidden = pages === 1;
    $('page-now').textContent = t('page_now', { a: page + 1, b: pages });
    $('page-prev').disabled = page === 0;
    $('page-next').disabled = page === pages - 1;
  }

  function turnPage(by) {
    page += by;
    renderPlaces();
  }
  // Hộ chiếu thật hết trang phải lên phường xin đổi cuốn. Cuốn này cứ đi thoải mái.

  function addPlace(place) {
    state.places.push(place);
    $('add-location-input').value = '';
    page = Infinity; // lật tới trang cuối, chỗ con dấu mới
    renderPlaces();
    const fresh = [...document.querySelectorAll('.location-item')].pop();
    fresh.classList.add('fresh');
    fresh.scrollIntoView({ block: 'nearest' });
  }

  async function addTypedPlace() {
    const q = $('add-location-input').value.trim();
    if (!q) return;
    const [first] = await searchPlace(q);
    if (first) addPlace({ name: first.name, lat: first.lat, lng: first.lng });
    else toast(t('err_geocode_fail'));
  }

  function setHome(place) {
    state.home = place;
    $('home-input').value = place.name;
    renderPlaces(); // số km trên con dấu tính từ nhà
  }

  function showIntroFiles(event) {
    state.introFiles = Array.from(event.target.files || []).slice(0, 3);
    $('media-preview').replaceChildren(...state.introFiles.map(file => {
      const node = el(file.type.startsWith('video/') ? 'video' : 'img');
      if (node.tagName === 'VIDEO') node.muted = node.playsInline = true;
      node.src = URL.createObjectURL(file);
      return node;
    }));
  }

  /* ========== Lộ trình ========== */

  const defaultVehicle = km => km > 500 ? 'plane' : km > 100 ? 'car' : 'moto';

  // Xuất phát từ nhà, đi hết các nơi, và (nếu bật) về nhà giữa các chuyến.
  // Nơi kế tiếp gần chỗ đang đứng hơn là gần nhà thì coi như cùng một chuyến, đi thẳng luôn.
  function buildItinerary() {
    const home = state.home, goBack = $('return-home').checked;
    const route = [home];
    state.places.forEach(place => {
      if (kmBetween(place, home) < 0.3) return; // file JSON hay ghi cả lúc mình nằm nhà
      const here = route[route.length - 1];
      const away = kmBetween(here, home) > 1 && kmBetween(place, home) > 1;
      const nearer = Math.min(kmBetween(here, home), kmBetween(place, home));
      if (goBack && away && kmBetween(here, place) >= nearer) route.push(home);
      route.push(place);
    });
    if (goBack && kmBetween(route[route.length - 1], home) > 1) route.push(home);
    return route;
  }
  // Máy tự đoán được khi nào bạn về nhà. Mẹ bạn thì không cần đoán, mẹ gọi.

  // Đường đi thật từ OSRM. Lỗi mạng hay phải lội biển thì trả null, engine tự vẽ đường cong.
  async function fetchRoad(a, b) {
    const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?geometries=geojson&overview=full`;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(9000) });
      const route = (await r.json()).routes[0];
      return { coords: route.geometry.coordinates, km: route.distance / 1000 };
    } catch (e) {
      console.warn('Không lấy được đường bộ, dùng đường cong', e);
      return null;
    }
  }

  async function addRoads(stops) {
    let next = 0;
    const worker = async () => {
      while (next + 1 < stops.length) {
        const a = stops[next], b = stops[++next];
        const road = ROAD_VEHICLES.includes(a.vehicle) ? await fetchRoad(a, b) : null;
        if (road) a.road = road.coords;
        a.km = road ? road.km : kmBetween(a, b);
        showProgress(next / stops.length, t('status_routing'));
      }
    };
    await Promise.all([worker(), worker(), worker()]); // ba người cùng hỏi đường là đủ, đông quá máy chủ người ta cáu
  }

  /* ========== Bảng chọn phương tiện ========== */

  function vehicleButton(type, onPick) {
    const b = el('button', 'vehicle');
    b.type = 'button';
    b.dataset.type = type;
    b.title = t('vehicle_' + type);
    b.setAttribute('aria-label', b.title);
    const img = el('img');
    img.src = 'assets/vehicles/' + type + '.png';
    img.alt = '';
    b.append(img);
    b.addEventListener('click', () => onPick(type));
    return b;
  }

  // Trả về danh sách phương tiện, hoặc null nếu người dùng bấm quay lại
  function pickVehicles(route) {
    const legs = route.slice(1).map((to, i) => {
      const km = kmBetween(route[i], to);
      return { from: route[i], to, km, vehicle: defaultVehicle(km) };
    });

    return new Promise(resolve => {
      const overlay = el('div', 'sheet-back');
      overlay.id = 'transport-picker-overlay';
      const sheet = el('div', 'sheet');
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-label', t('transport_title'));

      const list = el('div', 'legs');
      const paint = [];
      legs.forEach(leg => {
        const row = el('div', 'leg');
        const name = el('p', 'leg-name', nameOf(leg.from) + ' → ' + nameOf(leg.to));
        name.append(el('small', '', Math.round(leg.km).toLocaleString('vi-VN') + ' km'));
        const choices = el('div', 'vehicles');
        const mark = () => choices.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.type === leg.vehicle));
        VEHICLES.forEach(v => choices.append(vehicleButton(v, type => { leg.vehicle = type; mark(); })));
        mark();
        paint.push(mark);
        row.append(name, choices);
        list.append(row);
      });

      const all = el('div', 'leg leg-all');
      all.append(el('p', 'leg-name', t('transport_all')));
      const allChoices = el('div', 'vehicles');
      VEHICLES.forEach(v => allChoices.append(vehicleButton(v, type => { legs.forEach(l => { l.vehicle = type; }); paint.forEach(f => f()); })));
      all.append(allChoices);

      const finish = result => { overlay.remove(); document.body.classList.remove('locked'); resolve(result); };
      const back = el('button', 'btn', t('btn_back'));
      back.type = 'button';
      back.addEventListener('click', () => finish(null));
      const go = el('button', 'btn btn-main', t('transport_confirm', { n: legs.length }));
      go.type = 'button';
      go.addEventListener('click', () => finish(legs.map(l => l.vehicle)));
      const foot = el('div', 'sheet-foot');
      foot.append(back, go);

      sheet.append(el('h2', '', t('transport_title')), all, list, foot);
      overlay.append(sheet);
      document.body.append(overlay);
      document.body.classList.add('locked');
      go.focus({ preventScroll: true });
    });
  }

  /* ========== Dựng, xem, xuất ========== */

  function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
    const hero = $('hero-clip');
    if (id === 'app-screen') hero.play().catch(() => {}); else hero.pause();
    scrollTo(0, 0);
  }

  function setBusy(busy) {
    $('btn-play').disabled = $('btn-export').disabled = busy;
  }

  // ratio = null thì giấu thanh tiến trình đi
  function showProgress(ratio, text) {
    $('export-progress').hidden = ratio === null;
    if (ratio === null) return;
    $('progress-fill').style.width = Math.round(ratio * 100) + '%';
    $('progress-text').textContent = text + (ratio ? ' ' + Math.round(ratio * 100) + '%' : '');
  }

  function showError(e) {
    console.error(e);
    showProgress(0, '⚠ ' + (e.message || e));
  }

  function showDuration() {
    const { total, legs } = AnimationEngine.debug();
    if (!legs) return; // chọn độ dài trước khi dựng
    $('info-legs').textContent = legs.length;
    $('info-sec').textContent = t('seconds', { s: Math.round(total) });
  }

  // Mỗi loại xe có trong lộ trình một hàng: hình xe, nút bớt, hệ số, nút thêm
  function renderPaces() {
    const { legs } = AnimationEngine.debug();
    if (!legs) return;
    const used = VEHICLES.filter(v => legs.some(l => l.vehicle === v));
    $('pace-list').replaceChildren(...used.map(type => {
      const name = t('vehicle_' + type), value = AnimationEngine.getPace()[type];
      const row = el('div', 'pace');
      const img = el('img');
      img.src = 'assets/vehicles/' + type + '.png';
      img.alt = '';
      const step = (sign, label, by) => {
        const b = el('button', 'pace-step', sign);
        b.type = 'button';
        b.setAttribute('aria-label', t(label, { name }));
        b.disabled = value + by < 1 || value + by > 20;
        b.addEventListener('click', () => changePace(type, value + by));
        return b;
      };
      row.append(img, el('span', 'pace-name', name), step('−', 'pace_less', -1), el('b', '', value + 'x'), step('+', 'pace_more', 1));
      return row;
    }));
  }

  function changePace(type, value) {
    AnimationEngine.setPace({ [type]: value });
    renderPaces();
    if ($('btn-play').disabled) return;
    showProgress(null);
    showDuration();
    AnimationEngine.play();
  }

  async function startGeneration() {
    if (!state.home) { toast(t('err_no_home')); $('home-input').focus(); return; }
    if (!state.places.length) { toast(t('err_no_locations')); $('add-location-input').focus(); return; }

    const route = buildItinerary();
    if (route.length < 2) { toast(t('err_no_locations')); return; }
    const vehicles = await pickVehicles(route);
    if (!vehicles) return;

    showScreen('preview-screen');
    $('info-home').textContent = nameOf(state.home);
    ['info-km', 'info-legs', 'info-sec'].forEach(id => { $(id).textContent = '...'; });
    setBusy(true);
    try {
      const stops = route.map((p, i) => ({ ...p, vehicle: vehicles[i] || 'plane' }));
      showProgress(0, t('status_routing'));
      await addRoads(stops);
      const totalKm = stops.reduce((sum, s) => sum + (s.km || 0), 0);
      $('info-km').textContent = Math.round(totalKm).toLocaleString('vi-VN') + ' km';
      await AnimationEngine.prepare({
        canvas: $('stage'),
        stops,
        totalDistanceKm: totalKm,
        mode: state.mode,
        routeColor: $('route-color').value,
        openingText: $('opening-text').value,
        closingText: $('closing-text').value,
        endBadge: document.querySelector('input[name="end-badge"]:checked').value,
        customEndText: $('custom-end-text').value,
        extras: $('show-extras').checked,
        year: $('year-input').value || 2026,
        introMedia: state.introFiles
      }, p => showProgress(p, t('status_loading_map')));
      showProgress(null);
      showDuration();
      renderPaces();
      AnimationEngine.play();
      setBusy(false);
    } catch (e) {
      showError(e); // chưa dựng được thì để nút xám, bấm Quay lại sửa rồi thử tiếp
    }
  }

  // sec = 0: để tool tự tính theo số chặng
  function setClipDuration(sec) {
    sec = sec ? clampSeconds(sec) : 0;
    let preset = false;
    document.querySelectorAll('.speed-btn').forEach(b => {
      const on = Number(b.dataset.sec) === sec;
      b.setAttribute('aria-pressed', on);
      preset = preset || on;
    });
    $('custom-sec').value = preset ? '' : sec;
    AnimationEngine.setDuration(sec);
    if ($('btn-play').disabled) return; // đang dựng dở, lát dựng xong tự áp dụng
    showProgress(null);
    showDuration();
    AnimationEngine.play();
  }

  const clampSeconds = s => Math.max(8, Math.min(180, s));

  async function exportVideo() {
    setBusy(true);
    showProgress(0, t('export_processing'));
    try {
      const blob = await VideoExport.export($('stage'), (p, left) => showProgress(p, t('export_eta', { s: left })));
      const a = el('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'di-dau-roi-' + ($('year-input').value || 2026) + (blob.type === 'video/webm' ? '.webm' : '.mp4');
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      showProgress(1, t('export_done'));
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  /* ========== Dữ liệu mẫu ========== */

  function loadSample() {
    state.places = [
      { name: 'Las Vegas', lat: 36.17, lng: -115.14 },
      { name: 'TP. Hồ Chí Minh', lat: 10.8231, lng: 106.6297 },
      { name: 'Hải Phòng', lat: 20.86, lng: 106.68 },
      { name: 'Thượng Hải', lat: 31.23, lng: 121.47 },
      { name: 'Melbourne', lat: -37.81, lng: 144.96 },
      { name: 'Đà Nẵng', lat: 16.0544, lng: 108.2022 },
      { name: 'Hội An', lat: 15.88, lng: 108.338 },
      { name: 'Kuala Lumpur', lat: 3.139, lng: 101.687 },
      { name: 'Paris', lat: 48.857, lng: 2.352 },
      { name: 'Brussels', lat: 50.85, lng: 4.352 },
      { name: 'Amsterdam', lat: 52.37, lng: 4.895 },
      { name: 'Huế', lat: 16.46, lng: 107.59 }
    ];
    setHome({ name: 'Hà Nội', lat: 21.0285, lng: 105.8542 });
    $('route-section').scrollIntoView({ behavior: 'smooth' });
  }

  /* ========== Nối dây ========== */

  function setMode(mode) {
    state.mode = mode;
    $('btn-dixa').setAttribute('aria-pressed', mode === 'dixa');
    $('btn-noithanh').setAttribute('aria-pressed', mode === 'noithanh');
  }

  setupSearch('home-input', 'home-suggestions', setHome);
  setupSearch('add-location-input', 'add-suggestions', addPlace);
  $('home-input').addEventListener('input', () => { state.home = null; }); // gõ lại thì phải chọn lại
  $('home-input').addEventListener('change', async () => {                 // gõ xong không thèm chọn gợi ý thì lấy kết quả đầu
    const q = $('home-input').value.trim();
    if (state.home || !q) return;
    const [first] = await searchPlace(q);
    if (first && !state.home && $('home-input').value.trim() === q) setHome({ name: first.name, lat: first.lat, lng: first.lng });
  });
  $('add-location-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addTypedPlace(); } });

  // Lưu ngay lúc bấm, đừng đợi sự kiện close: nó tới trễ, người ta đã mở nơi khác mất rồi
  $('place-dialog').querySelector('form').addEventListener('submit', () => {
    const name = $('place-name').value.trim();
    if (name !== opened.name) rename(opened, name);
  });
  $('place-dialog').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); }); // bấm ra ngoài là đóng

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { $('hero-clip').autoplay = false; $('hero-clip').pause(); }

  // Đổi ngôn ngữ thì mấy chỗ do JS vẽ ra cũng phải vẽ lại
  const setLang = window.setLang;
  window.setLang = lang => { setLang(lang); renderPlaces(); showDuration(); renderPaces(); };

  window.onLocationsImported = places => {
    places.forEach(p => { p.name = myNames[spotKey(p)] || p.name; });
    state.places = state.places.concat(places);
    renderPlaces();
  };

  Object.assign(window, {
    turnPage,
    toast, setMode, loadSample, startGeneration, exportVideo, setClipDuration,
    addLocationFromInput: addTypedPlace,
    handleMediaUpload: showIntroFiles,
    playAnimation: () => AnimationEngine.play(),
    backToForm: () => { AnimationEngine.stop(); showScreen('app-screen'); }
  });

  renderPlaces();
})();
