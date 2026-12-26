/* ──────────────────────────────────────────────────────────────────────────
 * Update notice: a page can stay open for days (the apps, a pinned tab), so
 * ask the server now and then whether the page has changed since it loaded,
 * and offer to reload. It never reloads by itself.
 * Uses globals from js.php: apiURL, demoMode, pageVersion, lucideIcon.
 * ────────────────────────────────────────────────────────────────────────── */
(function () {
  "use strict";
  if (!window.pageVersion || window.demoMode) return; // the demo has no API

  var CHECK_EVERY = 300000;
  var MIN_GAP     = 30000; // between checks when switching back and forth
  var checkedAt = Date.now();
  var shownFor  = pageVersion; // the version last offered: closing the notice is respected until the next one

  function show() {
    $("#updateNotice").remove();
    $("#apiResponse").append(
      '<div class="toast show appToast appToast-info" id="updateNotice" role="status">' +
        lucideIcon("info", "toastIcon") +
        '<div class="toastText"><strong>New version available</strong>' +
          '<div class="toastDetail">Reloading pauses the music.</div></div>' +
        '<button type="button" class="btn btn-sm btn-primary updateReload">Reload</button>' +
        '<button type="button" class="btn-close updateLater" aria-label="Later" title="Later"></button>' +
      '</div>');
  }

  function check() {
    if (document.hidden || Date.now() - checkedAt < MIN_GAP) return;
    checkedAt = Date.now();
    $.getJSON(apiURL, { action: "pageVersion" }).then(function (res) {
      var version = res.status === "success" && res.data && res.data.version;
      if (!version || version === shownFor) return;
      shownFor = version;
      if (version === pageVersion) $("#updateNotice").remove(); // rolled back
      else show();
    }, function () {}); // offline or signed out: try again later
  }

  $(document)
    .on("click", ".updateReload", function () { location.reload(); })
    .on("click", ".updateLater", function () { $("#updateNotice").remove(); })
    .on("visibilitychange", check);
  $(window).on("focus", check);
  setInterval(check, CHECK_EVERY);
})();
