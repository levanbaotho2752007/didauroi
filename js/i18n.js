// nammoadidaphat dung bug nua
// Phiên dịch viên Việt / Anh, làm không công. Dùng: setLang('en'), t('total_distance', { km: 120 }), currentLang
(function () {
    const STRINGS = {
        vi: {
            app_title: 'Đi Đâu Rồi?',
            app_subtitle: 'Nhập những nơi bạn đã đi, nhận về một clip bản đồ dọc để đăng TikTok. Miễn phí, dựng ngay trên máy bạn.',

            mode_dixa: 'Đi xa',
            mode_dixa_desc: 'Tỉnh khác, nước khác',
            mode_noithanh: 'Nội thành',
            mode_noithanh_desc: 'Trong phố, tỉnh gần',

            label_home: 'Bạn ở đâu?',
            placeholder_home: 'Ví dụ: Sài Gòn, Hà Nội, Cần Thơ',
            label_locations: 'Những nơi bạn đã đi',
            placeholder_add: 'Thêm nơi đã đi',
            btn_add: 'Thêm',
            btn_import: 'Nhập từ file Google Maps (JSON)',

            label_customize: 'Chỉnh clip của bạn',
            label_opening_text: 'Chữ mở đầu',
            label_closing_text: 'Chữ kết thúc',
            label_closing_hint: 'Hiện ở cuối clip, ngay trên link web',
            label_route_color: 'Màu tuyến đường',
            label_year: 'Năm',
            label_end_badge: 'Màn hình kết thúc',
            end_badge_stats: 'Thống kê km',
            end_badge_custom: 'Tùy chỉnh text',
            end_badge_both: 'Cả hai',
            end_stats: 'Thống kê km',
            end_custom: 'Tùy chỉnh text',
            end_both: 'Cả hai',
            placeholder_custom_end: 'Ví dụ: Hẹn gặp lại năm sau',
            label_intro_media: 'Ảnh hoặc video mở đầu (tối đa 3)',

            btn_generate: 'Dựng clip',
            btn_sample: 'Thử với lộ trình mẫu',
            btn_back: 'Quay lại',
            preview_title: 'Clip của bạn',
            btn_play: 'Xem lại',
            btn_export: 'Lưu clip về máy',
            export_processing: 'Đang xử lý...',
            export_done: 'Xong! Đang tải xuống...',
            status_elapsed: '⏱ {s}s',

            branding: 'Đi Đâu Rồi',
            km_comparison: 'Bằng {n} lần chiều dài Việt Nam',
            total_distance: 'Tổng: {km} km',

            err_no_home: 'Vui lòng nhập vị trí của bạn',
            err_no_locations: 'Thêm ít nhất 1 địa điểm',
            err_geocode_fail: 'Không tìm thấy địa điểm',
            status_geocoding: 'Đang tìm tọa độ...',
            status_routing: 'Đang tính đường...',
            status_rendering: 'Đang render...',
            places: 'nơi',
            transport_title: 'Chọn phương tiện mỗi chặng',
            transport_confirm: 'Dựng {n} chặng', transport_all: 'Đổi hết thành',
            vehicle_plane: 'Máy bay', vehicle_car: 'Ô tô', vehicle_moto: 'Xe máy', vehicle_bicycle: 'Xe đạp', vehicle_train: 'Tàu hỏa', vehicle_boat: 'Thuyền',
            places_count: '{n} nơi', visited: 'ghé {n} lần', remove_place: 'Xóa {name}',
            made_by: 'Làm clip này tại', site_url: 'levanbaotho2752007.github.io/didauroi',
            label_pace: 'Mỗi chặng chiếu bao lâu', pace_hint: 'Số càng lớn, xe đó đi càng lâu.', pace_less: '{name} nhanh hơn', pace_more: '{name} lâu hơn',
            label_return_home: 'Quay về nhà giữa các chuyến',
            label_extras: 'Hiện tháng (khi nhập từ Google Maps JSON)',
            status_loading_map: 'Đang tải ảnh vệ tinh...',
            export_eta: 'Đang dựng video, còn khoảng {s} giây ·',
            seconds: '{s} giây', info_home: 'Xuất phát', info_km: 'Đã đi', info_legs: 'Số chặng', zoom_hint: 'Chạm vào ảnh để xem to',
            auto_name: 'Tự đặt tên theo gợi ý', map_credit: 'Tên và bản đồ:', auto_name_fast: 'Đang tra tên trên bản đồ, chờ vài giây...', auto_name_todo: '{n} nơi chưa có tên', auto_name_left: 'Đang đặt tên, còn {n} nơi, khoảng {m} phút', auto_name_fail: 'Máy chủ bản đồ đang bận, lát nữa tick lại để chạy tiếp',
            crop_open: 'Căn chỉnh', photo_time: 'Hiện', sec_short: '{s} giây', trim_text: 'Lấy {s} giây, từ {a} đến {b}', trim_play: 'Phát thử', trim_stop: 'Dừng', trim_from: 'Điểm bắt đầu', trim_to: 'Điểm kết thúc', media_swap: 'Đổi ảnh, video', crop_title: 'Căn chỉnh', crop_hint: 'Kéo để dời, chụm hai ngón để phóng to', crop_zoom: 'Phóng', crop_turn: 'Xoay', crop_fit: 'Vừa khung', crop_reset: 'Đặt lại', crop_ok: 'Xong', btn_cancel: 'Hủy', crop_title_zone: 'Chữ mở đầu nằm ở đây',
            err_media: 'Không đọc được {name}', duration_hint: 'Không bao gồm ảnh và clip mở đầu', plus_intro: 'chưa tính {s} giây ảnh, clip mở đầu',
            place_name: 'Tên nơi này', place_name_hint: 'Ví dụ: Trường, Nhà ngoại', use_name: 'Dùng tên: {name}', open_gmap: 'Mở trong Google Maps',
            btn_close: 'Đóng', btn_save_name: 'Lưu tên', from_home: 'Cách nhà {km} km',
            next_stamp: 'Dấu tiếp theo', page_prev: 'Trang trước', page_next: 'Trang sau', page_now: 'Trang {a}/{b}',
            err_export_unsupported: 'Trình duyệt không hỗ trợ xuất video. Hãy cập nhật iOS hoặc dùng Chrome.',
            stat_places: 'ĐỊA ĐIỂM', stat_flights: 'CHUYẾN BAY', stat_trips: 'CHUYẾN ĐI',
            stat_countries: 'QUỐC GIA &\nVÙNG LÃNH THỔ', stat_km: 'KM', stat_laps: 'vòng Trái Đất',
            month_label: 'Tháng {n}',
            stamp_sub: 'HỘ CHIẾU {year}  •  {km} KM',
            label_duration: 'Độ dài clip', duration_auto: 'Tự động', duration_custom: 'Số giây',
            unnamed: 'Nơi chưa rõ tên', east_sea: 'BIỂN ĐÔNG',
            stat_local_trips: 'chuyến loanh quanh', end_detail: '{trips} chuyến  •  {countries} quốc gia',
            badge_regular: 'Khách quen {name}', badge_local: 'Thổ địa {name}',
            end_footer: 'Làm clip của bạn tại levanbaotho2752007.github.io/didauroi',
            credit: 'Ảnh: NASA, Esri'
        },
        en: {
            app_title: 'Where Did You Go?',
            app_subtitle: 'List the places you went and get a vertical map clip for TikTok. Free, and made right on your device.',

            mode_dixa: 'Long trip',
            mode_dixa_desc: 'Other provinces, countries',
            mode_noithanh: 'Local',
            mode_noithanh_desc: 'In-city, nearby',

            label_home: 'Where are you based?',
            placeholder_home: 'e.g. Saigon, Hanoi, Can Tho',
            label_locations: "Places you've been",
            placeholder_add: 'Add a place to stamp',
            btn_add: 'Add',
            btn_import: 'Import a Google Maps file (JSON)',

            label_customize: 'Customize your clip',
            label_opening_text: 'Opening text',
            label_closing_text: 'Closing text',
            label_closing_hint: 'Shown at the end, right above the site link',
            label_route_color: 'Route color',
            label_year: 'Year',
            label_end_badge: 'End screen',
            end_badge_stats: 'KM stats',
            end_badge_custom: 'Custom text',
            end_badge_both: 'Both',
            end_stats: 'KM stats',
            end_custom: 'Custom text',
            end_both: 'Both',
            placeholder_custom_end: 'e.g. See you next year',
            label_intro_media: 'Intro photos/videos (max 3)',

            btn_generate: 'Build video',
            btn_sample: 'Try a sample route',
            btn_back: 'Back',
            preview_title: 'Your clip',
            btn_play: 'Replay',
            btn_export: 'Save clip',
            export_processing: 'Processing...',
            export_done: 'Done! Downloading...',
            status_elapsed: '⏱ {s}s',

            branding: 'Where Did You Go',
            km_comparison: 'Equal to {n}x the length of Vietnam',
            total_distance: 'Total: {km} km',

            err_no_home: 'Please enter your location',
            err_no_locations: 'Add at least 1 place',
            err_geocode_fail: 'Location not found',
            status_geocoding: 'Finding coordinates...',
            status_routing: 'Calculating routes...',
            status_rendering: 'Rendering...',
            places: 'places',
            transport_title: 'Choose transport for each leg',
            transport_confirm: 'Build {n} legs', transport_all: 'Set all to',
            vehicle_plane: 'Plane', vehicle_car: 'Car', vehicle_moto: 'Motorbike', vehicle_bicycle: 'Bicycle', vehicle_train: 'Train', vehicle_boat: 'Boat',
            places_count: '{n} places', visited: 'visited {n} times', remove_place: 'Remove {name}',
            made_by: 'Made at', site_url: 'levanbaotho2752007.github.io/didauroi',
            label_pace: 'Time per leg', pace_hint: 'A bigger number means that vehicle takes longer.', pace_less: '{name} faster', pace_more: '{name} slower',
            label_return_home: 'Return home between trips',
            label_extras: 'Show month (Google Maps JSON imports)',
            status_loading_map: 'Loading satellite imagery...',
            export_eta: 'Building video, about {s}s left ·',
            seconds: '{s} seconds', info_home: 'From', info_km: 'Travelled', info_legs: 'Legs', zoom_hint: 'Tap the picture to enlarge',
            auto_name: 'Use suggested names', map_credit: 'Names and maps:', auto_name_fast: 'Looking up names, a few seconds...', auto_name_todo: '{n} places have no name', auto_name_left: 'Naming places, {n} left, about {m} min', auto_name_fail: 'The map server is busy. Tick again later to continue',
            crop_open: 'Adjust', photo_time: 'Show for', sec_short: '{s}s', trim_text: 'Use {s}s, from {a} to {b}', trim_play: 'Play', trim_stop: 'Stop', trim_from: 'Start point', trim_to: 'End point', media_swap: 'Replace', crop_title: 'Adjust', crop_hint: 'Drag to move, pinch to zoom', crop_zoom: 'Zoom', crop_turn: 'Rotate', crop_fit: 'Fit all', crop_reset: 'Reset', crop_ok: 'Done', btn_cancel: 'Cancel', crop_title_zone: 'Opening text goes here',
            err_media: 'Could not read {name}', duration_hint: 'Not counting the intro photos and videos', plus_intro: 'plus {s}s of intro photos and videos',
            place_name: 'Name of this place', place_name_hint: 'e.g. School, Grandma\'s house', use_name: 'Use name: {name}', open_gmap: 'Open in Google Maps',
            btn_close: 'Close', btn_save_name: 'Save name', from_home: '{km} km from home',
            next_stamp: 'Next stamp', page_prev: 'Previous', page_next: 'Next', page_now: 'Page {a}/{b}',
            err_export_unsupported: 'This browser cannot export video. Update iOS or use Chrome.',
            stat_places: 'PLACES', stat_flights: 'FLIGHTS', stat_trips: 'TRIPS',
            stat_countries: 'COUNTRIES &\nTERRITORIES', stat_km: 'KM', stat_laps: 'laps around Earth',
            month_label: 'Month {n}',
            stamp_sub: 'PASSPORT {year}  •  {km} KM',
            label_duration: 'Clip length', duration_auto: 'Auto', duration_custom: 'Seconds',
            unnamed: 'Unnamed place', east_sea: 'EAST SEA',
            stat_local_trips: 'trips around town', end_detail: '{trips} trips  •  {countries} countries',
            badge_regular: '{name} regular', badge_local: '{name} local',
            end_footer: 'Make yours at levanbaotho2752007.github.io/didauroi',
            credit: 'Imagery: NASA, Esri'
        }
    };

    let lang = 'vi';

    // Thiếu key thì in luôn key ra màn hình, quê một cục cho nhớ mà sửa
    function t(key, params = {}) {
        const text = STRINGS[lang][key] ?? key;
        return text.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match);
    }

    function setLang(next) {
        if (!STRINGS[next]) return;
        lang = next;
        // localStorage bị chặn thì thôi, lần sau chọn lại, có mất miếng thịt nào đâu
        try { localStorage.setItem('lang', lang); } catch (e) {}

        document.documentElement.lang = lang;
        document.querySelectorAll('[data-i18n]').forEach(el => {
            el.textContent = t(el.dataset.i18n);
        });
        document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
            el.placeholder = t(el.dataset.i18nPlaceholder);
        });
        document.querySelectorAll('[data-i18n-label]').forEach(el => {
            el.setAttribute('aria-label', t(el.dataset.i18nLabel));
        });
        document.getElementById('btn-vi')?.setAttribute('aria-pressed', lang === 'vi');
        document.getElementById('btn-en')?.setAttribute('aria-pressed', lang === 'en');
    }

    window.t = t;
    window.setLang = setLang;
    Object.defineProperty(window, 'currentLang', { get: () => lang });

    // Script nằm chót <body> nên DOM tới đủ rồi, khỏi điểm danh
    let saved;
    try { saved = localStorage.getItem('lang'); } catch (e) {}
    setLang(STRINGS[saved] ? saved : 'vi');
})();
