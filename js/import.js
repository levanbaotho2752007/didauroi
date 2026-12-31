// nammoadidaphat dung bug nua
// Đọc file JSON Timeline của Google Maps thành danh sách [{ name, lat, lng }]
(function () {
    const MERGE_KM = 0.5;

    function distanceKm(a, b) {
        const rad = Math.PI / 180;
        const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
            Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
        return 12742 * Math.asin(Math.sqrt(h));
    }

    // Gom cả 3 định dạng về chung { name, lat, lng, time }
    function readPoints(data) {
        const points = [];
        const add = (lat, lng, time, name, visits = 0) => {
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
            if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return;
            points.push({
                // Chỉ lấy tên địa điểm, bỏ phần địa chỉ sau dấu phẩy
                name: typeof name === 'string' ? name.split(',')[0].trim() : '',
                lat,
                lng,
                visits, // chỉ đếm bản ghi "ghé thăm"; Records.json là dấu vết GPS thô nên không đếm
                time: Date.parse(time) || Number(time) || 0 // ISO hoặc mili giây
            });
        };

        // Records.json
        for (const p of data.locations || []) {
            add(p?.latitudeE7 / 1e7, p?.longitudeE7 / 1e7, p?.timestamp || p?.timestampMs);
        }

        // Semantic Location History (mỗi tháng một file)
        for (const item of data.timelineObjects || []) {
            const visit = item?.placeVisit;
            const loc = visit?.location;
            if (!loc) continue;
            add(loc.latitudeE7 / 1e7, loc.longitudeE7 / 1e7,
                visit.duration?.startTimestamp || visit.duration?.startTimestampMs, loc.name, 1);
        }

        // Timeline xuất từ điện thoại (bản iOS là một mảng, tọa độ dạng "geo:lat,lng")
        const segments = Array.isArray(data) ? data : data.semanticSegments || [];
        for (const seg of segments) {
            const place = seg?.visit?.topCandidate?.placeLocation;
            const text = typeof place === 'string' ? place : place?.latLng;
            const match = /(-?\d+(?:\.\d+)?)°?\s*,\s*(-?\d+(?:\.\d+)?)/.exec(text || '');
            if (match) add(Number(match[1]), Number(match[2]), seg.startTime, place.name, 1);
        }

        return points;
    }

    // Gộp các điểm cách nhau dưới 500m, ưu tiên điểm có tên.
    // Chia bản đồ thành ô 0.01 độ để file Records.json lớn không bị treo máy.
    // shortcut: trên vĩ độ 63 hoặc sát kinh tuyến 180 có thể sót điểm trùng.
    function mergeNearby(points) {
        const cells = new Map();
        const kept = [];

        for (const p of points) {
            const row = Math.floor(p.lat * 100);
            const col = Math.floor(p.lng * 100);
            let same;
            for (let i = -1; i <= 1 && !same; i++) {
                for (let j = -1; j <= 1 && !same; j++) {
                    same = cells.get(`${row + i},${col + j}`)?.find(q => distanceKm(p, q) <= MERGE_KM);
                }
            }

            if (!same) {
                const key = `${row},${col}`;
                if (!cells.has(key)) cells.set(key, []);
                cells.get(key).push(p);
                kept.push(p);
            } else {
                same.visits += p.visits;
                if (!same.name && p.name) Object.assign(same, { name: p.name, lat: p.lat, lng: p.lng });
            }
        }

        return kept;
    }

    function parseGoogleMapsJson(jsonString) {
        try {
            const points = readPoints(JSON.parse(jsonString));
            points.sort((a, b) => a.time - b.time);
            return mergeNearby(points).map(function (p) {
                var result = { name: p.name, lat: p.lat, lng: p.lng, count: p.visits };
                // Giữ lại tháng từ timestamp để hiển thị month label
                if (p.time > 0) {
                    var d = new Date(p.time);
                    if (!isNaN(d.getTime())) {
                        result.month = d.getMonth() + 1;
                        result.date = d.toISOString();
                    }
                }
                return result;
            });
        } catch (e) {
            console.warn('Không đọc được file JSON:', e);
            return [];
        }
    }

    async function handleJsonImport(event) {
        const input = event.target;
        const file = input.files?.[0];
        if (!file) return;

        const en = window.currentLang === 'en';
        try {
            const locations = parseGoogleMapsJson(await file.text());
            if (!locations.length) {
                window.toast(en ? 'No places found in this file' : 'Không tìm thấy địa điểm nào trong file');
                return;
            }
            window.onLocationsImported(locations);
            window.toast(en ? `Imported ${locations.length} places` : `Đã nhập ${locations.length} địa điểm`);
        } catch (e) {
            console.error(e);
            window.toast(en ? 'Could not import this file' : 'Không nhập được file này');
        } finally {
            input.value = ''; // để chọn lại đúng file đó vẫn chạy
        }
    }

    window.parseGoogleMapsJson = parseGoogleMapsJson;
    window.handleJsonImport = handleJsonImport;
})();
