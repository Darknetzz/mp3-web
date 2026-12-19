/* ──────────────────────────────────────────────────────────────────────────
 * Position an image in a square: drag to move it, zoom with the slider, the
 * wheel or a pinch. Used for playlist images (playlists.js) and song covers
 * (songedit.js), both for a new image and to adjust one later.
 *
 * imageCrop.open(blob, { crop, stored }) → Promise, null when cancelled, else
 *   image   the square, as a JPEG blob
 *   source  the whole image (JPEG, at most SOURCE_MAX px), kept by the server
 *           so that it can be adjusted again. An animated GIF/WebP is sent as it
 *           is: `image` is then a still, and the server crops the animation
 *   crop    "x,y,size": the square, as fractions of the width, the height and
 *           the shorter side
 * `stored`: the blob is the server's own copy; don't compress it once more.
 * imageCrop.load(url) → Promise of a blob.
 *
 * Uses globals from js.php: showToast, uploadMax.
 * ────────────────────────────────────────────────────────────────────────── */
window.imageCrop = (function () {
  "use strict";

  var OUT_MAX = 1000, SOURCE_MAX = 2000, ZOOM_MAX = 5;
  var ANIMATED_MAX = 40 * 1048576; // bytes; CROP_SOURCE_MAX_BYTES in functions.php

  var el = $(
    '<dialog class="imgCrop" aria-labelledby="imgCropTitle"><form method="dialog">' +
      '<h3 id="imgCropTitle">Position image</h3>' +
      '<div class="imgCropStage" tabindex="0" role="group" aria-label="Image position. Use the arrow keys to move it, + and − to zoom."><img alt="" draggable="false"></div>' +
      '<label class="imgCropZoom"><span class="small">Zoom</span>' +
        '<input type="range" class="form-range" min="1" max="' + ZOOM_MAX + '" step="0.01"></label>' +
      '<div class="imgCropButtons">' +
        '<button type="button" class="btn btn-ghost-secondary btn-pill" data-crop="reset">Center</button><span class="flex-grow-1"></span>' +
        '<button type="button" class="btn btn-outline-secondary btn-pill" data-crop="cancel">Cancel</button>' +
        '<button type="submit" class="btn btn-success btn-pill">Use image</button>' +
      '</div>' +
    '</form></dialog>'
  ).appendTo(document.body);
  var dialog = el[0], stage = el.find(".imgCropStage"), img = el.find("img")[0], slider = el.find("input");

  var w, h, short;       // the image's size and its shorter side, px
  var zoom, cx, cy;      // the square's zoom, and its center in image px
  var finish = null;     // resolves the open dialog
  var pointers = {};     // pointerId → {x, y}

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function side() { return short / zoom; }
  function perPx() { return side() / stage[0].clientWidth; } // image px per screen px

  function draw() {
    zoom = clamp(zoom, 1, ZOOM_MAX);
    var s = side();
    cx = clamp(cx, s / 2, w - s / 2);
    cy = clamp(cy, s / 2, h - s / 2);
    // In % of the stage, so that it also fits after a resize
    $(img).css({
      width: 100 * w / s + "%", height: 100 * h / s + "%",
      left: -100 * (cx - s / 2) / s + "%", top: -100 * (cy - s / 2) / s + "%"
    });
    slider.val(zoom);
  }
  function center() { zoom = 1; cx = w / 2; cy = h / 2; draw(); }
  function moveBy(dx, dy) { var k = perPx(); cx -= dx * k; cy -= dy * k; draw(); }
  // Zoom, keeping the point at x,y (screen) in place
  function zoomAt(to, x, y) {
    var r = stage[0].getBoundingClientRect();
    var fx = (x - r.left) / r.width - 0.5, fy = (y - r.top) / r.height - 0.5, before = side();
    zoom = clamp(to, 1, ZOOM_MAX);
    cx += fx * (before - side());
    cy += fy * (before - side());
    draw();
  }

  stage
    .on("pointerdown", function (e) {
      if (e.button) return;
      this.setPointerCapture(e.pointerId);
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    })
    .on("pointermove", function (e) {
      var p = pointers[e.pointerId];
      if (!p) return;
      var now = { x: e.clientX, y: e.clientY };
      var otherId = Object.keys(pointers).filter(function (id) { return id !== String(e.pointerId); })[0];
      pointers[e.pointerId] = now;
      if (otherId === undefined) return moveBy(now.x - p.x, now.y - p.y);
      var o = pointers[otherId]; // pinch: the middle moves, the distance zooms
      moveBy((now.x - p.x) / 2, (now.y - p.y) / 2);
      var was = Math.hypot(p.x - o.x, p.y - o.y);
      if (was > 0) zoomAt(zoom * Math.hypot(now.x - o.x, now.y - o.y) / was, (now.x + o.x) / 2, (now.y + o.y) / 2);
    })
    .on("pointerup pointercancel lostpointercapture", function (e) { delete pointers[e.pointerId]; })
    .on("keydown", function (e) {
      var step = e.shiftKey ? 40 : 10;
      var move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (move) moveBy(move[0], move[1]);
      else if (e.key === "+" || e.key === "=") { zoom *= 1.1; draw(); }
      else if (e.key === "-") { zoom /= 1.1; draw(); }
      else return;
      e.preventDefault();
    });
  stage[0].addEventListener("wheel", function (e) {
    e.preventDefault();
    zoomAt(zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.clientX, e.clientY);
  }, { passive: false });
  slider.on("input", function () { zoom = +this.value; draw(); });
  el.find("[data-crop=reset]").on("click", center);
  el.find("[data-crop=cancel]").on("click", function () { dialog.close(); });
  // The page's shortcuts (Space, arrows, Esc) must not see these keys
  el.on("keydown", function (e) { e.stopPropagation(); });

  function toJpeg(x, y, sw, sh, dw, dh, quality) {
    var c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(dw));
    c.height = Math.max(1, Math.round(dh));
    var g = c.getContext("2d");
    g.fillStyle = "#fff"; // no transparency in a JPEG
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(img, x, y, sw, sh, 0, 0, c.width, c.height);
    return new Promise(function (resolve, reject) {
      c.toBlob(function (b) { if (b) resolve(b); else reject(new Error("No image")); }, "image/jpeg", quality);
    });
  }

  // More than one frame? A wrong "yes" does no harm: the server looks again.
  function isAnimated(blob) {
    if (blob.type !== "image/gif" && blob.type !== "image/webp") return Promise.resolve(false);
    return blob.arrayBuffer().then(function (buf) {
      var b = new Uint8Array(buf), i, frames = 0;
      if (blob.type === "image/webp") return b[15] === 0x58 && !!(b[20] & 2); // VP8X, animation flag
      for (i = 0; i + 8 < b.length && frames < 2; i++) { // the block before each frame
        if (b[i] === 0x21 && b[i + 1] === 0xF9 && b[i + 2] === 4 && b[i + 7] === 0) frames++;
      }
      return frames > 1;
    });
  }

  function open(blob, o) {
    o = o || {};
    if (finish) return Promise.resolve(null);
    var url = URL.createObjectURL(blob);
    var result = new Promise(function (resolve) { finish = resolve; });
    img.src = url;
    return img.decode().then(function () {
      w = img.naturalWidth;
      h = img.naturalHeight;
      short = Math.min(w, h);
      pointers = {};
      dialog.returnValue = "";
      dialog.showModal();
      center();
      var c = String(o.crop || "").split(",").map(Number);
      if (c.length === 3 && c.every(isFinite) && c[2] > 0) {
        zoom = 1 / c[2];
        cx = c[0] * w + side() / 2;
        cy = c[1] * h + side() / 2;
        draw();
      }
      stage.trigger("focus");
      return result;
    }).then(function (ok) {
      if (!ok) return null;
      var s = side(), x = cx - s / 2, y = cy - s / 2;
      var out = Math.min(OUT_MAX, s), k = Math.min(1, SOURCE_MAX / Math.max(w, h));
      var keep = o.stored && blob.type === "image/jpeg" && k === 1;
      return Promise.all([
        toJpeg(x, y, s, s, out, out, 0.95),
        keep ? blob : isAnimated(blob).then(function (animated) {
          // Leave room for `image` in the same request
          var fits = blob.size <= Math.min(ANIMATED_MAX, (uploadMax || Infinity) - 1048576);
          if (animated && fits) return blob;
          if (animated) showToast("This animation is too big to keep, so the image will be a still.", "warning");
          return toJpeg(0, 0, w, h, w * k, h * k, 0.9);
        })
      ]).then(function (b) {
        return { image: b[0], source: b[1], crop: [x / w, y / h, s / short].map(function (n) { return Math.max(0, n).toFixed(5); }).join(",") };
      });
    }).catch(function () {
      showToast("This image can’t be read. Choose a JPEG, PNG, GIF or WebP image.", "danger");
      return null;
    }).finally(function () {
      finish = null;
      img.removeAttribute("src");
      URL.revokeObjectURL(url);
    });
  }
  el.find("form").on("submit", function (e) {
    e.preventDefault();
    if (finish) finish(true);
    dialog.close();
  });
  el.on("close", function () { if (finish) finish(false); });

  function load(url) {
    return fetch(url, { credentials: "same-origin" }).then(function (r) {
      if (!r.ok || r.status === 204) throw new Error("HTTP " + r.status);
      return r.blob();
    });
  }

  return { open: open, load: load };
})();
