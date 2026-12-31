/**
 * Shared data types cho toàn bộ app.
 * Mọi module đều dùng chung format này.
 */

// Một địa điểm đã geocode xong
// { name: "Hà Nội", lat: 21.028, lng: 105.854, label: "Nhà" }
//
// Một đoạn route giữa 2 điểm
// { from: Location, to: Location, distanceKm: 110, coords: [[lng,lat], ...] }
//
// Config người dùng nhập
// {
//   mode: 'dixa' | 'noithanh',
//   home: Location,
//   locations: Location[],
//   openingText: '2026 đi đâu rồi?',
//   closingText: '',
//   routeColor: '#ffffff',
//   year: 2026,
//   endBadge: 'stats' | 'custom' | 'both',
//   customEndText: '',
//   introMedia: File[],
//   lang: 'vi' | 'en'
// }
//
// Không cần class hay constructor — plain objects là đủ.
