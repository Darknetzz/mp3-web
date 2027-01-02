/* ──────────────────────────────────────────────────────────────────────────
 * Lyrics panel: lyrics for the current song from its .lrc file or LRCLIB (via
 * api.php, which caches LRCLIB's answers). Synced lyrics highlight and follow the current line;
 * click a line to jump there. Plain lyrics are shown as text.
 *
 * Admins can edit a song's .lrc file here. Unsaved text stays while the panel is closed
 * or another song plays.
 *
 * panels.js places it next to the queue and song info panels.
 * Uses globals from js.php: songName, songInfo, player, seekBy, sessionBlocked, lucideIcon, apiURL,
 * csrfToken, showToast, findIndexByFilename, getSongByIndex, library.
 * ────────────────────────────────────────────────────────────────────────── */
(function () {
  "use strict";

  var OPEN_KEY = "lyricsPanelOpen";
  var panel = $("#lyricsPanel");
  if (!panel.length) return;
  var body = panel.find(".lyricsBody");
  var source = panel.find(".lyricsSource");

  var loadedFor = null;   // song whose lyrics are shown (or loading)
  var request = null;
  var lines = null;       // synced: [[seconds, text], …]
  var lineEls = null;
  var activeLine = -1;
  var timer = null;
  var userScrollUntil = 0; // don't auto-scroll right after the user scrolled
  var cache = {};          // song → API data, for this page load
  var editor = panel.find(".lyricsEditor"); // admins only
  var area = editor.find(".lyricsText");
  var editBtn = panel.find(".lyricsEditBtn");
  var draft = null;        // being edited: { song, text (as saved), version, ready, busy }

  function esc(str) {
    return $("<div>").text(str == null ? "" : String(str)).html();
  }
  function isOpen() {
    return !panel.prop("hidden");
  }

  /* ──────────────────────────────── Rendering ─────────────────────────────── */
  function showMessage(icon, title, detail) {
    lines = lineEls = null;
    activeLine = -1;
    body.html(
      '<div class="lyricsEmpty text-secondary">' +
        (icon ? '<div class="lyricsEmptyIcon">' + lucideIcon(icon) + '</div>' : "") +
        '<div class="lyricsEmptyTitle">' + esc(title) + '</div>' +
        (detail ? '<div class="small">' + detail + '</div>' : "") +
      '</div>'
    );
  }

  // The song's mark in the list, as lyricsState() in lyrics.php has it
  function setMark(songs, state) {
    var changed = [].concat(songs).map(function (song) {
      var id = findIndexByFilename(song);
      return id !== null ? getSongByIndex(id) : null;
    }).filter(function (row) { return row && row.lyrics !== state; });
    if (!changed.length) return;
    changed.forEach(function (row) { row.lyrics = state; });
    songTable.updateInPlace(changed.map(function (row) { return row.id; }));
  }
  // Song.mp3 and Song.ogg have the same Song.lrc
  function sharing(song) {
    var stem = function (s) { return s.replace(/\.[^.\/]+$/, ""); };
    return library.filter(function (row) { return row._song && stem(row._song) === stem(song) && getSongByIndex(row.id) === row; })
      .map(function (row) { return row._song; });
  }
  function stateOf(data) {
    if (data.synced && data.synced.length) return "synced";
    return data.plain ? "plain" : data.instrumental ? "instrumental" : "none";
  }

  function render(song, data) {
    if (!data.found) {
      source.text("");
      var tried = (data.tried || []).slice(0, 3).map(esc).join("<br>");
      showMessage("mic-vocal", "No lyrics found",
        "LRCLIB has nothing for this song." + (tried ? '<div class="lyricsTried">Looked for:<br>' + tried + '</div>' : ""));
      return;
    }
    var m = data.match || {};
    if (data.source === "file") source.text("From the song's .lrc file");
    else source.html(esc([m.artist, m.title].filter(Boolean).join(" – ")) +
      ' · <a href="https://lrclib.net" target="_blank" rel="noopener">LRCLIB</a>');

    if (data.instrumental && !data.synced && !data.plain) {
      showMessage("music", "Instrumental", "This song has no lyrics.");
      return;
    }
    if (data.synced && data.synced.length) {
      lines = data.synced;
      var html = '<ol class="lyricsLines lyricsSynced">';
      lines.forEach(function (l, i) {
        html += '<li class="lyLine" data-i="' + i + '" tabindex="-1">' + (l[1] ? esc(l[1]) : '<span class="lyGap">♪</span>') + '</li>';
      });
      body.html(html + '</ol>');
      lineEls = body.find(".lyLine");
      activeLine = -1;
      body.scrollTop(0);
      tick(true);
      return;
    }
    lines = lineEls = null;
    activeLine = -1;
    body.html('<div class="lyricsLines lyricsPlain">' + esc(data.plain) + '</div>').scrollTop(0);
  }

  function load(song) {
    loadedFor = song;
    editBtn.prop("hidden", !song);
    if (request) { request.abort(); request = null; }
    if (!song) {
      source.text("");
      showMessage("", "Nothing is playing.");
      return;
    }
    if (cache[song]) {
      render(song, cache[song]);
      return;
    }
    source.text("");
    lines = lineEls = null;
    body.html('<div class="lyricsEmpty text-secondary"><div class="spinner-border spinner-border-sm" role="status"></div><div>Looking for lyrics…</div></div>');
    request = $.ajax({ url: "api.php", data: { action: "lyrics", song: song }, dataType: "json", timeout: 60000 })
      .done(function (res) {
        if (song !== loadedFor) return;
        if (res && res.status === "success" && res.data) {
          cache[song] = res.data;
          setMark(song, stateOf(res.data));
          render(song, res.data);
        } else {
          showMessage("", "Couldn't load lyrics", esc(res && res.response ? res.response : "Unknown error."));
        }
      })
      .fail(function (xhr, status) {
        if (status === "abort" || song !== loadedFor) return;
        showMessage("", "Couldn't load lyrics", "Check the connection and try again.");
        loadedFor = null; // retry on the next tick
      })
      .always(function () { request = null; });
  }

  /* ─────────────────────────────── Sync to time ───────────────────────────── */
  function lineAt(t) {
    if (!lines) return -1;
    var lo = 0, hi = lines.length - 1, ans = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (lines[mid][0] <= t + 0.15) { ans = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return ans;
  }

  function tick(force) {
    if (!isOpen()) return;
    if (draft) return showStamp();
    var song = window.songName || null;
    if (song !== loadedFor) {
      load(song);
      return;
    }
    if (!lines || !lineEls) return;
    var i = lineAt(player.getTime() || 0);
    if (i === activeLine && !force) return;
    if (activeLine >= 0) lineEls.eq(activeLine).removeClass("active");
    activeLine = i;
    lineEls.removeClass("past");
    if (i >= 0) {
      lineEls.slice(0, i).addClass("past");
      var el = lineEls.eq(i).addClass("active")[0];
      if (Date.now() > userScrollUntil) {
        var top = el.offsetTop - body[0].clientHeight / 2 + el.offsetHeight / 2;
        body.stop(true).animate({ scrollTop: Math.max(0, top) }, force ? 0 : 250);
      }
    }
  }

  // Pause auto-scrolling for a moment while the user scrolls the lyrics.
  body.on("wheel touchmove", function () { userScrollUntil = Date.now() + 4000; });

  // Click (or Enter on) a synced line to jump there.
  body.on("click", ".lyLine", function () {
    if (!lines || !window.songName) return;
    var t = lines[+$(this).data("i")][0];
    if (sessionBlocked()) return;
    seekBy(t - (player.getTime() || 0));
    userScrollUntil = 0;
    tick(true);
  });

  /* ───────────────────────────────── Editing ──────────────────────────────── */
  function dirty() { return !!draft && draft.ready && area.val() !== draft.text; }
  function canStamp() { return !!draft && draft.ready && !draft.busy && draft.song === window.songName; }
  function showStamp() {
    var on = canStamp();
    editor.find(".lyricsStamp").prop("disabled", !on)
      .attr("title", on ? "Put the song's current time on this line (Ctrl+Enter)" : "Play this song to stamp times");
  }
  function setBusy(on) {
    draft.busy = on;
    area.prop("readOnly", on || !draft.ready);
    editor.find(".lyricsSave, .lyricsDelete").prop("disabled", on || !draft.ready);
    showStamp();
  }
  function showEditor(on) {
    panel.toggleClass("lyricsEditing", on).find("h3").text(on ? "Edit lyrics" : "Lyrics");
    editor.prop("hidden", !on);
    body.prop("hidden", on);
    if (on) editBtn.prop("hidden", true);
  }

  function edit(song) {
    if (!song) return;
    if (!draft || draft.song !== song) {
      // The answer belongs to the song that is being saved
      if (draft && draft.ready && draft.busy) return showToast("Still saving the lyrics. Try again in a moment.", "warning");
      if (dirty() && !window.confirm("Discard your unsaved changes to the lyrics of “" + songInfo(draft.song).title + "”?")) return;
      if (request) request.abort();
      startEdit(song);
    }
    if (!isOpen()) setOpen(true);
    area.trigger("focus");
  }
  function startEdit(song) {
    var mine = draft = { song: song, text: "", version: "", ready: false };
    showEditor(true);
    source.text(songInfo(song).title);
    area.val("");
    editor.find(".lyricsDelete").prop("hidden", true);
    editor.find(".lyricsEditorNote").text("Loading…");
    setBusy(true);
    $.ajax({ url: apiURL, data: { action: "lyricsEdit", song: song }, dataType: "json", timeout: 60000 }).then(function (res) {
      if (draft !== mine) return;
      if (!res || res.status !== "success") return failed(res);
      var d = res.data, file = "“" + d.name + "”";
      draft.version = d.version;
      draft.ready = true;
      area.val(d.text);
      draft.text = area.val();
      var start = /^(?:\s*\[[a-z#]+:[^\]]*\][ \t]*(?:\n|$))*\s*/i.exec(draft.text)[0].length; // after [ti:…], [ar:…]
      area[0].setSelectionRange(start, start);
      area.scrollTop(0);
      if (d.source !== "unreachable") setMark(d.source === "file" ? sharing(song) : song, d.state);
      editor.find(".lyricsDelete").prop("hidden", d.source !== "file");
      editor.find(".lyricsEditorNote").text({
        file: "Saved in " + file + ".",
        lrclib: "From LRCLIB. Saving puts them in " + file + " next to the song.",
        none: "No lyrics yet. Saving puts them in " + file + " next to the song.",
        unreachable: "LRCLIB can't be reached, so this starts empty. Saving puts the lyrics in " + file + " next to the song.",
      }[d.source] + " A time like [01:23.45] in front of a line says when it's sung.");
      setBusy(false);
      area.trigger("focus");
    }, function () { if (draft === mine) failed(); });

    function failed(res) {
      showToast((res && res.response) || "Couldn't load the lyrics.", "danger");
      endEdit();
    }
  }
  function endEdit() {
    draft = null;
    showEditor(false);
    loadedFor = undefined; // show the playing song's lyrics again
    tick(true);
  }

  // Save or delete. `done` gets the answer's data.
  function send(action, data, question, done) {
    if (!draft || !draft.ready || draft.busy) return;
    var mine = draft;
    setBusy(true);
    $.ajax({ url: apiURL, type: "POST", dataType: "json",
      data: $.extend({ action: action, csrf_token: csrfToken, song: mine.song, version: mine.version }, data) }).then(function (res) {
      setBusy(false);
      if (res && res.status === "success") {
        var songs = sharing(mine.song);
        songs.forEach(function (song) { delete cache[song]; });
        if (done) done(mine.song, res.data);
        if (action === "lyricsDelete") setMark(songs, ""); // of the others, LRCLIB's lyrics aren't known here
        setMark(action === "lyricsDelete" ? mine.song : songs, res.data.state);
        showToast(res.response, "success");
        endEdit();
      } else if (res && res.data && res.data.conflict) {
        if (!window.confirm(res.response + " " + question)) return;
        mine.version = res.data.version;
        send(action, data, question, done);
      } else {
        showToast((res && res.response) || "Something went wrong.", "danger");
      }
    }, function () {
      setBusy(false);
      showToast("Something went wrong. Your text is still here.", "danger");
    });
  }
  function save() {
    send("lyricsSave", { text: area.val() }, "Replace them with yours?", function (song, d) { cache[song] = d.lyrics; });
  }

  // Put the playing time on the caret's line and go to the next one
  function stamp() {
    if (!canStamp()) return;
    var el = area[0], text = el.value, at = el.selectionStart;
    var from = at ? text.lastIndexOf("\n", at - 1) + 1 : 0;
    var to = text.indexOf("\n", at);
    if (to === -1) to = text.length;
    var offset = /^\[offset:\s*([+-]?\d+)\s*\]/mi.exec(text); // is subtracted again when shown
    var cs = Math.max(0, Math.round((player.getTime() || 0) * 100 + (offset ? offset[1] / 10 : 0))), two = function (n) { return String(n).padStart(2, "0"); };
    var line = "[" + two(Math.floor(cs / 6000)) + ":" + two(Math.floor(cs / 100) % 60) + "." + two(cs % 100) + "]" +
      text.slice(from, to).replace(/^\s*\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/, "");
    el.setRangeText(line, from, to, "end");
    var next = from + line.length;
    next += /^\s*/.exec(el.value.slice(next))[0].length; // past empty lines
    el.setSelectionRange(next, next);
    // Lines don't wrap, so they are all equally high
    var row = el.value.slice(0, next).split("\n").length;
    el.scrollTop = row * parseFloat(getComputedStyle(el).lineHeight) - el.clientHeight / 2;
    el.focus();
  }

  editBtn.on("click", function () { edit(window.songName); });
  editor.on("submit", function (e) { e.preventDefault(); save(); });
  editor.find(".lyricsStamp").on("mousedown", function (e) { e.preventDefault(); }) // the text keeps the focus
    .on("click", stamp);
  editor.find(".lyricsCancel").on("click", function () {
    if (draft.busy && draft.ready) return; // saving
    if (!dirty() || window.confirm("Discard your unsaved changes?")) endEdit();
  });
  editor.find(".lyricsDelete").on("click", function () {
    var others = sharing(draft.song).filter(function (s) { return s !== draft.song; });
    if (!window.confirm("Delete the lyrics file of “" + songInfo(draft.song).title + "”? It is moved to the “deleted” folder." +
      (others.length ? " These songs use it too: " + others.join(", ") : ""))) return;
    send("lyricsDelete", {}, "Delete them anyway?");
  });
  area.on("keydown", function (e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.key === "Enter") stamp();
    else if (e.key.toLowerCase() === "s") save();
    else return;
    e.preventDefault();
  });
  window.addEventListener("beforeunload", function (e) { if (dirty()) e.preventDefault(); });

  /* ──────────────────────────────── Open/close ────────────────────────────── */
  function setOpen(on, opts) {
    panel.prop("hidden", !on);
    if (on) sidePanels.opened("lyrics", opts);
    else sidePanels.closed("lyrics");
    $(".lyricsToggleBtn").toggleClass("active", on).attr("aria-expanded", on ? "true" : "false");
    if (!opts || opts.save !== false) {
      try { localStorage.setItem(OPEN_KEY, on ? "1" : "0"); } catch (e) {}
    }
    clearInterval(timer);
    timer = null;
    if (on) {
      timer = setInterval(tick, 250);
      loadedFor = undefined; // reload for the current song
      tick(true);
    }
  }
  sidePanels.register("lyrics", panel[0], function (opts) { setOpen(false, opts); });
  function toggle() {
    var on = !isOpen();
    setOpen(on);
    if (on) panel.find(".lyricsPanelClose").trigger("focus");
  }

  $(".lyricsToggleBtn").on("click", toggle);
  panel.find(".lyricsPanelClose").on("click", function () {
    setOpen(false);
    $(".lyricsToggleBtn:visible").first().trigger("focus");
  });
  panel.on("keydown", function (e) {
    if (e.key === "Escape" && !draft && !$(".popMenu:visible").length) {
      setOpen(false);
      $(".lyricsToggleBtn:visible").first().trigger("focus");
    }
  });

  window.lyricsPanel = {
    toggle: toggle,
    open: function () { setOpen(true); },
    close: function () { if (isOpen()) setOpen(false); },
    edit: editor.length ? edit : null, // admins only
  };
  $(function () {
    var saved = false;
    try { saved = localStorage.getItem(OPEN_KEY) === "1"; } catch (e) {}
    if (saved) setOpen(true, { save: false });
  });
})();
