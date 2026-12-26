// hls2mp4.js — wrapper sopra il bundle globale di mux.js (videojs, MIT)
// TS -> fMP4 (avc1 + aac). Espone window.hls2mp4 e module.exports per i test Node.
(function () {
  'use strict';

  // chunks: Uint8Array[] di segmenti TS consecutivi. onProgress(fatto, totale).
  function chunksToMp4(chunks, onProgress) {
    return new Promise(function (resolve, reject) {
      var Transmuxer = (typeof muxjs !== 'undefined' ? muxjs : require('mux.js')).mp4.Transmuxer;
      var t = new Transmuxer({ keepOriginalTimestamps: false });
      var parts = [];
      var initSeen = false;
      t.on('data', function (segment) {
        if (segment.initSegment && !initSeen) {
          initSeen = true;
          parts.push(segment.initSegment);
        }
        if (segment.data) parts.push(segment.data);
      });
      try {
        for (var i = 0; i < chunks.length; i++) {
          t.push(chunks[i]);
          if (onProgress) onProgress(i + 1, chunks.length);
        }
        t.flush();
      } catch (e) {
        reject(e);
        return;
      }
      if (!initSeen || !parts.length) {
        reject(new Error('nessun track video transmuxato (codec non supportato? solo H.264+AAC)'));
        return;
      }
      var len = 0;
      parts.forEach(function (p) { len += p.byteLength; });
      var out = new Uint8Array(len);
      var off = 0;
      parts.forEach(function (p) { out.set(p, off); off += p.byteLength; });
      resolve(out);
    });
  }

  if (typeof window !== 'undefined') {
    window.hls2mp4 = { chunksToMp4: chunksToMp4 };
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { chunksToMp4: chunksToMp4 };
  }
})();
