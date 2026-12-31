// nammoadidaphat dung bug nua
/**
 * VehicleModels: gara tự ráp máy bay, ô tô, xe máy, xe đạp, tàu hỏa, thuyền. Chưa đăng kiểm.
 * Quy ước: mũi xe hướng -Z, trời là +Y, dài cỡ 1 đơn vị. Ráp ngược là xe chạy lùi cả clip.
 */
;(function () {
  'use strict';

  var WHITE = 0xf1f1f3, GREY = 0xb9bcc2, DARK = 0x17191d, BLUE = 0x2f6fe4, RED = 0xd33a34;
  var cache = {};

  function mat(color) { return new THREE.MeshLambertMaterial({ color: color, side: THREE.DoubleSide }); }
  function mesh(geo, color, x, y, z) {
    var m = new THREE.Mesh(geo, mat(color));
    m.position.set(x || 0, y || 0, z || 0);
    return m;
  }
  function box(w, h, l, color, x, y, z) { return mesh(new THREE.BoxGeometry(w, h, l), color, x, y, z); }
  // Khối tròn xoay dọc trục Z, như nặn đồ gốm Bát Tràng; profile: [[z, bán kính], ...]
  function lathe(profile, color, x, y, z) {
    var g = new THREE.LatheGeometry(profile.map(function (p) { return new THREE.Vector2(p[1], p[0]); }), 28);
    return mesh(g.rotateX(Math.PI / 2), color, x, y, z);
  }
  // Tấm phẳng có độ dày, vẽ theo mặt XZ (nhìn từ trên xuống), cắt như cắt bánh chưng
  function plate(points, thick, color, y) {
    var s = new THREE.Shape(points.map(function (p) { return new THREE.Vector2(p[0], p[1]); }));
    var g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
    return mesh(g.rotateX(Math.PI / 2), color, 0, y, 0);
  }
  function mirror(pts) { return pts.map(function (p) { return [-p[0], p[1]]; }); }
  // Thân xe bo góc cho đỡ cấn
  function rounded(w, h, l, r, color, y, z) {
    var s = new THREE.Shape(), x = w / 2, b = l / 2;
    s.moveTo(-x + r, -b); s.lineTo(x - r, -b); s.quadraticCurveTo(x, -b, x, -b + r);
    s.lineTo(x, b - r); s.quadraticCurveTo(x, b, x - r, b); s.lineTo(-x + r, b);
    s.quadraticCurveTo(-x, b, -x, b - r); s.lineTo(-x, -b + r); s.quadraticCurveTo(-x, -b, -x + r, -b);
    var bev = Math.min(h * 0.35, 0.03);
    var g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * bev, bevelThickness: bev, bevelSize: bev, bevelSegments: 3 });
    return mesh(g.rotateX(Math.PI / 2), color, 0, y - bev, z); // y là cao độ mặt trên
  }
  function wheel(r, w, x, y, z) {
    return mesh(new THREE.CylinderGeometry(r, r, w, 20).rotateZ(Math.PI / 2), DARK, x, y, z);
  }
  function rod(a, b, r, color) {
    var va = new THREE.Vector3().fromArray(a), vb = new THREE.Vector3().fromArray(b), d = vb.clone().sub(va);
    var m = mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), color);
    m.position.copy(va).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
  }

  var BUILD = {
    plane: function (g) {
      g.add(lathe([[-0.5, 0], [-0.49, 0.018], [-0.465, 0.034], [-0.42, 0.048], [-0.36, 0.054], [0.2, 0.054], [0.33, 0.042], [0.44, 0.022], [0.5, 0.008]], WHITE));
      var wing = [[0.04, -0.12], [0.2, 0.0], [0.47, 0.155], [0.485, 0.2], [0.2, 0.1], [0.04, 0.12]];
      var tail = [[0.01, 0.36], [0.17, 0.445], [0.175, 0.485], [0.01, 0.455]];
      [wing, mirror(wing)].forEach(function (w) { g.add(plate(w, 0.012, WHITE, -0.012)); });
      [tail, mirror(tail)].forEach(function (w) { g.add(plate(w, 0.01, WHITE, 0.015)); });
      // Đuôi đứng
      var fin = new THREE.Shape([[0.32, 0.03], [0.44, 0.17], [0.49, 0.17], [0.47, 0.02]].map(function (p) { return new THREE.Vector2(p[0], p[1]); }));
      g.add(mesh(new THREE.ExtrudeGeometry(fin, { depth: 0.012, bevelEnabled: false }).rotateY(-Math.PI / 2), BLUE, 0.006, 0, 0));
      [-1, 1].forEach(function (s) {
        // Động cơ: vỏ xám, miệng đen thui, chưa đi nha sĩ
        g.add(lathe([[-0.07, 0.026], [-0.06, 0.031], [0.02, 0.03], [0.06, 0.018]], GREY, s * 0.165, -0.045, -0.05));
        g.add(lathe([[-0.071, 0], [-0.071, 0.027]], DARK, s * 0.165, -0.045, -0.052));
        g.add(rod([s * 0.478, -0.018, 0.175], [s * 0.5, 0.04, 0.215], 0.007, WHITE)); // cánh lượn đầu cánh
        g.add(box(0.026, 0.012, 0.03, DARK, s * 0.017, 0.04, -0.435)); // kính buồng lái, chưa dán phim
      });
    },

    train: function (g) {
      // 4 toa tàu cao tốc, mũi nhọn cho lẹ. Ước gì Bắc Nam có thiệt
      for (var i = 0; i < 4; i++) {
        var z = -0.37 + i * 0.25;
        g.add(rounded(0.11, 0.12, 0.215, 0.012, WHITE, 0.06, z));
        g.add(box(0.016, 0.004, 0.17, BLUE, 0, 0.062, z));
        if (i) {
          g.add(box(0.055, 0.012, 0.05, GREY, 0, 0.066, z - 0.03));
          g.add(box(0.1, 0.09, 0.02, DARK, 0, 0, z - 0.125));
        }
        [-1, 1].forEach(function (s) { g.add(box(0.004, 0.03, 0.2, DARK, s * 0.086, 0.02, z)); });
      }
      var nose = lathe([[-0.12, 0], [-0.115, 0.02], [-0.09, 0.045], [-0.04, 0.066], [0, 0.074]], WHITE, 0, -0.005, -0.48);
      nose.scale.set(1.1, 0.85, 1);
      g.add(nose);
      var glass = lathe([[-0.075, 0], [-0.06, 0.035], [-0.02, 0.05], [0, 0.03]], DARK, 0, 0.022, -0.49);
      g.add(glass);
    },

    car: function (g) {
      g.add(rounded(0.36, 0.15, 0.88, 0.09, WHITE, 0.05, 0));
      g.add(rounded(0.31, 0.12, 0.48, 0.07, DARK, 0.16, 0.06));   // khoang kính
      g.add(rounded(0.26, 0.05, 0.25, 0.04, WHITE, 0.185, 0.05)); // nóc
      g.add(box(0.13, 0.006, 0.22, BLUE, 0, 0.056, -0.34));       // sọc nắp ca-pô
      [-1, 1].forEach(function (s) {
        g.add(wheel(0.085, 0.05, s * 0.2, -0.09, -0.27));
        g.add(wheel(0.085, 0.05, s * 0.2, -0.09, 0.27));
        g.add(box(0.09, 0.035, 0.03, 0xfff2b8, s * 0.13, 0.0, -0.465));
        g.add(box(0.09, 0.035, 0.03, RED, s * 0.13, 0.01, 0.465));
        g.add(box(0.05, 0.03, 0.03, WHITE, s * 0.225, 0.08, -0.14));
      });
    },

    moto: function (g) {
      // Xe tay ga: bánh, sàn để chân, yên, ghi-đông, yếm
      g.add(wheel(0.13, 0.07, 0, -0.1, -0.36)); g.add(wheel(0.13, 0.08, 0, -0.1, 0.32));
      g.add(rounded(0.2, 0.17, 0.4, 0.09, WHITE, 0.08, 0.24));
      g.add(rounded(0.17, 0.06, 0.4, 0.08, DARK, 0.14, 0.17));
      g.add(rounded(0.2, 0.05, 0.26, 0.04, GREY, -0.07, -0.08));
      g.add(rounded(0.21, 0.24, 0.13, 0.06, WHITE, 0.12, -0.27));
      g.add(rod([0, 0.1, -0.29], [0, 0.2, -0.25], 0.025, GREY));
      g.add(rod([-0.23, 0.2, -0.22], [0.23, 0.2, -0.22], 0.017, DARK));
      g.add(rounded(0.12, 0.07, 0.1, 0.04, BLUE, 0.23, -0.27));
      g.add(box(0.09, 0.04, 0.03, 0xfff2b8, 0, 0.17, -0.34));
      g.add(box(0.13, 0.04, 0.03, RED, 0, 0.03, 0.47));
      [-1, 1].forEach(function (s) { g.add(rod([s * 0.16, 0.2, -0.22], [s * 0.2, 0.28, -0.24], 0.008, DARK)); g.add(box(0.07, 0.035, 0.012, GREY, s * 0.21, 0.29, -0.24)); });
    },

    bicycle: function (g) {
      [-0.3, 0.3].forEach(function (z) {
        g.add(mesh(new THREE.TorusGeometry(0.2, 0.02, 10, 36).rotateY(Math.PI / 2), DARK, 0, -0.05, z));
        for (var a = 0; a < 6; a++) {
          var y = Math.cos(a * Math.PI / 6) * 0.19, w = Math.sin(a * Math.PI / 6) * 0.19;
          g.add(rod([0, -0.05 - y, z - w], [0, -0.05 + y, z + w], 0.004, GREY));
        }
      });
      var seat = [0, 0.19, 0.12], crank = [0, -0.07, 0.03], head = [0, 0.17, -0.2];
      [[seat, crank], [crank, head], [[0, 0.15, 0.1], head], [crank, [0, -0.05, 0.3]], [[0, 0.13, 0.1], [0, -0.05, 0.3]]].forEach(function (p) { g.add(rod(p[0], p[1], 0.022, BLUE)); });
      g.add(rod([0, 0.24, -0.18], [0, -0.05, -0.3], 0.018, WHITE));
      g.add(rod([-0.2, 0.25, -0.17], [0.2, 0.25, -0.17], 0.016, WHITE));
      [-1, 1].forEach(function (s) { g.add(rod([s * 0.2, 0.25, -0.17], [s * 0.2, 0.25, -0.08], 0.02, DARK)); g.add(box(0.07, 0.015, 0.05, DARK, s * 0.08, -0.07 + s * 0.05, 0.03)); });
      g.add(rounded(0.11, 0.04, 0.17, 0.04, DARK, 0.23, 0.13));
    },

    boat: function (g) {
      var hull = [[0, -0.5], [0.09, -0.36], [0.15, -0.15], [0.16, 0.3], [0.13, 0.46], [-0.13, 0.46], [-0.16, 0.3], [-0.15, -0.15], [-0.09, -0.36]];
      g.add(plate(hull, 0.1, WHITE, 0.02));
      g.add(plate(hull.map(function (p) { return [p[0] * 0.96, p[1] * 0.97]; }), 0.05, BLUE, -0.08));
      g.add(plate(hull.map(function (p) { return [p[0] * 0.8, p[1] * 0.86]; }), 0.006, 0xc79a63, 0.027)); // boong gỗ
      g.add(rounded(0.2, 0.1, 0.36, 0.04, WHITE, 0.12, 0.1));
      g.add(rounded(0.17, 0.02, 0.05, 0.01, DARK, 0.11, -0.1));
      g.add(rounded(0.15, 0.07, 0.17, 0.03, WHITE, 0.19, 0.1));
      g.add(rod([0, 0.18, 0.2], [0, 0.26, 0.22], 0.03, BLUE));
    }
  };

  window.VehicleModels = {
    // Chiều dài hiển thị (pixel trên khung 720) — máy bay sải cánh rộng nên lớn nhất
    SIZE: { plane: 128, train: 112, car: 82, moto: 88, bicycle: 92, boat: 96 },
    get: function (type) {
      if (!cache[type]) {
        var inner = new THREE.Group();
        BUILD[type](inner);
        // Xe hai bánh nhìn từ trên rất mảnh: cho nghiêng để thấy được dáng xe
        inner.rotation.z = { bicycle: 0.85, moto: 0.5 }[type] || 0;
        cache[type] = new THREE.Group().add(inner);
      }
      return cache[type];
    }
  };
})();
