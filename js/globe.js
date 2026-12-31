// nammoadidaphat dung bug nua
/**
 * Globe: quả địa cầu 3D (Three.js). Hội Trái Đất phẳng vui lòng thoát ra giùm.
 * Nguyên tắc: đưa gì vẽ nấy, không có animation lén lút sau lưng,
 * nhờ vậy bản xem trước với bản MP4 giống nhau như hai giọt trà đá.
 * Bán kính Trái Đất = 1, khoảng cách nào cũng tính theo nó. Số nhỏ cho đỡ sợ toán.
 */
;(function () {
  'use strict';

  var W = 720, H = 1280, FOV = 36;
  var FOCAL = (H / 2) / Math.tan(FOV / 2 * Math.PI / 180); // tiêu cự tính bằng pixel, dân nhiếp ảnh đừng la
  var FOCUS_Y = 0.43;   // nhìn vô chỗ 43% chiều cao, chừa mặt tiền cho dòng km
  var RAD = Math.PI / 180;

  // Hai lớp ảnh vệ tinh: nhìn xa thì NASA lo, zoom sát thì Esri nhảy vô thay ca.
  // lift: app làm trắng cho Trái Đất, y = 1-(1-x)^lift, đo khớp màu video mẫu.
  // from: Esri chỉ đi làm từ zoom này trở lên (thấp hơn đã có NASA gánh).
  var NASA = { id: 'n', from: 0, max: 8, lift: 1.85, url: function (z, x, y) {
    return 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/' + z + '/' + y + '/' + x + '.jpeg';
  } };
  var ESRI = { id: 'e', from: 7, max: 16, lift: 1.12, url: function (z, x, y) {
    return 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/' + z + '/' + y + '/' + x;
  } };
  // Lại gần cỡ nào thì Esri mới chịu ló mặt
  function esriAlpha(d) { return Math.max(0, Math.min(1, Math.log(0.072 / d) / Math.log(0.072 / 0.03))); }
  var ROOT_Z = 2;       // 16 tile gốc giữ khư khư, của để dành
  var MAX_GPU = 320;    // tối đa nhiêu đây tile (~110MB), thêm nữa là iPhone xin nghỉ việc

  var renderer, camera, canvas, camD = 1;
  var tileScene, groundScene, lineScene, vehicleScene, airScene;
  var tiles = {}, blobs = {}, frameNo = 0;

  /* ========== Toán cầu (cầu trời cho đúng) ========== */

  function vec(lng, lat) {
    var c = Math.cos(lat * RAD);
    return new THREE.Vector3(c * Math.sin(lng * RAD), Math.sin(lat * RAD), c * Math.cos(lng * RAD));
  }
  // Đi theo cung tròn lớn, vì khoan xuyên lòng đất thì tốn mũi khoan
  function slerp(a, b, t) {
    var w = a.angleTo(b);
    if (w < 1e-9) return a.clone();
    var s = Math.sin(w);
    return a.clone().multiplyScalar(Math.sin((1 - t) * w) / s).addScaledVector(b, Math.sin(t * w) / s).normalize();
  }

  /* ========== Lát gạch vệ tinh ========== */

  function tileInfo(src, z, x, y) {
    var key = src.id + z + '/' + x + '/' + y;
    if (tiles[key]) return tiles[key];
    var n = 1 << z;
    var lat = function (v) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) / RAD; };
    var lng = function (u) { return u / n * 360 - 180; };
    var center = vec(lng(x + 0.5), lat(y + 0.5));
    var radius = 0;
    [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1]].forEach(function (c) {
      radius = Math.max(radius, center.angleTo(vec(lng(x + c[0]), lat(y + c[1]))));
    });
    return (tiles[key] = {
      key: key, src: src, z: z, x: x, y: y, lat: lat, lng: lng, center: center, radius: radius,
      size: 2 * Math.PI * Math.cos(lat(y + 0.5) * RAD) / n, mesh: null, promise: null, used: 0
    });
  }

  function buildMesh(t, texture) {
    // Tính tọa độ từ tâm tile, không thì zoom gần float nó say, đất rung bần bật
    var seg = Math.max(8, 128 >> t.z), pos = [], uv = [], idx = [];
    for (var j = 0; j <= seg; j++) {
      for (var i = 0; i <= seg; i++) {
        var p = vec(t.lng(t.x + i / seg), t.lat(t.y + j / seg)).sub(t.center);
        pos.push(p.x, p.y, p.z);
        uv.push(i / seg, j / seg);
        if (i < seg && j < seg) {
          var a = j * (seg + 1) + i, b = a + seg + 1;
          idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    var m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { map: { value: texture }, lift: { value: t.src.lift }, a: { value: 1 } },
      vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying vec2 v;uniform sampler2D map;uniform float lift;uniform float a;void main(){gl_FragColor=vec4(1.-pow(1.-texture2D(map,v).rgb,vec3(lift)),a);}',
      transparent: t.src === ESRI, depthTest: false, depthWrite: false
    }));
    m.position.copy(t.center);
    m.frustumCulled = false;
    return m;
  }

  function fetchBlob(t) {
    if (!blobs[t.key]) {
      var attempt = function (left) {
        return fetch(t.src.url(t.z, t.x, t.y)).then(function (r) {
          if (!r.ok) throw new Error('tile ' + r.status);
          return r.blob();
        }).catch(function (e) {
          if (!left) throw e;
          return new Promise(function (ok) { setTimeout(ok, 400); }).then(function () { return attempt(left - 1); });
        });
      };
      blobs[t.key] = attempt(2).catch(function () { return null; }); // hư hẳn rồi thì con dại cái mang, xài tile cha
    }
    return blobs[t.key];
  }

  function loadTile(t) {
    if (t.mesh || t.failed) return Promise.resolve();
    if (!t.promise) {
      var scene = tileScene; // đang tải mà bị init() lại thì bỏ, hàng cũ không nhận
      t.promise = fetchBlob(t).then(function (b) { return b && createImageBitmap(b); }).catch(function () { return null; }).then(function (img) {
        t.promise = null;
        if (scene !== tileScene) return;
        if (!img) { t.failed = true; return; }
        var tex = new THREE.Texture(img);
        tex.flipY = false;
        tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        tex.needsUpdate = true;
        t.mesh = buildMesh(t, tex);
        t.used = frameNo;
        tileScene.add(t.mesh);
      });
    }
    return t.promise;
  }

  // Đi chợ chọn tile. ideal=true: ghi hết những thứ cần mua (để tải trước);
  // ideal=false: có gì nấu nấy, con chưa về đủ thì cha đứng ra che tạm.
  function selectTiles(ideal) {
    var draw = [], missing = [], cam = camera.position, cd = cam.length();
    var horizon = Math.acos(Math.min(1, 1 / cd)), dir = cam.clone().normalize();
    var frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    var sphere = new THREE.Sphere();
    var visible = function (t) {
      if (dir.angleTo(t.center) - t.radius > horizon) return false;
      sphere.center.copy(t.center); sphere.radius = 2 * Math.sin(t.radius / 2);
      return frustum.intersectsSphere(sphere);
    };
    var ready = function (t) { return ideal || t.mesh || t.z < t.src.from; };
    var visit = function (list) {
      list.forEach(function (t) {
        var real = t.z >= t.src.from, kids = [];
        if (ideal && real) draw.push(t);
        var dist = Math.max(cam.distanceTo(t.center) - t.radius, cd - 1);
        if (!real || (t.z < t.src.max && t.size * FOCAL / dist > 330)) {
          for (var i = 0; i < 4; i++) {
            var k = tileInfo(t.src, t.z + 1, t.x * 2 + (i & 1), t.y * 2 + (i >> 1));
            if (visible(k)) { kids.push(k); if (!ready(k) && !k.failed) missing.push(k); }
          }
          if (!real || kids.every(ready)) { visit(kids); return; }
        }
        if (!ideal) draw.push(t);
      });
    };
    visit(roots(NASA).filter(visible));
    if (esriAlpha(camD) > 0) visit(roots(ESRI).filter(visible));
    return { draw: draw, missing: missing };
  }
  // Tóm tắt: nhìn gần thì chẻ ô vuông làm bốn, chẻ tới khi nào nét thì thôi. Nhìn xa thì khỏi, lười có lý do.

  /* ========== Thợ kẻ đường (bề rộng tính theo pixel) ========== */

  var LINE_VS = [
    'attribute vec3 dir;attribute float side;attribute float t;',
    'uniform float width;uniform vec2 res;uniform float px;varying float vS;varying float vT;varying vec3 vP;',
    'void main(){vS=side;vT=t;vP=position;',
    ' float e=max(distance(position,cameraPosition)*.002,1e-7);',
    ' vec4 a=projectionMatrix*viewMatrix*vec4(position,1.);vec4 b=projectionMatrix*viewMatrix*vec4(position+dir*e,1.);',
    ' vec2 d=(b.xy/b.w-a.xy/a.w)*res;d=length(d)>1e-6?normalize(d):vec2(1.,0.);',
    ' a.xy+=vec2(-d.y,d.x)*side*(width+1.)/res*a.w;gl_Position=a;}'
  ].join('\n');
  var LINE_FS = [
    'uniform vec3 color;uniform vec3 c2;uniform vec3 c3;uniform float grad;uniform float soft;uniform float opacity;uniform float progress;uniform float width;varying float vS;varying float vT;varying vec3 vP;',
    'void main(){if(vT>progress)discard;',
    // Núp sau Trái Đất thì khỏi vẽ: bắn tia từ camera ra coi có đụng đất không
    ' vec3 d=vP-cameraPosition;float k=clamp(-dot(cameraPosition,d)/dot(d,d),0.,1.);',
    ' if(k<.9999&&length(cameraPosition+k*d)<.9995)discard;',
    ' float aa=clamp((1.-abs(vS))*(width+1.)*.5,0.,1.);',
    ' vec3 base=grad>.5?(vT<.5?mix(color,c2,vT*2.):mix(c2,c3,vT*2.-1.)):color;',
    ' vec3 c=mix(base*.72,base*1.12,smoothstep(1.,.35,abs(vS)));',
    ' if(soft>.5)aa=pow(1.-abs(vS),2.);', // quầng sáng, mờ dần ra mép như động lực học tập
    ' gl_FragColor=vec4(c,opacity*aa);}'
  ].join('\n');

  // Đống GLSL trên kia: WebGL không vẽ được đường dày hơn 1px nên phải tự đan thành dải băng.
  // Năm 2027 rồi mà vẽ cái đường kẻ còn khổ vậy đó.

  // pts: Vector3[]; color: một màu, hoặc mảng 3 màu chuyển dần từ đầu tới cuối đường
  function makeLine(pts, color, width) {
    var grad = Array.isArray(color), cs = grad ? color : [color, color, color];
    var n = pts.length, pos = [], dir = [], side = [], t = [], idx = [], len = [0];
    for (var i = 1; i < n; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
    for (i = 0; i < n; i++) {
      var d = pts[Math.min(n - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
      for (var s = -1; s <= 1; s += 2) {
        pos.push(pts[i].x, pts[i].y, pts[i].z); dir.push(d.x, d.y, d.z); side.push(s); t.push(len[i] / (len[n - 1] || 1));
      }
      if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('dir', new THREE.Float32BufferAttribute(dir, 3));
    g.setAttribute('side', new THREE.Float32BufferAttribute(side, 1));
    g.setAttribute('t', new THREE.Float32BufferAttribute(t, 1));
    g.setIndex(idx);
    var m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: {
        color: { value: new THREE.Color(cs[0]) }, c2: { value: new THREE.Color(cs[1]) }, c3: { value: new THREE.Color(cs[2]) }, grad: { value: grad ? 1 : 0 }, soft: { value: 0 }, width: { value: width }, opacity: { value: 1 },
        progress: { value: 1 }, res: { value: new THREE.Vector2(W, H) }
      },
      vertexShader: LINE_VS, fragmentShader: LINE_FS,
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide
    }));
    m.frustumCulled = false;
    return m;
  }

  /* ========== Tô sáng quốc gia (stencil: tô chẵn lẻ, nét ở mọi mức zoom) ========== */

  var countries = {}, washScene, wash;

  function addCountry(code, rings) {
    var pos = [], group = new THREE.Group(), lines = new THREE.Group();
    rings.forEach(function (r) {
      var pts = [];
      for (var i = 0; i < r.length; i += 2) pts.push(vec(r[i], r[i + 1]));
      for (i = 1; i < pts.length - 1; i++) {
        [pts[0], pts[i], pts[i + 1]].forEach(function (p) { pos.push(p.x, p.y, p.z); });
      }
      if (pts.length > 5) lines.add(makeLine(pts, '#a9d8f5', 2));
    });
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    var fill = new THREE.Mesh(g, new THREE.ShaderMaterial({
      // Điểm nào trốn sau chân trời thì xách cổ kéo về đúng chân trời
      vertexShader: [
        'void main(){vec3 p=position;float c=length(cameraPosition);vec3 n=cameraPosition/c;float h=dot(p,n);',
        'if(h<1./c){p=n/c+normalize(p-n*h)*sqrt(1.-1./(c*c));}',
        'gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}'].join('\n'),
      fragmentShader: 'void main(){gl_FragColor=vec4(0.);}',
      side: THREE.DoubleSide, colorWrite: false, depthTest: false, depthWrite: false,
      stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.InvertStencilOp, stencilFail: THREE.InvertStencilOp, stencilZFail: THREE.InvertStencilOp
    }));
    fill.frustumCulled = false;
    group.add(fill);
    countries[code] = { fill: group, lines: lines };
  }
  // Tô màu cả nước Mỹ mà không cần cắt tam giác tử tế: cứ vẽ quạt bừa rồi lật bit, chỗ nào bị lật lẻ lần thì là đất.
  // Nghe như bùa, nhưng chạy.

  function drawCountry(code, alpha) {
    var c = countries[code];
    if (!c || alpha <= 0.01) return;
    groundScene.children.length = 0;
    groundScene.add(c.fill);
    renderer.clearStencil();
    renderer.render(groundScene, camera);
    wash.material.uniforms.a.value = alpha * 0.34;
    renderer.render(washScene, camera);
    groundScene.children.length = 0;
    c.lines.children.forEach(function (l) { l.material.uniforms.opacity.value = alpha * 0.95; });
    groundScene.add(c.lines);
    renderer.render(groundScene, camera);
  }

  /* ========== Bơm hơi quả địa cầu ========== */

  function init() {
    if (!renderer) {
      canvas = document.createElement('canvas');
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, stencil: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(W, H, false);
      renderer.autoClear = false;
      camera = new THREE.PerspectiveCamera(FOV, W / H, 0.01, 100);
      wash = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { a: { value: 0 } },
        vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: 'uniform float a;void main(){gl_FragColor=vec4(.56,.76,.74,a);}',
        transparent: true, depthTest: false, depthWrite: false,
        stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc
      }));
      wash.frustumCulled = false;
      washScene = new THREE.Scene(); washScene.add(wash);
    } else {
      Object.keys(tiles).forEach(function (k) { freeTile(tiles[k]); });
      lineScene.children.forEach(function (m) { m.geometry.dispose(); m.material.dispose(); });
    }
    tiles = {};
    tileScene = new THREE.Scene();
    groundScene = new THREE.Scene();
    lineScene = new THREE.Scene();
    vehicleScene = new THREE.Scene();
    // Đèn đeo theo camera, xe đi đâu cũng được đánh đèn như idol
    vehicleScene.add(new THREE.AmbientLight(0xffffff, 0.5));
    var sun = new THREE.DirectionalLight(0xffffff, 0.52);
    vehicleScene.userData.sun = sun;
    vehicleScene.add(sun);
    // Vá hai đầu cực: Mercator chỉ phủ tới vĩ độ 85, để hở là Trái Đất thủng nóc
    [[1, 0x1c4887], [-1, 0xf8f9fa]].forEach(function (c) {
      var cap = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 4, 0, 6.2832, 0, 5.2 * RAD),
        new THREE.MeshBasicMaterial({ color: c[1], depthTest: false, depthWrite: false }));
      if (c[0] < 0) cap.rotation.x = Math.PI;
      cap.renderOrder = -1;
      tileScene.add(cap);
    });
    tileScene.add(starField());
    airScene = new THREE.Scene();
    airScene.add(atmosphere());
    return Promise.all(roots(NASA).map(loadTile));
  }

  // Rải sao giả ngẫu nhiên: lần nào dựng cũng y chang, sao giấy chứ không phải sao trời
  function starField() {
    var pos = [], seed = 7, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (var i = 0; i < 900; i++) {
      var v = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(60);
      pos.push(v.x, v.y, v.z);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    var p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9aa0ac, size: 1.8, sizeAttenuation: false, depthTest: false, depthWrite: false }));
    p.renderOrder = -2; p.frustumCulled = false;
    return p;
  }

  // Viền khí quyển xanh, sáng nhất ở mép (tính theo khoảng cách tia nhìn tới tâm). AQI ở đây luôn đẹp
  function atmosphere() {
    var m = new THREE.Mesh(new THREE.SphereGeometry(1.09, 96, 64), new THREE.ShaderMaterial({
      vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
      fragmentShader: [
        'varying vec3 p;void main(){vec3 d=normalize(p-cameraPosition);float b=length(cross(cameraPosition,d));',
        'float g=b<1.?.62*pow(smoothstep(.86,1.,b),2.):.85*pow(max(0.,1.-(b-1.)/.075),2.4);',
        'if(dot(cameraPosition,d)>0.)g=0.;gl_FragColor=vec4(vec3(.24,.5,1.)*g,g);}'].join(''),
      side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false
    }));
    m.frustumCulled = false;
    return m;
  }

  function roots(src) {
    var r = [];
    for (var x = 0; x < 1 << ROOT_Z; x++) for (var y = 0; y < 1 << ROOT_Z; y++) r.push(tileInfo(src, ROOT_Z, x, y));
    return r;
  }

  function freeTile(t) {
    if (!t.mesh) return;
    tileScene.remove(t.mesh);
    t.mesh.material.uniforms.map.value.dispose();
    t.mesh.material.dispose(); t.mesh.geometry.dispose();
    t.mesh = null;
  }

  /* ========== Camera ==========
   * cam = { focus: Vector3 đơn vị, d: khoảng cách tới điểm nhìn, pitch, bearing (rad),
   *         fy: vị trí dọc của điểm nhìn trên khung (mặc định 0.43) } */

  function frameAt(p) { // đứng ở p thì bắc với đông bên nào, khỏi cần la bàn
    var east = new THREE.Vector3(0, 1, 0).cross(p).normalize();
    return { east: east, north: p.clone().cross(east) };
  }

  function setCamera(cam) {
    camD = cam.d;
    var f = frameAt(cam.focus);
    var up = f.north.multiplyScalar(Math.cos(cam.bearing)).addScaledVector(f.east, Math.sin(cam.bearing));
    camera.position.copy(cam.focus)
      .addScaledVector(cam.focus, cam.d * Math.cos(cam.pitch))
      .addScaledVector(up, -cam.d * Math.sin(cam.pitch));
    camera.up.copy(up);
    camera.near = cam.d * 0.02; camera.far = 100;
    camera.setViewOffset(W, H, 0, (0.5 - (cam.fy || FOCUS_Y)) * H, W, H);
    camera.lookAt(cam.focus);
    camera.updateMatrixWorld(true);
  }

  // Điểm 3D → pixel trên khung 720×1280; hidden=true nếu đang trốn sau Trái Đất
  function project(p) {
    var c = camera.position, d = p.clone().sub(c);
    var k = Math.max(0, Math.min(1, -c.dot(d) / d.dot(d)));
    var hidden = k < 0.9999 && c.clone().addScaledVector(d, k).length() < 0.9995;
    var behind = d.dot(camera.getWorldDirection(new THREE.Vector3())) <= 0;
    var q = p.clone().project(camera);
    return { x: (q.x + 1) / 2 * W, y: (1 - q.y) / 2 * H, hidden: hidden || behind };
  }

  /* ========== Cầm cọ lên ========== */

  // Vẽ mặt đất + quốc gia + đường bay. highlights: [{code, alpha}]
  function drawGround(cam, highlights) {
    frameNo++;
    setCamera(cam);
    var sel = selectTiles(false);
    tileScene.children.forEach(function (m) { if (m.renderOrder >= 0) m.visible = false; });
    sel.draw.forEach(function (t) { if (t.mesh) { t.mesh.visible = true; t.used = frameNo; if (t.src === ESRI) t.mesh.material.uniforms.a.value = esriAlpha(cam.d); } });
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(tileScene, camera);
    highlights.forEach(function (h) { drawCountry(h.code, h.alpha); });
    renderer.render(airScene, camera);
    renderer.render(lineScene, camera);
    sel.missing.forEach(loadTile);
    // Tile nào lâu không đụng thì đem cho đồng nát
    var live = Object.keys(tiles).map(function (k) { return tiles[k]; }).filter(function (t) { return t.mesh && (t.z > ROOT_Z || t.src === ESRI); });
    if (live.length > MAX_GPU) {
      live.sort(function (a, b) { return a.used - b.used; }).slice(0, live.length - MAX_GPU)
        .forEach(function (t) { if (t.used < frameNo - 2) freeTile(t); });
    }
    return canvas;
  }

  // Vẽ riêng con xe trên nền trong suốt, như tách nền ảnh thẻ. v = { type, pos, fwd, size(px), roll, up(không bắt buộc) }
  function drawVehicle(v) {
    var m = window.VehicleModels.get(v.type);
    var up = v.up || v.pos.clone().normalize();
    var back = v.fwd.clone().negate().normalize();
    var right = up.clone().cross(back).normalize();
    up = back.clone().cross(right);
    m.matrixAutoUpdate = false;
    m.matrix.makeBasis(right, up, back)
      .multiply(new THREE.Matrix4().makeRotationZ(v.roll || 0))
      .scale(new THREE.Vector3(1, 1, 1).multiplyScalar(v.size * camera.position.distanceTo(v.pos) / FOCAL))
      .setPosition(v.pos);
    m.matrixWorldNeedsUpdate = true;
    vehicleScene.userData.sun.position.set(-0.7, 0.9, 0.8).applyQuaternion(camera.quaternion);
    vehicleScene.add(m);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(vehicleScene, camera);
    vehicleScene.remove(m);
    return canvas;
  }

  // Chờ đủ tile mới cho vẽ (lúc xuất video), hàng xuất khẩu không được lỗi
  async function ensure(cam) {
    for (;;) {
      setCamera(cam);
      var need = selectTiles(false).missing;
      if (!need.length) return;
      await Promise.all(need.map(loadTile));
    }
  }

  // Tích trữ ảnh trước cho cả danh sách góc nhìn, như mua mì gói trước bão
  async function preload(cams, onProgress) {
    var list = {}, done = 0;
    cams.forEach(function (c) { setCamera(c); selectTiles(true).draw.forEach(function (t) { list[t.key] = t; }); });
    list = Object.keys(list).map(function (k) { return list[k]; });
    var next = 0;
    await Promise.all(Array.from({ length: 16 }, async function () {
      while (next < list.length) {
        await fetchBlob(list[next++]);
        onProgress(++done / list.length);
      }
    }));
    return list.length;
  }

  window.Globe = {
    W: W, H: H, FOCAL: FOCAL,
    vec: vec, slerp: slerp, frameAt: frameAt,
    init: init, setCamera: setCamera, preload: preload, ensure: ensure,
    prefetch: function (cam) { setCamera(cam); selectTiles(false).missing.forEach(loadTile); },
    makeLine: makeLine, addLine: function (l) { lineScene.add(l); return l; },
    removeLine: function (l) { lineScene.remove(l); l.geometry.dispose(); l.material.dispose(); },
    camera: function () { return camera; }, usesEsri: function (d) { return esriAlpha(d) > 0.5; },
    addCountry: addCountry, hasCountry: function (c) { return !!countries[c]; },
    drawGround: drawGround, drawVehicle: drawVehicle, project: project,
    distanceTo: function (p) { return camera.position.distanceTo(p); }
  };
})();
