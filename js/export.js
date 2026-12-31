// nammoadidaphat dung bug nua
/**
 * VideoExport: lò nướng MP4 720×1280 chạy bằng WebCodecs (iOS 16.4+, Chrome, Edge).
 * Trình duyệt đời Tống không có WebCodecs thì chĩa MediaRecorder vô quay lén canvas.
 */
;(function () {
  'use strict';

  var FPS = 30, BITRATE = 9000000;

  async function pickCodec() {
    if (!window.VideoEncoder || !window.Mp4Muxer) return null;
    for (var codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42001f']) {
      var c = { codec: codec, width: 720, height: 1280, bitrate: BITRATE, framerate: FPS };
      try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch (e) { /* chê thì thôi, hỏi codec khác */ }
    }
    return null;
  }

  async function encode(canvas, config, onProgress) {
    var muxer = new Mp4Muxer.Muxer({
      target: new Mp4Muxer.ArrayBufferTarget(), fastStart: 'in-memory',
      video: { codec: 'avc', width: 720, height: 1280, frameRate: FPS }
    });
    var failure = null;
    var enc = new VideoEncoder({ output: function (c, m) { muxer.addVideoChunk(c, m); }, error: function (e) { failure = e; } });
    enc.configure(config);
    var n = Math.round(AnimationEngine.getDuration() * FPS);
    for (var i = 0; i < n; i++) {
      await AnimationEngine.renderFrame(i / FPS);
      if (failure) throw failure;
      var f = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(f, { keyFrame: i % 60 === 0 });
      f.close();
      onProgress((i + 1) / n);
      // Đợi bộ mã hóa nuốt đã, đút nhanh quá là nghẹn RAM. Sẵn cho giao diện thở ké
      while (enc.encodeQueueSize > 6) await new Promise(function (r) { setTimeout(r, 4); });
      if (i % 3 === 0) await new Promise(function (r) { setTimeout(r, 0); });
    }
    await enc.flush();
    if (failure) throw failure;
    muxer.finalize();
    return new Blob([muxer.target.buffer], { type: 'video/mp4' });
  }
  // Mấy cái setTimeout bên trên không phải để câu giờ. Bỏ đi là iPhone nóng như bàn ủi rồi Safari tự tắt.

  async function record(canvas, onProgress) {
    var type = ['video/mp4', 'video/webm'].filter(function (t) { return window.MediaRecorder && MediaRecorder.isTypeSupported(t); })[0];
    if (!type || !canvas.captureStream) throw new Error(window.t('err_export_unsupported'));
    var rec = new MediaRecorder(canvas.captureStream(FPS), { mimeType: type, videoBitsPerSecond: BITRATE }), chunks = [];
    rec.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
    var stopped = new Promise(function (r) { rec.onstop = r; });
    var dur = AnimationEngine.getDuration() * 1000, start = performance.now();
    AnimationEngine.play();
    rec.start(200);
    while (performance.now() - start < dur + 200) {
      onProgress(Math.min(1, (performance.now() - start) / dur));
      await new Promise(function (r) { setTimeout(r, 200); });
    }
    rec.stop();
    await stopped;
    return new Blob(chunks, { type: type });
  }

  window.VideoExport = {
    // onProgress(tỉ lệ 0–1, số giây còn lại, đoán đại mà trúng phết)
    export: async function (canvas, onProgress) {
      AnimationEngine.stop();
      var start = performance.now();
      var report = function (p) { onProgress(p, Math.ceil((performance.now() - start) / 1000 * (1 - p) / p)); };
      var config = await pickCodec();
      return config ? encode(canvas, config, report) : record(canvas, report);
    }
  };
})();
