/* ──────────────────────────────────────────────────────────────────────────
 * Dates as relative time ("5 minutes ago"), with the full date on hover.
 * relTime(value) returns the HTML of a <time> element; the texts on the page
 * are kept up to date. value is unix seconds, an ISO timestamp, or a plain
 * "2026-12-21" / "2026-12" date, which has no time of day.
 * Loaded in <head>: the song table's formatters use it.
 * ────────────────────────────────────────────────────────────────────────── */
(function () {
  "use strict";

  var REFRESH_EVERY = 30000;
  // The app is in English; only the full date follows the browser's locale.
  var words = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  var count = new Intl.RelativeTimeFormat("en", { numeric: "always" });

  function parse(value) {
    var p = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(value);
    var date = p ? new Date(p[1], p[2] - 1, p[3] || 1) : new Date(typeof value === "number" ? value * 1000 : value);
    if (!value || isNaN(date)) return null;
    return { date: date, unit: !p ? "time" : p[3] ? "day" : "month" };
  }

  // Calendar days from a to b, also across a daylight saving change
  function daysBetween(a, b) {
    return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
  }

  function text(t, now) {
    var secs = (now - t.date) / 1000;
    var sign = secs < 0 ? 1 : -1;
    if (t.unit === "time") {
      var abs = Math.abs(secs);
      if (abs < 60) return "just now";
      if (abs < 3600) return count.format(sign * Math.floor(abs / 60), "minute");
      if (abs < 86400) return count.format(sign * Math.floor(abs / 3600), "hour");
    }
    var from = secs < 0 ? now : t.date, to = secs < 0 ? t.date : now;
    var days = daysBetween(from, to);
    var months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
    if (t.unit === "month") {
      if (!months) return "this month";
    } else {
      if (days < 30) return words.format(sign * days, "day");
      if (to.getDate() < from.getDate()) months--;
      months = Math.max(1, months);
    }
    return months < 12 ? count.format(sign * months, "month") : count.format(sign * Math.floor(months / 12), "year");
  }

  function full(t) {
    return t.date.toLocaleString(undefined,
      t.unit === "time" ? { dateStyle: "full", timeStyle: "medium" } :
      t.unit === "day"  ? { dateStyle: "full" } : { month: "long", year: "numeric" });
  }

  function escAttr(s) {
    return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  }

  /** HTML for a date; "" when there is none. */
  window.relTime = function (value) {
    var t = parse(value);
    if (!t) return "";
    var iso = t.unit === "time" ? t.date.toISOString() : value;
    return '<time class="relTime" datetime="' + escAttr(iso) + '" title="' + escAttr(full(t)) + '">' + text(t, new Date()) + '</time>';
  };

  /** Fill in or update the <time class="relTime"> elements in root. */
  relTime.refresh = function (root) {
    var now = new Date();
    (root || document).querySelectorAll("time.relTime").forEach(function (el) {
      var t = parse(el.getAttribute("datetime"));
      if (!t) return;
      var s = text(t, now);
      if (el.textContent !== s) el.textContent = s;
      if (!el.title) el.title = full(t);
    });
  };

  if (typeof document === "undefined") return; // the tests
  setInterval(function () { if (!document.hidden) relTime.refresh(); }, REFRESH_EVERY);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) relTime.refresh(); });
})();
