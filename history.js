/* ──────────────────────────────────────────────────────────────────────────
 * Listening history: measures what this player plays and reports it when the
 * account keeps a history (Settings → Account), and shows the totals in the
 * profile dialog.
 * Uses globals from js.php: apiURL, csrfToken, currentUser, songName, playing,
 * player, demoMode, findIndexByFilename, getSongByIndex, playSong, showToast,
 * coverUrl, lucideIcon; also playlistsUI (playlists.js) for the menus.
 * ────────────────────────────────────────────────────────────────────────── */
(function () {
  "use strict";
  if (!window.currentUser || !(currentUser.id > 0)) return;

  function post(action, data) {
    return $.ajax({ url: apiURL, type: "POST", dataType: "json", data: $.extend({ action: action, csrf_token: csrfToken }, data || {}) });
  }

  /* ────────────────────────────── Measuring ──────────────────────────────── */
  var TICK         = 1000;
  var SEND_EVERY   = 60000;   // while playing
  var COUNT_SECS   = 30;      // when a play counts; the server decides, this only times a report
  var STORE_KEY    = "listenPlay";
  var RESUME_WITHIN = 1800000; // a reload continues the same play for this long
  var SLEPT        = 10;      // seconds between ticks that mean the page was asleep

  var enabled  = !!currentUser.track_history && !window.demoMode;
  var cur      = null;  // the play going on: { id, song, seconds, startedAt, pos, dur, sent, sentAt }
  var resume   = null;  // the play a reload interrupted
  var lastTick = Date.now();
  var wasPlaying = false;
  // Time a sleeping page missed while casting, for the songs the speaker turns
  // out to have played meanwhile (speakerPassed).
  var spare = { secs: 0, until: 0 };

  function newId() {
    var bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.prototype.map.call(bytes, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  }
  function newPlay(song, pos, startedAt) {
    return { id: newId(), song: song, seconds: 0, startedAt: startedAt || Date.now(), pos: pos || 0, dur: 0, sent: 0, sentAt: Date.now() };
  }
  function needed(play) {
    return play.dur ? Math.min(COUNT_SECS, play.dur / 2) : COUNT_SECS;
  }

  function send(play, beacon) {
    if (!enabled || !play || play.seconds < 1 || play.seconds - play.sent < 0.5) return;
    var data = { play_id: play.id, song: play.song, seconds: play.seconds.toFixed(1), ago: ((Date.now() - play.startedAt) / 1000).toFixed(1) };
    var before = play.sent;
    play.sent = play.seconds;
    play.sentAt = Date.now();
    if (beacon && navigator.sendBeacon) {
      var fd = new FormData();
      fd.append("action", "listenReport");
      fd.append("csrf_token", csrfToken);
      Object.keys(data).forEach(function (k) { fd.append(k, data[k]); });
      navigator.sendBeacon(apiURL, fd);
      return;
    }
    post("listenReport", data).fail(function () { play.sent = Math.min(play.sent, before); }); // sent again with the next report
  }

  function tick() {
    var now  = Date.now();
    var wall = Math.max(0, (now - lastTick) / 1000);
    lastTick = now;
    var song = window.songName || null;
    var isPlaying = !!window.playing && !!song;
    var moving = isPlaying || wasPlaying;
    var justPaused = wasPlaying && !isPlaying;
    wasPlaying = isPlaying;

    if (!enabled || (window.sessionSync && sessionSync.silenced())) {
      cur = null;
      return;
    }
    // Another device plays it, and counts it
    if (player.isMirror()) {
      send(cur);
      cur = null;
      return;
    }
    if (cur && cur.song !== song) {
      // The bit between the last tick and the change
      if (moving && cur.dur) cur.seconds += Math.min(wall, TICK / 1000, Math.max(0, cur.dur - cur.pos));
      send(cur);
      cur = null;
    }
    if (!song) return;

    var pos = 0, dur = 0;
    try { pos = player.getTime() || 0; dur = player.getDuration(); } catch (e) {}
    if (dur) pos = Math.min(pos, dur);
    if (!cur) {
      if (!isPlaying) return;
      if (resume && resume.song === song) { cur = resume; cur.pos = pos; }
      else cur = newPlay(song, pos);
      resume = null;
      cur.dur = dur;
      return;
    }
    if (dur) cur.dur = dur;

    var delta = pos - cur.pos;
    var credit = 0;
    if (moving && delta > 0) {
      credit = Math.min(delta, wall); // a seek jumps further than the clock
    } else if (moving && delta < 0 && cur.dur && cur.dur - cur.pos + pos <= wall + 2) {
      // Ran past the end and started over (loop, or played again)
      cur.seconds += Math.min(wall, cur.dur - cur.pos);
      send(cur);
      credit = Math.min(pos, wall);
      cur = newPlay(song, pos, now - credit * 1000);
      cur.dur = dur;
    }
    cur.pos = pos;
    var counted = cur.seconds >= needed(cur);
    cur.seconds += credit;
    if (wall > SLEPT && player.isRemote()) spare = { secs: wall - credit, until: now + 60000 };

    if (justPaused || (!counted && cur.seconds >= needed(cur)) || now - cur.sentAt > SEND_EVERY) send(cur);
  }

  function songSeconds(file) {
    var id  = findIndexByFilename(file);
    var row = id !== null ? getSongByIndex(id) : null;
    var text = row ? String(row.duration || "").replace(/<[^>]*>/g, "").trim() : "";
    return /^\d+(:\d+)+$/.test(text) ? text.split(":").reduce(function (t, p) { return t * 60 + (+p); }, 0) : 0;
  }

  // cast.js: the speaker went through these songs by itself, the last of them
  // playing now. A sleeping page saw nothing of it, so share out the time since
  // it last looked: the rest of the old song, then each song in full.
  function speakerPassed(files) {
    if (!enabled || !files.length) return;
    var now  = Date.now();
    var left = (now - lastTick) / 1000 + (now < spare.until ? spare.secs : 0);
    spare = { secs: 0, until: 0 };
    if (cur) {
      var rest = Math.min(left, Math.max(0, (cur.dur || songSeconds(cur.song)) - cur.pos));
      cur.seconds += rest;
      left -= rest;
      send(cur);
    }
    files.slice(0, -1).forEach(function (file) {
      if (!file) return;
      var play = newPlay(file, 0, now - left * 1000);
      play.dur = songSeconds(file);
      play.seconds = Math.min(left, play.dur);
      left -= play.seconds;
      send(play);
    });
    var last = files[files.length - 1];
    cur = last ? newPlay(last, 0, now - left * 1000) : null;
    lastTick = now - left * 1000; // the next tick credits the new song up to its position
    wasPlaying = true;
  }

  /* ─────────────────────── Reloads and closed tabs ────────────────────────── */
  function leave() {
    tick();
    send(cur, true);
    try {
      if (cur) sessionStorage.setItem(STORE_KEY, JSON.stringify({ at: Date.now(), play: cur }));
      else sessionStorage.removeItem(STORE_KEY);
    } catch (e) {}
  }
  window.addEventListener("pagehide", leave);
  document.addEventListener("visibilitychange", function () { if (document.hidden) leave(); });

  try {
    var saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || "null");
    sessionStorage.removeItem(STORE_KEY);
    // js.php restores the song later, so tick() compares it once it plays again
    if (enabled && saved && Date.now() - saved.at < RESUME_WITHIN) resume = saved.play;
  } catch (e) {}

  setInterval(tick, TICK);

  function setEnabled(on) {
    return post("accountUpdate", { track_history: on ? 1 : 0 }).then(function (res) {
      var ok = res.status === "success";
      if (ok) {
        tick();
        send(cur);
        enabled = on && !window.demoMode;
        currentUser.track_history = on;
        cur = null;
        showToast(on ? "Your listening history is on. Only you can see it." : "Listening history is off. What was recorded is kept.", "success");
      } else {
        showToast(res.response, "danger");
      }
      $(".accountTrackHistory").prop("checked", !!currentUser.track_history);
      $(".profileOff").prop("hidden", !!currentUser.track_history);
    }, function () {
      $(".accountTrackHistory").prop("checked", !!currentUser.track_history);
      showToast("Could not reach the server.", "danger");
    });
  }

  window.listenTracker = { setEnabled: setEnabled, speakerPassed: speakerPassed };

  $(document).on("click", ".clearHistoryBtn", function () {
    if (!window.confirm("Clear your listening history? Your plays and statistics are deleted for good.")) return;
    post("listenClear").then(function (res) {
      if (res.status === "success" && cur) cur = newPlay(cur.song, cur.pos); // don't bring the current play back
      showToast(res.response, res.status === "success" ? "success" : "danger");
    }, function () {
      showToast("Could not reach the server.", "danger");
    });
  });

  /* ───────────────────────────── Profile dialog ───────────────────────────── */
  var modal = $("#profileModal");
  if (!modal.length) return;
  var stats   = modal.find(".profileStats");
  var recent  = modal.find(".profileRecent");
  var history = modal.find(".profileHistory");
  var more    = modal.find(".profileMore");
  var nextPage = null;
  var lastDay  = null;
  var request  = 0; // only the newest answer is shown

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function num(n) { return n.toLocaleString(); }
  function plural(n, word) { return num(n) + " " + word + (n === 1 ? "" : "s"); }
  function minutes(secs) { return secs > 0 && secs < 60 ? "<1" : num(Math.round(secs / 60)); }
  function timeText(secs) {
    if (secs > 0 && secs < 60) return "<1 min";
    var m = Math.round(secs / 60);
    return m < 60 ? m + " min" : num(Math.floor(m / 60)) + " h" + (m % 60 ? " " + (m % 60) + " min" : "");
  }

  function songRow(s, side) {
    var known = s.exists && findIndexByFilename(s.song) !== null;
    var cover = known && window.coverUrl ? coverUrl(s.song, "sm") : "";
    return '<li class="profileRow' + (known ? ' profileLink" tabindex="0" data-song="' + esc(s.song) : '') + '">' +
      '<span class="coverThumb profileCover">' + (cover ? '<img class="coverImg" src="' + esc(cover) + '" alt="" loading="lazy" onerror="this.hidden=true">' : '') + '</span>' +
      '<div class="profileText"><div class="text-truncate" title="' + esc(s.title) + '">' + esc(s.title) + '</div>' +
      '<div class="text-secondary small text-truncate">' + esc(s.artist || (known ? "" : "No longer in the library")) + '</div></div>' +
      '<div class="profileSide text-secondary small">' + side + '</div>' +
      (known ? '<button type="button" class="btn btn-sm btn-icon btn-ghost-success profilePlay" title="Play" aria-label="Play ' + esc(s.title) + '">' + lucideIcon("play", "filled") + '</button>'
             : '<span class="profileNoPlay"></span>') +
    '</li>';
  }

  /* ─────────────── Chart: listening time per day or month ─────────────────── */
  function bucketDate(key) {
    var p = key.split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2] || 1);
  }
  function chartHtml(d) {
    var max = Math.max.apply(null, d.chart.map(function (b) { return b.seconds; })) / 60;
    var steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 3000, 6000, 12000, 30000];
    var step = steps.find(function (s) { return s * 4 >= max; }) || Math.ceil(max / 4);
    var top  = step * Math.max(1, Math.ceil(max / step));
    var long = d.unit === "day" ? { weekday: "short", day: "numeric", month: "short" } : { month: "long", year: "numeric" };
    var short = d.unit === "day" ? (d.chart.length <= 7 ? { weekday: "short" } : { day: "numeric", month: "short" })
                                 : (d.chart.length <= 12 ? { month: "short" } : { month: "short", year: "2-digit" });
    var every = Math.ceil(d.chart.length / 12);
    if (d.unit === "day" && d.chart.length > 7) every = 7;
    var grid = "";
    for (var g = 0; g <= top; g += step) {
      grid += '<div class="profileGrid" style="bottom:' + (g / top * 100) + '%"><span>' + (g % 60 === 0 && g ? num(g / 60) + " h" : g + (g ? " min" : "")) + '</span></div>';
    }
    var bars = d.chart.map(function (b, i) {
      var name = bucketDate(b.key).toLocaleDateString(undefined, long);
      var fromEnd = d.chart.length - 1 - i;
      return '<div class="profileBarSlot" tabindex="0" role="img" aria-label="' + esc(name + ": " + timeText(b.seconds)) + '" data-tip="' + esc(name) + '" data-value="' + esc(timeText(b.seconds)) + '">' +
        '<div class="profileBar" style="height:' + (b.seconds / 60 / top * 100) + '%"></div>' +
        (fromEnd % every === 0 ? '<span class="profileBarLabel">' + esc(bucketDate(b.key).toLocaleDateString(undefined, short)) + '</span>' : '') + '</div>';
    }).join("");
    return '<section><h2 class="profileHeading">Listening time per ' + d.unit + '</h2>' +
      '<div class="profileChart">' + grid + '<div class="profileBars">' + bars + '</div><div class="profileTip" hidden></div></div></section>';
  }
  function showTip() {
    var slot = $(this), chart = slot.closest(".profileChart"), tip = chart.find(".profileTip");
    tip.html("<strong>" + esc(slot.data("value")) + "</strong><span>" + esc(slot.data("tip")) + "</span>").prop("hidden", false);
    var c = chart[0].getBoundingClientRect(), s = this.getBoundingClientRect(), w = tip.outerWidth();
    var bar = slot.find(".profileBar")[0].getBoundingClientRect();
    tip.css({
      left: Math.max(0, Math.min(c.width - w, s.left - c.left + s.width / 2 - w / 2)),
      top:  Math.max(0, bar.top - c.top - tip.outerHeight() - 6)
    });
  }
  stats.on("mouseenter focusin", ".profileBarSlot", showTip)
       .on("mouseleave focusout", ".profileBarSlot", function () { stats.find(".profileTip").prop("hidden", true); });

  function renderStats(d) {
    modal.find(".profileSince").html(d.member_since ? "Joined " + relTime(d.member_since) : "");
    modal.find(".profileOff").prop("hidden", d.track_history);
    modal.find(".profileRange").toggle(!!d.first_play);
    if (!d.first_play) {
      stats.html(d.track_history ? '<p class="text-secondary profileEmpty">Nothing here yet. Play some music and come back.</p>' : "");
      return;
    }
    var tile = function (value, label) {
      return '<div class="profileTile"><div class="profileValue">' + value + '</div><div class="text-secondary small">' + label + '</div></div>';
    };
    var html = '<div class="profileTiles">' +
      tile(minutes(d.seconds), d.seconds >= 60 && Math.round(d.seconds / 60) === 1 ? "minute listened" : "minutes listened") +
      tile(num(d.plays), d.plays === 1 ? "play" : "plays") +
      tile(num(d.songs), d.songs === 1 ? "song" : "different songs") +
      tile(num(d.artists), d.artists === 1 ? "artist" : "different artists") + '</div>';
    if (!d.seconds) {
      stats.html(html + '<p class="text-secondary profileEmpty">You didn\'t play anything in this period.</p>');
      return;
    }
    html += chartHtml(d);
    if (d.top_songs.length) {
      html += '<div class="profileColumns"><section><h2 class="profileHeading">Most played songs</h2><ol class="profileList">' +
        d.top_songs.map(function (s) { return songRow(s, plural(s.plays, "play") + "<br>" + timeText(s.seconds)); }).join("") + '</ol></section>';
      if (d.top_artists.length) {
        html += '<section><h2 class="profileHeading">Most played artists</h2><ol class="profileList">' +
          d.top_artists.map(function (a) {
            var known = window.playlistsUI && playlistsUI.songsByArtist(a.artist).length;
            return '<li class="profileRow' + (known ? ' profileLink" tabindex="0" data-artist="' + esc(a.artist) : '') + '"><div class="profileText text-truncate" title="' + esc(a.artist) + '">' + esc(a.artist) + '</div>' +
              '<div class="profileSide text-secondary small">' + plural(a.plays, "play") + "<br>" + timeText(a.seconds) + '</div></li>';
          }).join("") + '</ol></section>';
      }
      html += '</div>';
    }
    stats.html(html);
  }

  function loadStats() {
    var mine = ++request;
    var tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    stats.addClass("loading");
    $.getJSON(apiURL, { action: "listenStats", range: modal.find("[name=profileRange]:checked").val(), tz: tz }).then(function (res) {
      if (mine !== request) return;
      if (res.status === "success") renderStats(res.data);
      else stats.html('<p class="text-danger">' + esc(res.response) + '</p>');
    }, function () {
      if (mine === request) stats.html('<p class="text-danger">Could not load your statistics.</p>');
    }).always(function () { if (mine === request) stats.removeClass("loading"); });
  }

  function loadHistory(first) {
    more.prop("disabled", true);
    $.getJSON(apiURL, { action: "listenHistory", before: first ? "" : nextPage }).then(function (res) {
      if (res.status !== "success") { showToast(res.response, "danger"); return; }
      if (first) { history.empty(); lastDay = null; }
      res.data.plays.forEach(function (p) {
        var at  = new Date(p.at * 1000);
        // A heading per day, or per "2 months ago" further back
        var date = at.getFullYear() + "-" + String(at.getMonth() + 1).padStart(2, "0") + "-" + String(at.getDate()).padStart(2, "0");
        var heading = $('<h3 class="profileDay text-secondary"></h3>').html(relTime(date));
        var day = heading.text();
        if (day !== lastDay) {
          if (/month|year/.test(day)) heading.text(day); // several days: no single date to show
          history.append(heading, '<ul class="profileList"></ul>');
          lastDay = day;
        }
        history.children("ul").last().append(songRow(p, relTime(p.at)));
      });
      nextPage = res.data.next;
      more.prop("hidden", !nextPage);
      recent.prop("hidden", !history.children().length);
    }, function () {
      showToast("Could not load your history.", "danger");
    }).always(function () { more.prop("disabled", false); });
  }

  modal.on("show.bs.modal", function () {
    tick();
    send(cur);
    loadStats();
    loadHistory(true);
  });
  modal.on("change", "[name=profileRange]", loadStats);
  modal.on("click", ".profileMore", function () { loadHistory(false); });
  modal.on("click", ".profileTurnOn", function () { setEnabled(true).then(loadStats); });

  /* ──────────────────────── Songs and artists: click and menu ─────────────── */
  function dialogModal() { return (window.bootstrap || window.tabler).Modal.getOrCreateInstance(modal[0]); } // Tabler: no global bootstrap
  // Close the profile, then do something on the page behind it.
  function leaveProfile(run) {
    modal.one("hidden.bs.modal", run);
    dialogModal().hide();
  }
  function openRow(row) {
    var artist = $(row).attr("data-artist");
    if (artist !== undefined) return leaveProfile(function () { playlistsUI.searchLibrary(artist); });
    var id = findIndexByFilename($(row).attr("data-song"));
    if (id !== null) playSong(id);
  }
  modal.on("click", ".profileLink", function () { openRow(this); }); // the play button too
  modal.on("keydown", ".profileLink", function (e) {
    if (e.key !== "Enter" || e.target !== this) return;
    e.preventDefault();
    openRow(this);
  });
  if (window.playlistsUI) playlistsUI.itemMenus(modal, ".profileLink", function (row, at) {
    var artist = $(row).attr("data-artist");
    if (artist !== undefined) return playlistsUI.artistMenu(row, artist, at, { leave: leaveProfile });
    var id = findIndexByFilename($(row).attr("data-song"));
    if (id !== null) playlistsUI.songMenu(row, id, at, { view: false, leave: leaveProfile });
  });

  $(document).on("click", ".openProfile", function (e) {
    e.preventDefault();
    var open = function () { dialogModal().show(); };
    var settings = $("#configModal");
    if (!settings.hasClass("show")) { open(); return; }
    settings.one("hidden.bs.modal", open);
    (window.bootstrap || window.tabler).Modal.getOrCreateInstance(settings[0]).hide();
  });
})();
