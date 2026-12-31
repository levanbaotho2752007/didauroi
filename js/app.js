// nammoadidaphat dung bug nua
/**
 * App: lễ tân của cả cái trang. Ai bấm gì cũng phải qua cửa này.
 * Vẽ vời là việc của engine.js, thằng này chỉ hỏi "đi đâu, đi bằng gì" rồi chạy việc vặt.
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
    if (text !== undefined) node.textContent = text; // luôn textContent: tên lấy từ file người lạ, mẹ dặn không ăn kẹo người lạ
    return node;
  }

  /* ========== Loa phường ========== */

  let toastTimer;
  function toast(message) {
    const box = $('toast');
    box.textContent = message;
    box.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove('show'), 3500);
  }

  /* ========== Hỏi đường (Nominatim) ========== */

  // Nominatim xài chùa nên phải biết điều: mỗi giây hỏi một câu, hỏi dồn là bác dỗi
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
        if (mine !== round) return; // người ta gõ câu khác rồi, trả lời câu cũ nữa là vô duyên
        close();
        found.forEach(p => {
          const item = el('div', 'suggestion-item', p.full);
          item.addEventListener('mousedown', e => {
            e.preventDefault(); // giữ con trỏ lại, không thì danh sách bốc hơi nhanh như lương trước khi kịp bấm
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

  // Đường chim bay, công thức haversine. Chim nào bay thẳng vậy thì không biết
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
    // Máy tính: HTML5 bưng bê giùm, khỏe re
    row.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', index); row.classList.add('dragging'); });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.addEventListener('dragover', e => e.preventDefault());
    row.addEventListener('drop', e => { e.preventDefault(); movePlace(Number(e.dataTransfer.getData('text/plain')), index); });

    // Điện thoại: tự rình theo ngón tay từng bước như người yêu hay ghen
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

  // Nhớ tên theo tọa độ, mai mốt nhập lại file khỏi gõ lại 256 cái tên rồi chửi tui
  const spotKey = p => p.lat.toFixed(3) + ',' + p.lng.toFixed(3);
  let myNames = {};
  try { myNames = JSON.parse(localStorage.getItem('place-names')) || {}; } catch (e) { /* trình duyệt cấm thì chịu, não cá vàng một bữa */ }

  function rename(place, name) {
    remember(place, name);
    renderPlaces();
  }

  function remember(place, name) {
    place.name = name;
    myNames[spotKey(place)] = name;
    try { localStorage.setItem('place-names', JSON.stringify(myNames)); } catch (e) { console.warn('Không lưu được tên', e); }
  }

  let opened = null; // nơi đang bị soi trên bản đồ

  function openPlace(place) {
    opened = place;
    const { lat, lng } = place;
    $('place-gmap').href = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    $('place-name').value = place.name;
    $('place-info').textContent = [
      state.home && t('from_home', { km: Math.round(kmBetween(state.home, place)).toLocaleString('vi-VN') }),
      place.count && t('visited', { n: place.count })
    ].filter(Boolean).join(', ');
    $('place-suggest').hidden = true;
    $('place-dialog').showModal();
    showOnMap([lat, lng]); // phải mở hộp trước, chưa mở thì bản đồ tưởng mình rộng 0px
    $('place-dialog').focus(); // đừng nhảy vô ô nhập, bàn phím nó trồi lên đè bẹp cái bản đồ
    suggestName(place);
  }

  // Bản đồ nhỏ trong hộp thoại, tạo một lần xài hoài. Bản nhúng của người ta lên iPhone là trắng bóc nên tự làm cho chắc
  let map, pin;
  function showOnMap(at) {
    if (!window.L) return; // rớt mạng không tải được Leaflet thì vẫn sửa tên được như thường
    if (!map) {
      map = L.map('place-map');
      const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });
      osm.once('tileerror', () => { // OSM giận không cho ảnh thì chạy qua nhà Esri xin
        osm.remove();
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Esri' }).addTo(map);
      });
      osm.addTo(map);
      pin = L.marker(at).addTo(map);
    }
    map.invalidateSize();
    map.setView(at, 16, { animate: false });
    pin.setLatLng(at);
  }

  // Hỏi OpenStreetMap chỗ này tên gì. Không có tên riêng thì lấy số nhà với tên đường
  async function askName(place) {
    const r = await askNominatim(`reverse?format=json&zoom=18&accept-language=${window.currentLang}&lat=${place.lat}&lon=${place.lng}`);
    return r.name || (r.display_name || '').split(',').slice(0, 2).join(',').trim();
  }

  async function suggestName(place) {
    try {
      const name = await askName(place);
      if (opened !== place || !name || name === place.name) return;
      const b = $('place-suggest');
      b.textContent = t('use_name', { name });
      b.onclick = () => { rename(place, name); $('place-dialog').close(); }; // một chạm là xong, khỏi bấm Lưu
      b.hidden = false;
    } catch (e) {
      console.warn('Không gợi ý được tên', e);
    }
  }
  // Nó gợi ý "Hẻm 97" thì đừng giận. Nó đâu biết đó là nhà người yêu cũ.

  /* ---------- Tick một cái là đặt tên hết ---------- */

  const nameless = new Set(); // mấy chỗ hỏi rồi mà bản đồ cũng bó tay
  let naming = false;

  // Đợt một: PlaceNames tra sỉ cả danh sách trong vài giây. Đợt hai: nơi nào còn sót thì hỏi lẻ Nominatim, mỗi giây một nơi.
  // Bỏ tick là dừng, tick lại là chạy tiếp.
  async function autoName() {
    if (naming) return; // đang có đứa chạy rồi, vòng lặp dưới tự ngó cái ô tick
    naming = true;
    const waiting = () => state.places.filter(p => !p.name && !nameless.has(p) && !(p === opened && $('place-dialog').open));
    const give = (place, name) => {
      if (place.name) return; // trong lúc chờ mà người ta tự gõ tên rồi thì thôi, không giành
      remember(place, name);
      refreshStamp(place);
    };
    $('auto-name-note').textContent = t('auto_name_fast');
    try {
      await PlaceNames.find(waiting(), give, () => $('auto-name').checked);
    } catch (e) {
      console.warn('Tra sỉ không được, chuyển qua hỏi lẻ', e);
    }

    while ($('auto-name').checked) {
      const left = waiting();
      if (!left.length) break;
      const shown = state.places.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
      const place = shown.find(p => left.includes(p)) || left[0]; // trang đang xem được phục vụ trước
      showAutoNote(left.length);
      try {
        const name = await askName(place);
        if (!name) nameless.add(place);
        else give(place, name);
      } catch (e) {
        console.warn('Đang đặt tên thì đứt', e);
        toast(t('auto_name_fail'));
        $('auto-name').checked = false;
      }
    }
    naming = false;
    showAutoNote(waiting().length);
  }
  // Hồi trước 256 nơi mất năm phút, pha xong ly cà phê vẫn chưa xong. Giờ chưa kịp mở nắp phích nước.

  function showAutoNote(left) {
    $('auto-name-row').hidden = !state.places.some(p => !p.name) && !naming;
    $('auto-name-note').textContent = !left ? '' : naming
      ? t('auto_name_left', { n: left, m: Math.max(1, Math.ceil(left * 1.1 / 60)) })
      : t('auto_name_todo', { n: left });
  }

  // Chỉ thay đúng con dấu vừa có tên, vẽ lại cả trang thì ai đang kéo dở sẽ chửi
  function refreshStamp(place) {
    const i = state.places.indexOf(place);
    const row = document.querySelector(`.location-item[data-idx="${i}"]:not(.dragging)`);
    if (row) row.replaceWith(stamp(place, i));
  }

  // Ô trống nét đứt: đất nền còn trống, bấm vô để xí chỗ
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
    showAutoNote(state.places.filter(p => !p.name && !nameless.has(p)).length);
  }

  function turnPage(by) {
    page += by;
    renderPlaces();
  }
  // Hộ chiếu thật hết trang phải lên phường xin đổi cuốn. Cuốn này cứ đi thoải mái.

  function addPlace(place) {
    state.places.push(place);
    $('add-location-input').value = '';
    page = Infinity; // lật cái rẹt tới trang cuối, chỗ con dấu còn ướt mực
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

  // Chọn file ở nút lớn: thay cả bộ
  function showIntroFiles(event) {
    state.introFiles = Array.from(event.target.files || []).slice(0, 3).map(file => ({ file, crop: Crop.fresh() }));
    $('media-preview').replaceChildren(...state.introFiles.map(mediaSlot));
  }

  // Một ô hình nhỏ: bấm vào hình để căn chỉnh, bấm "Đổi" để thay đúng tấm đó, mấy tấm kia không bị vạ lây
  function mediaSlot(item) {
    const slot = el('div', 'media-slot');
    const open = el('button', 'media-item');
    open.type = 'button';
    const canvas = el('canvas');
    canvas.width = 270;
    canvas.height = 480;
    const label = el('span', '', t('crop_open'));
    open.append(canvas, label);
    const paint = () => {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, 270, 480); // ảnh PNG trong suốt mà không lau bảng trước là thấy người cũ hiện về
      Crop.draw(ctx, item.media, item.crop, 270, 480);
      label.replaceChildren(t('crop_open'), el('small', '', t('sec_short', { s: num1(item.dur) })));
    };

    const picker = el('input');
    picker.type = 'file';
    picker.accept = 'image/*,video/*';
    picker.hidden = true;
    const swap = el('button', 'media-swap', t('media_swap'));
    swap.type = 'button';
    swap.addEventListener('click', () => picker.click());

    const use = file => {
      open.disabled = swap.disabled = true;
      item.ready = Crop.load(file).then(media => {
        Object.assign(item, { file, media, crop: Crop.fresh() }, Crop.span(media));
        paint();
      }).catch(e => {
        console.warn('Không đọc được', file.name, e);
        toast(t('err_media', { name: file.name }));
        if (item.media) return; // đổi hụt thì giữ tấm cũ, tình cũ không rủ cũng tới
        state.introFiles = state.introFiles.filter(x => x !== item);
        slot.remove();
      }).finally(() => { open.disabled = swap.disabled = false; });
    };

    picker.addEventListener('change', () => {
      if (picker.files[0]) use(picker.files[0]);
      picker.value = '';
    });
    open.addEventListener('click', async () => {
      const edited = await Crop.edit(item);
      if (edited) Object.assign(item, edited);
      const v = item.media.el;
      if (item.media.video && Math.abs(v.currentTime - item.from) > 0.02) { // quay về khung đầu của khúc đã cắt rồi hẵng chụp hình nhỏ
        v.addEventListener('seeked', paint, { once: true });
        v.currentTime = item.from;
      } else paint();
    });
    slot.append(open, swap, picker);
    use(item.file);
    return slot;
  }

  /* ========== Lộ trình (đi đâu về đâu khai hết) ========== */

  const defaultVehicle = km => km > 500 ? 'plane' : km > 100 ? 'car' : 'moto';

  // Ra khỏi nhà, la cà đủ chỗ, và (nếu bật) về nhà giữa các chuyến cho mẹ yên tâm.
  // Chỗ kế tiếp gần đây hơn gần nhà thì đi luôn một thể, về nhà rồi đi lại tốn xăng.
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

  // Đường thật từ OSRM. Rớt mạng hay phải lội biển thì trả null, engine tự bẻ cong cho có lệ.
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

  /* ========== Bãi giữ xe ========== */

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

  // Trả về danh sách xe, hoặc null nếu người ta quay xe thiệt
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

  /* ========== Dựng, xem, xuất, rồi đi khoe ========== */

  function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
    const hero = $('hero-clip');
    if (id === 'app-screen') hero.play().catch(() => {}); else hero.pause();
    scrollTo(0, 0);
  }

  function setBusy(busy) {
    $('btn-play').disabled = $('btn-export').disabled = busy;
  }

  // ratio = null thì giấu thanh tiến trình đi, coi như chưa có cuộc chờ đợi nào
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

  const num1 = n => (Math.round(n * 10) / 10).toLocaleString(window.currentLang);

  function showDuration() {
    const { total, intro, legs } = AnimationEngine.debug();
    if (!legs) return; // chưa dựng mà đã chọn độ dài, lo xa ghê
    $('info-legs').textContent = legs.length;
    $('info-sec').textContent = t('seconds', { s: Math.round(total - intro) });
    $('info-intro').textContent = intro ? t('plus_intro', { s: num1(intro) }) : ''; // tách riêng cho khỏi cãi nhau vụ chọn 30 mà ra 38
  }

  // Mỗi loại xe một hàng: hình xe, nút bớt, hệ số, nút thêm. Xe nào không đi thì khỏi điểm danh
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
    $('info-intro').textContent = '';
    setBusy(true);
    try {
      const stops = route.map((p, i) => ({ ...p, vehicle: vehicles[i] || 'plane' }));
      showProgress(0, t('status_routing'));
      await addRoads(stops);
      const totalKm = stops.reduce((sum, s) => sum + (s.km || 0), 0);
      $('info-km').textContent = Math.round(totalKm).toLocaleString('vi-VN') + ' km';
      await Promise.all(state.introFiles.map(item => item.ready));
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
      showError(e); // tạch rồi thì để nút xám, bấm Quay lại làm ván mới
    }
  }

  // sec = 0: kệ tool tự liệu cơm gắp mắm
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
    if ($('btn-play').disabled) return; // đang nấu, đừng mở nắp. Lát chín nó tự ăn theo số mới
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

  /* ========== Lộ trình mẫu (ước gì được đi thiệt) ========== */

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

  /* ========== Đấu dây điện, coi chừng giật ========== */

  function setMode(mode) {
    state.mode = mode;
    $('btn-dixa').setAttribute('aria-pressed', mode === 'dixa');
    $('btn-noithanh').setAttribute('aria-pressed', mode === 'noithanh');
  }

  setupSearch('home-input', 'home-suggestions', setHome);
  setupSearch('add-location-input', 'add-suggestions', addPlace);
  $('home-input').addEventListener('input', () => { state.home = null; }); // gõ lại là coi như dọn nhà, chọn lại từ đầu
  $('home-input').addEventListener('change', async () => {                 // gõ xong không thèm chọn thì tui chọn đại cái đầu
    const q = $('home-input').value.trim();
    if (state.home || !q) return;
    const [first] = await searchPlace(q);
    if (first && !state.home && $('home-input').value.trim() === q) setHome({ name: first.name, lat: first.lat, lng: first.lng });
  });
  $('add-location-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addTypedPlace(); } });

  // Lưu liền lúc bấm, đừng đợi sự kiện close: nó giờ dây thun, tới nơi thì người ta mở chỗ khác rồi
  $('place-dialog').querySelector('form').addEventListener('submit', () => {
    const name = $('place-name').value.trim();
    if (name !== opened.name) rename(opened, name);
  });
  $('place-dialog').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); }); // bấm ra ngoài là tự hiểu mà đóng

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { $('hero-clip').autoplay = false; $('hero-clip').pause(); }

  // Đổi tiếng thì mấy chỗ JS vẽ cũng phải vẽ lại, không là nửa Tây nửa ta
  const setLang = window.setLang;
  window.setLang = lang => { setLang(lang); renderPlaces(); showDuration(); renderPaces(); };

  window.onLocationsImported = places => {
    places.forEach(p => { p.name = myNames[spotKey(p)] || p.name; });
    state.places = state.places.concat(places);
    renderPlaces();
    if ($('auto-name').checked) autoName();
  };

  Object.assign(window, {
    turnPage, autoName,
    toast, setMode, loadSample, startGeneration, exportVideo, setClipDuration,
    addLocationFromInput: addTypedPlace,
    handleMediaUpload: showIntroFiles,
    playAnimation: () => AnimationEngine.play(),
    backToForm: () => { AnimationEngine.stop(); showScreen('app-screen'); }
  });

  renderPlaces();
})();
