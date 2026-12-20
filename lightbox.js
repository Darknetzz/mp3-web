/* ──────────────────────────────────────────────────────────────────────────
 * Lightbox: shows one image as large as the window allows. Used by the song
 * info card (songinfo.js) for the cover and the artist photo. A click anywhere
 * or Esc closes it.
 *
 *   lightbox.open(src, large, label)
 *
 * src is the image already on the page and shows right away; large (optional)
 * replaces it once loaded, and is ignored when it can't be.
 * Uses lucideIcon from js.php.
 * ────────────────────────────────────────────────────────────────────────── */
window.lightbox = (function () {
  "use strict";

  var el = $(
    '<dialog class="lightbox"><img alt="">' +
      '<button type="button" class="btn btn-icon btn-pill lightboxClose" aria-label="Close" title="Close (Esc)">' + lucideIcon("x") + '</button>' +
    '</dialog>'
  ).appendTo(document.body);
  var dialog = el[0], img = el.find("img")[0];
  var loading = null;

  // The image's shape, so that CSS can fit it in the window, also scaled up
  img.addEventListener("load", function () {
    if (img.naturalHeight) img.style.setProperty("--ratio", img.naturalWidth / img.naturalHeight);
  });
  el.on("click", function () { dialog.close(); });
  // Keep the player's shortcuts (js.php) out of it: Space presses the close button
  el.on("keydown", function (e) { e.stopPropagation(); });
  el.on("close", function () {
    loading = null;
    img.removeAttribute("src");
  });

  return {
    open: function (src, large, label) {
      if (dialog.open) return;
      img.alt = label || "";
      el.attr("aria-label", label || "Image");
      img.src = src;
      dialog.showModal();
      if (!large || large === src) return;
      var next = loading = new Image();
      next.referrerPolicy = "no-referrer";
      next.onload = function () { if (loading === next) img.src = large; };
      next.src = large;
    },
  };
})();
