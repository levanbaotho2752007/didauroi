// nammoadidaphat dung bug nua
/**
 * PlaceNames: thầy bói địa danh, đưa tọa độ là phán ra tên.
 * Bản cũ đi hỏi từng nhà, mỗi giây một câu, 256 nơi mất năm phút.
 * Bản này vác nguyên tấm bản đồ về (mảnh vector của OpenFreeMap, có sẵn tên quán tên đường) rồi tự dò, xong trong vài giây.
 */
;(function () {
  'use strict';

  const N = 2 ** 14;             // zoom 14: mảnh nhỏ nhất họ có, mỗi mảnh rộng cỡ 2,4 km
  const REACH = 130;             // mét. Xa hơn nữa mà nhận vơ thì kỳ
  const CDN = 'https://cdn.jsdelivr.net/npm/';

  // Chỗ to đùng thì ưu tiên hơn quán nước mía kế bên
  const FAMOUS = new Set(['school', 'college', 'hospital', 'place_of_worship', 'monument', 'attraction', 'museum', 'castle',
    'park', 'zoo', 'stadium', 'theme_park', 'aquarium', 'cinema', 'theatre', 'library', 'town_hall', 'lodging', 'grocery', 'beach']);
  // Không ai khoe "năm nay tui đi bãi giữ xe"
  const BORING = new Set(['bus', 'parking', 'bicycle_parking', 'atm', 'toilets', 'waste_basket', 'recycling', 'gate', 'bollard', 'post', 'telephone', 'fuel']);
  const NOT_STREET = /ferry|construction|rail|transit|aerialway/;

  const tileX = lng => (lng + 180) / 360 * N;
  const tileY = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N;
  const metersPerTile = lat => 40075017 * Math.cos(lat * Math.PI / 180) / N;

  // Nơi nằm sát mép thì phải ngó luôn mảnh hàng xóm
  function tilesAround(p) {
    const x = tileX(p.lng), y = tileY(p.lat), r = REACH / metersPerTile(p.lat);
    return [...new Set([-r, r].flatMap(dx => [-r, r].map(dy => Math.floor(x + dx) + '/' + Math.floor(y + dy))))];
  }

  // Khoảng cách từ gốc tọa độ tới đoạn thẳng a-b, toán lớp 10 trả thù
  function toSegment(ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const k = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    return Math.hypot(ax + k * dx, ay + k * dy);
  }

  // Ưu tiên tên mình đọc được. Có người điền nguyên bài đánh giá quán vô ô tên, dài quá 45 chữ cái là bỏ
  function pickName(props) {
    const names = [props['name:' + window.currentLang], props.name, props['name:latin'], props['name:en']];
    const name = names.find(n => n && /\p{Script=Latin}/u.test(n)) || '';
    return name.length <= 45 ? name.trim() : '';
  }

  // Đọc một mảnh, chỉ giữ những thứ có tên
  function readTile(tile, x, y) {
    const read = layer => {
      const l = tile.layers[layer], out = [];
      for (let i = 0; l && i < l.length; i++) {
        const f = l.feature(i), name = pickName(f.properties);
        if (!name) continue;
        out.push({ name, kind: f.properties.class || '', lines: f.loadGeometry().map(line => line.map(q => [x + q.x / l.extent, y + q.y / l.extent])) });
      }
      return out;
    };
    return { poi: read('poi'), street: read('transportation_name'), area: read('place') };
  }

  // Thứ tự tin tưởng: quán xá, địa điểm → tên đường → tên khu. Không có gì thì trả chuỗi rỗng, thà im còn hơn nói bậy
  function guess(p, tiles) {
    const px = tileX(p.lng), py = tileY(p.lat), m = metersPerTile(p.lat);
    const nearest = (layer, limit, allowed, weight = () => 1) => {
      let best = '', bestScore = Infinity;
      tiles.forEach(tile => tile[layer].forEach(f => {
        if (!allowed(f.kind)) return;
        const d = m * Math.min(...f.lines.map(line => line.length < 2
          ? Math.hypot(line[0][0] - px, line[0][1] - py)
          : Math.min(...line.slice(1).map((b, i) => toSegment(line[i][0] - px, line[i][1] - py, b[0] - px, b[1] - py)))));
        const score = d * weight(f.kind);
        if (score <= limit && score < bestScore) { bestScore = score; best = f.name; }
      }));
      return best;
    };
    return nearest('poi', 70, k => !BORING.has(k), k => FAMOUS.has(k) ? 0.55 : 1)
      || nearest('street', REACH, k => !NOT_STREET.test(k))
      || nearest('area', 1200, k => /neighbourhood|suburb|quarter|village|hamlet|isolated|island/.test(k));
  }

  // Tra cả danh sách. onName(nơi, tên) gọi cho từng nơi tìm được; alive() trả false thì nghỉ giữa chừng.
  async function find(places, onName, alive) {
    const [{ VectorTile }, pbf, info] = await Promise.all([
      import(CDN + '@mapbox/vector-tile@2.0.5/+esm'),
      import(CDN + 'pbf@4.0.1/+esm'),
      fetch('https://tiles.openfreemap.org/planet').then(r => r.json())
    ]);
    const url = info.tiles[0].replace('{z}', 14);
    const waiting = places.map(p => ({ p, keys: tilesAround(p) }));
    const queue = [...new Set(waiting.flatMap(w => w.keys))], loaded = new Map();

    const worker = async () => {
      while (queue.length && alive()) {
        const key = queue.shift(), [x, y] = key.split('/').map(Number);
        try {
          const r = await fetch(url.replace('{x}', x).replace('{y}', y));
          if (!r.ok) throw new Error('HTTP ' + r.status);
          loaded.set(key, readTile(new VectorTile(new pbf.default(await r.arrayBuffer())), x, y));
        } catch (e) {
          console.warn('Rách mất một mảnh bản đồ', key, e);
          loaded.set(key, null);
        }
        // Nơi nào đủ mảnh thì phán liền, khỏi chờ cả làng
        for (let i = waiting.length - 1; i >= 0; i--) {
          const w = waiting[i];
          if (!w.keys.every(k => loaded.has(k))) continue;
          waiting.splice(i, 1);
          const name = guess(w.p, w.keys.map(k => loaded.get(k)).filter(Boolean));
          if (name) onName(w.p, name);
        }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]); // chủ quán dặn tối đa bốn người bưng một lượt
  }

  window.PlaceNames = { find };
})();
