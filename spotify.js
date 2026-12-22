/* ──────────────────────────────────────────────────────────────────────────
 * Import from Spotify: connecting an account (Settings → Account) and the
 * import dialog: pick a playlist or paste a link → read it page by page →
 * review what matched → save. spotifyapi.php does the talking to Spotify.
 * Uses globals from js.php: apiURL, csrfToken, currentUser, demoMode, showToast,
 * lucideIcon; and playlistsUI (playlists.js) for the dialog and the result.
 * ────────────────────────────────────────────────────────────────────────── */
(function () {
  "use strict";

  if (!window.currentUser || !(currentUser.id > 0) || window.demoMode || !window.playlistsUI) return;

  // Spotify has to know this exact address
  var redirectUri = new URL("spotify.php", location.href.split(/[?#]/)[0]).href;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function post(action, data) {
    return $.ajax({ url: apiURL, type: "POST", dataType: "json", data: $.extend({ action: action, csrf_token: csrfToken }, data || {}) });
  }
  function status() {
    return $.ajax({ url: apiURL, data: { action: "spotifyStatus" }, dataType: "json", cache: false }).then(function (res) { return res.data; });
  }
  function offline() { showToast("Could not reach the server.", "danger"); }
  function length(secs) { return secs ? Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0") : "?"; }
  function songs(n) { return n.toLocaleString() + (n === 1 ? " song" : " songs"); }

  function connect() {
    post("spotifyConnect", { redirect_uri: redirectUri }).then(function (res) {
      if (res.status === "success") location.href = res.data.url;
      else showToast(res.response, "danger");
    }, offline);
  }

  /* ─────────────────────────────── Settings ──────────────────────────────── */
  function showAccount() {
    var row = $(".accountSpotify");
    status().then(function (s) {
      row.prop("hidden", !s.configured && !s.connected);
      row.find(".settingDesc").text(s.connected
        ? "Connected" + (s.name ? " as " + s.name : "") + ". Spotify asks you to connect again after " + new Date(s.until * 1000).toLocaleDateString() + "."
        : "Connect your account to import playlists and songs from Spotify.");
      row.find("button").text(s.connected ? "Disconnect" : "Connect Spotify").data("connected", s.connected)
        .toggleClass("btn-outline-danger", s.connected).toggleClass("btn-success", !s.connected);
    });
  }
  $("#configModal").on("show.bs.modal", showAccount);
  $(".accountSpotify").on("click", "button", function () {
    if (!$(this).data("connected")) return connect();
    post("spotifyDisconnect").then(function (res) {
      showToast(res.response, res.status === "success" ? "success" : "danger");
      showAccount();
    }, offline);
  });
  $('.settingInput[data-key="spotify_client_id"]').closest(".settingRow").find(".settingDesc")
    .append($("<div>").append("Add this redirect URI to the app: ", $("<code>").text(redirectUri), " ",
      $('<button type="button" class="btn btn-link btn-sm p-0">Copy</button>').on("click", function () { playlistsUI.copyText(redirectUri); }),
      /^http:\/\/(?!127\.0\.0\.1:|\[::1\]:)/.test(redirectUri) ? '<div class="text-warning">Spotify needs HTTPS, so it won\'t accept this address. Open the site with https:// first.</div>' : ""));

  // Back from Spotify (spotify.php)
  var back = new URLSearchParams(location.search).get("spotify");
  if (back) {
    history.replaceState(null, "", location.pathname + location.hash);
    $(function () {
      if (back === "connected") { showToast("Spotify is connected.", "success"); open(); }
      else if (back === "denied") showToast("Spotify was not connected.", "info");
      else showToast("Could not connect Spotify. Try again.", "danger");
    });
  }

  /* ─────────────────────────────── Dialog ────────────────────────────────── */
  var run = 0; // a new or closed dialog ends what the old one was loading
  function step(title, body, submit, onSubmit) {
    run++;
    return playlistsUI.openSteps('<h3 id="plDialogTitle">' + esc(title) + '</h3>' + body +
      '<div class="plDialogButtons"><button type="button" class="btn btn-outline-secondary btn-pill" data-dismiss>' + (submit ? "Cancel" : "Close") + '</button>' +
      (submit ? '<button type="submit" class="btn btn-success btn-pill">' + esc(submit) + '</button>' : "") + '</div>', onSubmit || function () { playlistsUI.closeDialog(); });
  }
  function shown(form) { return form.is(":visible"); }
  function askConnect(text) {
    step("Import from Spotify", '<p class="text-secondary">' + esc(text) + '</p>', "Connect Spotify", connect);
  }
  // An error from the server while a step is open
  function stopped(res) {
    if (res.data && res.data.reconnect) return askConnect(res.response);
    step("Import from Spotify", '<p class="text-danger">' + esc(res.response) + '</p>', "Back", open);
  }

  function open() {
    status().then(function (s) {
      if (!s.configured) {
        step("Import from Spotify", '<p class="text-secondary">' + (window.isAdminUser
          ? "Add a Spotify Client ID in Settings → Library first. The redirect URI to register is shown there."
          : "Spotify import isn't set up. Ask an admin to add a Client ID in Settings → Library.") + '</p>');
      } else if (!s.connected) askConnect("Connect your Spotify account to read your playlists. mp3-web can't change anything there.");
      else choose();
    }, offline);
  }

  function choose() {
    var form = step("Import from Spotify",
      '<label class="form-label small mb-1" for="spLink">Playlist or song link</label>' +
      '<input type="text" class="form-control mb-3" id="spLink" autocomplete="off" placeholder="https://open.spotify.com/playlist/…">' +
      '<div class="form-label small mb-1">Your playlists</div><div class="spList spMine"><div class="text-secondary small">Loading…</div></div>',
      "Next", function (f) {
        var link = f.find("#spLink").val().trim();
        if (link) read(link); else f.find("#spLink").trigger("focus");
      });
    var mine = form.find(".spMine"), turn = run;
    mine.on("click", ".spPick", function () { read("spotify:playlist:" + $(this).attr("data-id")); });
    (function load(offset) {
      post("spotifyPlaylists", { offset: offset }).then(function (res) {
        if (turn !== run || !shown(form)) return;
        if (res.status !== "success") {
          if (res.data && res.data.reconnect) return stopped(res);
          mine.html('<div class="text-danger small">' + esc(res.response) + '</div>');
          return;
        }
        if (!offset) mine.empty();
        mine.append(res.data.playlists.map(function (p) {
          return '<button type="button" class="spRow spPick" data-id="' + esc(p.id) + '"><div>' + esc(p.name) +
            '<div class="text-secondary small">' + esc(p.owner) + '</div></div><span class="text-secondary small">' + songs(p.count) + '</span></button>';
        }).join(""));
        if (res.data.next !== null) load(res.data.next);
        else if (!mine.children().length) mine.html('<div class="text-secondary small">You have no playlists on Spotify.</div>');
      }, function () { if (turn === run) mine.html('<div class="text-danger small">Could not reach the server.</div>'); });
    })(0);
  }

  function read(link) {
    var form = step("Reading from Spotify…",
      '<div class="progress mb-2"><div class="progress-bar" style="width:0"></div></div><div class="text-secondary small spCount" aria-live="polite">Loading…</div>');
    var turn = run, found = [], first = null;
    (function load(offset) {
      post("spotifyPage", { link: link, offset: offset }).then(function (res) {
        if (turn !== run || !shown(form)) return;
        if (res.status !== "success") return stopped(res);
        first = first || res.data;
        found = found.concat(res.data.songs);
        if (res.data.next !== null) {
          form.find(".progress-bar").css("width", Math.min(100, res.data.next / Math.max(1, first.total) * 100) + "%");
          form.find(".spCount").text(res.data.next.toLocaleString() + " of " + songs(first.total));
          return load(res.data.next);
        }
        if (!found.length) return stopped({ response: "There are no songs in that playlist." });
        review(first, found);
      }, function () { if (turn === run && shown(form)) stopped({ response: "Could not reach the server." }); });
    })(0);
  }

  function review(source, found) {
    var by = { sure: [], uncertain: [], missing: [] };
    found.forEach(function (s, i) { by[s.status].push(i); });
    var text = function (s) { return '<div>' + esc(s.title) + '<div class="text-secondary small">' + esc(s.artists.join(", ")) + " · " + length(s.seconds) + '</div>'; };
    var name = function (c) { return esc((c.artist ? c.artist + " – " : "") + c.title) + " (" + length(c.seconds) + ")"; };
    var group = function (key, title, open, row) {
      return by[key].length ? '<details class="spGroup"' + (open ? " open" : "") + '><summary>' + title + " (" + by[key].length.toLocaleString() + ")</summary>" +
        '<div class="spList">' + by[key].map(function (i) { return '<label class="spRow">' + row(found[i], i) + '</label>'; }).join("") + '</div></details>' : "";
    };
    var single = source.type === "track";
    var lists = playlistsUI.editableLists();
    var form = step(single ? "Import song" : "Import “" + source.name + "”",
      group("sure", "In your library", single, function (s) { return text(s) + '<div class="small">' + name(s.candidates[0]) + '</div></div>'; }) +
      group("uncertain", "Not sure: tick the right ones", true, function (s, i) {
        return '<input type="checkbox" class="form-check-input" data-i="' + i + '">' + text(s) +
          (s.candidates.length > 1 ? '<select class="form-select form-select-sm mt-1" aria-label="Song to use for ' + esc(s.title) + '">' +
            s.candidates.map(function (c) { return '<option value="' + esc(c.song) + '">' + name(c) + '</option>'; }).join("") + '</select>'
            : '<div class="small">' + name(s.candidates[0]) + '</div>') + '</div>';
      }) +
      group("missing", "Missing", single, function (s) { return text(s) + '</div>'; }) +
      (by.uncertain.length + by.missing.length ? '<p class="text-secondary small">Missing songs, and those you don\'t tick, are kept on the playlist\'s list of missing songs.</p>' : "") +
      '<div class="spTarget"><select class="form-select spInto" aria-label="Add to">' + (single ? "" : '<option value="">New playlist</option>') +
        lists.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join("") + (single ? '<option value="">New playlist</option>' : "") + '</select>' +
      '<input type="text" class="form-control spName" maxlength="60" aria-label="Name of the new playlist" placeholder="Playlist name" value="' + esc(source.name) + '"' + (single && lists.length ? " hidden" : "") + '></div>',
      "Import", save);
    form.find(".spInto").on("change", function () { form.find(".spName").prop("hidden", this.value !== ""); });
    form.find(".spGroup select").on("change", function () { $(this).closest(".spRow").find("input").prop("checked", true); });

    function save(f) {
      var button = f.find("button[type=submit]");
      if (button.prop("disabled")) return;
      var into = f.find(".spInto").val();
      if (into === "" && !f.find(".spName").val().trim()) { f.find(".spName").trigger("focus"); return; }
      var chosen = {};
      f.find(".spGroup input:checked").each(function () {
        var i = +$(this).attr("data-i");
        chosen[i] = $(this).closest(".spRow").find("select").val() || found[i].candidates[0].song;
      });
      button.prop("disabled", true);
      // One field of JSON: PHP drops form fields after the first 1000
      post("spotifyImport", { data: JSON.stringify({ playlist: into, name: f.find(".spName").val(), items: found.map(function (s, i) {
        return { id: s.id, title: s.title, artists: s.artists, seconds: s.seconds, song: s.status === "sure" ? s.candidates[0].song : chosen[i] || null };
      }) }) }).then(function (res) {
        button.prop("disabled", false);
        if (res.status !== "success") { showToast(res.response, "danger"); return; }
        playlistsUI.closeDialog();
        showToast(res.response, "success");
        playlistsUI.imported(res.data);
      }, function () { button.prop("disabled", false); offline(); });
    }
  }

  window.spotifyImport = { open: open };
})();
