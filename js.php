<!--
/* ────────────────────────────────────────────────────────────────────────── */
/*                                 JAVASCRIPT                                 */
/* ────────────────────────────────────────────────────────────────────────── */
-->
<script>
  var playlistTable         = $('#playlistTable');
  // var pauseIcon             = "⏸ ";
  // var playIcon              = "⏵ ";
  // Same markup as icon() in functions.php; name must be in assets/icons/build.py
  var PAGE_ICON             = <?= json_encode(PAGE_ICON) ?>; // see pageSprite() in functions.php
  function lucideIcon(name, cls) {
    return '<svg class="lucide icon-' + name + (cls ? ' ' + cls : '') + '" aria-hidden="true" focusable="false">' +
           '<use href="' + PAGE_ICON + name + '"></use></svg>';
  }
  // A user's round picture: their image (avatar: its token, or null) over their initial
  function userAvatarHtml(id, name, avatar, cls) {
    var span = $('<span class="userAvatar" aria-hidden="true"></span>').addClass(cls || "").text(String(name || "").charAt(0).toUpperCase());
    if (avatar) span.append($('<img alt="" onerror="this.remove()">').attr("src", "api.php?action=userAvatar&id=" + id + "&v=" + encodeURIComponent(avatar)));
    return span[0].outerHTML;
  }
  var pauseIconHTML         = '<?= icon('pause', filled: true) ?>';
  var playIconHTML          = '<?= icon('play', filled: true) ?>';
  var playing               = false;
  var shuffle               = false;
  var repeatMode            = "off"; // "off", "playlist" (start over at its end) or "song"
  var duration              = 0;
  var currentTime           = 0;
  var currentIndex          = 0;
  var apiURL                = "api.php";
  var queue                 = [];
  // Songs actually played, for Previous (newest last), and the songs Previous
  // stepped back from, which Next replays before the queue order resumes.
  var playHistory           = [];
  var forwardHistory        = [];
  var HISTORY_MAX           = 200;
  var RESTART_AFTER         = 3; // seconds: Previous restarts the song after this
  var activeClass           = "table-active text-success";
  var warningClass          = "text-warning border border-warning is-warning";
  var successClass          = "text-success border border-success is-valid";
  var csrfToken             = '<?= htmlspecialchars($_SESSION['csrf_token'] ?? '', ENT_QUOTES, 'UTF-8') ?>';
  var demoMode              = <?= json_encode(getConfig("env") === "demo") ?>; // file and playlist actions are disabled
  var uploadMax             = <?= json_encode(uploadMaxBytes()) ?>; // bytes per request, 0: no limit
  // Signed-in user (or the stand-in when login is off). isAdminUser only hides
  // controls; the server checks every action itself.
  var currentUser           = <?= json_encode(currentUser() ? userPublic(currentUser()) + ["signed_in" => isSignedIn(), "track_history" => !empty(currentUser()['track_history']), "avatar_crop" => (string) (currentUser()['avatar_crop'] ?? '')] : null) ?>;
  var isAdminUser           = <?= json_encode(isAdmin()) ?>;
  // Cast devices and external players have no session: media URLs carry a signed token.
  var mediaToken            = <?= json_encode(authRequired() ? streamToken() : "") ?>;
  function withMediaToken(url) {
    return mediaToken ? url + (url.indexOf("?") === -1 ? "?" : "&") + "t=" + encodeURIComponent(mediaToken) : url;
  }
  var pageVersion           = <?= json_encode(pageVersion()) ?>; // read by update.js
  var siteTitle             = <?= json_encode(getConfig("site_title")) ?>;
  var defaultVolume         = <?= json_encode((float) getConfig("default_volume")) ?>;
  window.loudnessEqualization = <?= json_encode((bool) getConfig("loudness_equalization")) ?>; // read by audiograph.js
  // Autoplay (play the next song when one ends): the playbar toggle is remembered
  // per browser; the autoplay_next setting is the default.
  var autoplayNext          = (function() {
    try {
      var saved = localStorage.getItem("autoplayNext");
      if (saved === "1" || saved === "0") return saved === "1";
    } catch (e) {}
    return <?= json_encode((bool) getConfig("autoplay_next")) ?>;
  })();
  var seekStep              = <?= json_encode(max(1, (int) getConfig("seek_step"))) ?>;
  var startShuffle          = <?= json_encode((bool) getConfig("start_shuffle")) ?>;
  var startRepeat           = <?= json_encode((string) getConfig("start_repeat")) ?>;
  var rememberPosition      = <?= json_encode((bool) getConfig("remember_position")) ?>;
  var castEndAction         = <?= json_encode((string) getConfig("cast_end_action")) ?>; // "continue" or "pause"
  var playerTimeFormat      = <?= json_encode((string) getConfig("player_time_format")) ?>; // "total" or "remaining"
  var autoScroll            = <?= json_encode((bool) getConfig("auto_scroll")) ?>;
  var autoScrollOnEnd       = <?= json_encode((bool) getConfig("auto_scroll_on_end")) ?>;
  var holdSongMenu          = <?= json_encode((bool) getConfig("hold_song_menu")) ?>; // read by playlists.js
  var noSongText            = <?= json_encode((string) getConfig("no_song_text")) ?>;
  // Read by waveform.js; the settings modal updates it live via waveform.configure()
  window.waveformConfig     = {
    enabled:     <?= json_encode((bool) getConfig("show_waveform")) ?>,
    placement:   <?= json_encode((string) getConfig("waveform_placement")) ?>,
    style:       <?= json_encode((string) getConfig("waveform_style")) ?>,
    bars:        <?= json_encode((int) getConfig("waveform_bars")) ?>,
    color:       <?= json_encode((string) getConfig("waveform_color")) ?>,
    customColor: <?= json_encode((string) getConfig("waveform_custom_color")) ?>,
    opacity:     <?= json_encode((float) getConfig("waveform_opacity")) ?>,
    sensitivity: <?= json_encode((float) getConfig("waveform_sensitivity")) ?>,
  };
  var stateKey              = "playerState";
  var songName              = null;
  var sessionCode           = <?= json_encode(sessionValidCode($_SESSION['session_code'] ?? null) ? $_SESSION['session_code'] : null) ?>;
  var displayName           = <?= json_encode(sessionDisplayName()) ?>;
  var userPrefs             = <?= json_encode(userPrefs()) ?>;
  // The account's player, shared by its devices (playersync.js); null without an account
  var playerShare           = <?= json_encode(playerSyncEnabled() ? playerView(currentUserId(), '') : null) ?>;

  /* ───────────────────────── Listening session hooks ──────────────────────── */
  // session.js defines window.sessionSync. These stay no-ops outside a session.
  function sessionBlocked() {
    if (window.sessionSync && sessionSync.blocks()) {
      sessionSync.denied();
      return true;
    }
    return false;
  }
  function sessionChanged(override) {
    if (window.sessionSync) sessionSync.localChange(override);
    if (window.playerSync) playerSync.changed(override);
  }
  // Another of the user's devices is playing (playersync.js): it carries out the
  // command instead of this page. True when it was passed on.
  function forwarded(command) {
    return !!(window.playerSync && playerSync.forward(command));
  }
  // Called when the current song finishes (locally or on a Cast speaker).
  // True while the next song starts because the last one finished, so
  // scrollToActiveSong can leave the list where the user put it.
  var advancingOnEnd = false;
  function onSongEnded() {
    advancingOnEnd = true;
    try { advanceOnEnd(); } finally { advancingOnEnd = false; }
  }
  function advanceOnEnd() {
    if (!autoplayNext && repeatMode !== "song") {
      // Stop at the end of the song instead of moving on.
      if (window.sessionSync && sessionSync.active() && !sessionSync.canControl()) return;
      stopAtEnd();
      return;
    }
    if (window.sessionSync && sessionSync.active()) {
      sessionSync.songEnded();
      return;
    }
    if (nothingFollows()) {
      stopAtEnd();
      return;
    }
    if (repeatMode === "song" && window.currentIndex !== undefined) {
      playSong(window.currentIndex);
      return;
    }
    nextSong();
  }

  function stopAtEnd() {
    setPlayingUI(false);
    sessionChanged({ playing: false });
  }
  // Repeat is off and this was the last song.
  function nothingFollows() {
    return repeatMode === "off" && !queue.length && !songsAhead(1).length;
  }

  // A damaged spot in a file (corrupt MP3 frames) makes the browser, and a Cast
  // speaker, stop with a decode error. Pressing Play again only reached the
  // same spot and stopped after a split second. Skip a little past it and
  // carry on; when that keeps failing, move on to the next song.
  var badSpot = { song: null, at: 0, tries: 0 };
  function skipBadSpot(at, where) {
    if (!songName) return;
    at = +at || 0;
    if (badSpot.song !== songName || Math.abs(at - badSpot.at) > 15) {
      badSpot = { song: songName, at: at, tries: 0 }; // a new song, or another spot
    }
    badSpot.tries++;
    var skipTo = badSpot.at + badSpot.tries; // 1 s past it, then 2 s, 3 s…
    var d = player.getDuration() || duration || 0;
    console.warn("Player: decode error in " + songName + " at " + at.toFixed(1) + "s on " + where +
      ", try " + badSpot.tries + ": skipping to " + skipTo.toFixed(1) + "s");
    if (badSpot.tries > 6 || (d && skipTo >= d - 1)) {
      showToast("This song is damaged and can't be played past " + formatTime(badSpot.at) + ".", "warning");
      onSongEnded();
      return;
    }
    if (badSpot.tries === 1) showToast("Skipped a damaged part of this song at " + formatTime(at) + ".", "warning");
    player.load(songName, { startTime: skipTo, autoplay: true });
  }
  window.skipBadSpot = skipBadSpot;

  // A song that doesn't load here (file gone, server or network trouble). Try it
  // once more, then move on to the next one. A few songs in a row means the
  // trouble isn't the song: stop instead of running through the whole queue.
  var LOAD_RETRY_MS   = 2000;
  var LOAD_FAILS_MAX  = 3; // songs in a row
  var loadFail = { song: null, songs: 0, timer: null };
  function songLoadFailed(at) {
    if (player.isRemote() || !songName) return;
    var a = player.audio(), song = songName, loadedAt = player.loadedAt;
    clearTimeout(loadFail.timer);
    var retried = loadFail.song === song;
    loadFail.timer = setTimeout(function() {
      // Another song, a reload, Pause or a speaker came in between
      if (player.isRemote() || songName !== song || player.loadedAt !== loadedAt || a.paused) return;
      if (!retried) {
        console.warn("Player: " + song + " didn't load, trying again");
        loadFail.song = song;
        player.load(song, { startTime: at, autoplay: true });
        return;
      }
      loadFail.song = null;
      loadFail.songs++;
      var title = $("<div>").text(songTitle(currentIndex) || song).html();
      // Listening along in a session: it may play fine for the others, so leave the session alone.
      if (window.sessionSync && sessionSync.active() && !sessionSync.isHost()) {
        showToast(title + " couldn't be loaded on this device.", "warning");
        return;
      }
      if (repeatMode === "song" || !autoplayNext || nothingFollows() || loadFail.songs >= LOAD_FAILS_MAX) {
        showToast(loadFail.songs >= LOAD_FAILS_MAX
          ? "Playback stopped: " + loadFail.songs + " songs in a row couldn't be loaded. Check the connection and the music folder."
          : title + " couldn't be loaded.", "danger");
        loadFail.songs = 0;
        player.pause();
        setPlayingUI(false);
        sessionChanged({ playing: false });
        return;
      }
      showToast(title + " couldn't be loaded. Playing the next song.", "warning");
      onSongEnded();
    }, retried ? 0 : LOAD_RETRY_MS);
  }

  /* ─────────────────────────── FUNCTION: songUrl ──────────────────────────── */
  // Absolute, encoded URL for a song (Cast devices need an absolute URL).
  // stream.php serves it, since music folders can be outside the web root.
  function songUrl(name) {
    return new URL(withMediaToken("stream.php?file=" + encodeURIComponent(name)), window.location.href).href;
  }

  /* ──────────────────────────────── player ────────────────────────────────── */
  // Routes playback to the local <audio> element, or to `player.remote`
  // (set by cast.js while a Cast session is active).
  var player = {
    remote: null,
    // Start time of a local load that hasn't been applied yet (no metadata so
    // far). getTime() reports it, so a handoff to a speaker right after a load
    // still starts at the right position.
    pendingStart: null,
    loadedAt: 0,
    lastTime: 0, // last real local position, survives the element being reset
    audio: function() {
      return $("audio")[0];
    },
    isRemote: function() {
      return this.remote !== null;
    },
    // `remote` is another device of this user, not a speaker (playersync.js)
    isMirror: function() {
      return !!(this.remote && this.remote.mirror);
    },
    load: function(name, opts) {
      opts = opts || {};
      var autoplay  = opts.autoplay !== false;
      var startTime = opts.startTime || 0;
      if (this.remote) {
        this.pendingStart = null;
        this.remote.load(songUrl(name), name, startTime, autoplay);
        return;
      }
      var self = this;
      var a = this.audio();
      $(a).off("loadedmetadata.start");
      this.pendingStart = startTime > 0 ? startTime : null;
      this.lastTime = startTime;
      this.loadedAt = Date.now();
      $("#audioSource").attr("src", songUrl(name));
      a.removeAttribute("src"); // session.js may have left its silent unlock clip here
      a.load();
      if (startTime > 0) {
        $(a).one("loadedmetadata.start", function() {
          a.currentTime = startTime;
          self.pendingStart = null;
        });
      }
      if (autoplay) {
        this.playLocal();
      }
    },
    // The local <audio> has nothing it can play: no source, a failed load, or
    // a source that never started loading. Play then reloads the song instead
    // of doing nothing (e.g. after switching back from a cast device).
    localBroken: function() {
      var a = this.audio();
      if (!$("#audioSource").attr("src")) return true;
      if (a.error) return true;
      return a.networkState === a.NETWORK_NO_SOURCE && a.readyState === 0 && Date.now() - this.loadedAt > 2000;
    },
    playLocal: function() {
      var self = this;
      var p = this.audio().play();
      if (p && p.catch) p.catch(function(e) {
        console.log("Playback was blocked:", e);
        if (e && e.name === "NotAllowedError") {
          // Some browsers fire "play" before refusing: don't leave the button on Pause.
          if (self.audio().paused) setPlayingUI(false);
          if (window.sessionSync) sessionSync.playBlocked();
          if (window.playerSync) playerSync.playBlocked();
        }
      });
    },
    play: function() {
      if (this.remote) return this.remote.play();
      if (songName && this.localBroken()) {
        var t = this.getTime() || this.lastTime || 0;
        console.log("Player: nothing loaded locally, reloading " + songName + " at " + Math.round(t) + "s");
        this.load(songName, { startTime: t, autoplay: true });
        return;
      }
      this.playLocal();
    },
    pause: function() {
      if (this.remote) return this.remote.pause();
      this.audio().pause();
    },
    stop: function() {
      if (this.remote) return this.remote.stop();
      var a = this.audio();
      a.pause();
      $(a).off("loadedmetadata.start");
      this.pendingStart = null;
      this.lastTime = 0;
      $("#audioSource").attr("src", "");
      a.removeAttribute("src");
      a.load();
    },
    seek: function(t) {
      if (this.remote) return this.remote.seek(t);
      if (this.pendingStart !== null) {
        // Not loaded yet: move the pending start instead
        var a = this.audio(), self = this;
        this.pendingStart = t;
        $(a).off("loadedmetadata.start").one("loadedmetadata.start", function() {
          a.currentTime = t;
          self.pendingStart = null;
        });
        return;
      }
      this.audio().currentTime = t;
    },
    setVolume: function(v) {
      if (this.remote) return this.remote.setVolume(v);
      if (window.audioGraph) window.audioGraph.setVolume(v);
      else this.audio().volume = v;
    },
    // Silence the local <audio> while it keeps playing (session.js: listening
    // on the host's speaker). The volume setting is left alone.
    setMuted: function(m) {
      if (window.audioGraph) window.audioGraph.setMuted(m);
      else this.audio().muted = !!m;
    },
    // The local volume (the element may sit at 1 while the audio graph applies it)
    localVolume: function() {
      return window.audioGraph ? window.audioGraph.volume() : this.audio().volume;
    },
    getTime: function() {
      if (this.remote) return this.remote.getTime();
      if (this.pendingStart !== null) return this.pendingStart;
      return this.audio().currentTime;
    },
    getDuration: function() {
      var d = this.remote ? this.remote.getDuration() : this.audio().duration;
      return (isFinite(d) && d > 0) ? d : 0;
    },
    // Where playback is and whether it is playing, for moving it to another
    // device. Read it before switching `remote`.
    handoff: function() {
      return { time: this.getTime() || 0, playing: !!playing };
    },
  };

  /* ────────────────────────── FUNCTION: setPlayingUI ──────────────────────── */
  function setPlayingUI(isPlaying) {
    playing = isPlaying;
    document.body.classList.toggle("songIsPlaying", isPlaying);
    var playPauseBtn = $(".playPauseBtn");
    if (isPlaying) {
      playPauseBtn.removeClass("btn-outline-success btn-outline-warning").addClass("btn-success");
      playPauseBtn.html(pauseIconHTML);
      changeFavicon("favicon_play.ico?v=<?= @filemtime(__DIR__ . '/favicon_play.ico') ?>");
    } else {
      playPauseBtn.removeClass("btn-success btn-outline-success").addClass("btn-outline-warning");
      playPauseBtn.html(playIconHTML);
      changeFavicon("favicon_pause.ico?v=<?= @filemtime(__DIR__ . '/favicon_pause.ico') ?>");
    }
    // Not for another device's music: it has its own media controls
    if ('mediaSession' in navigator && !player.isMirror()) {
      navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
    }
    if (window.waveform) {
      window.waveform.setPlaying(isPlaying);
    }
    if (window.songInfoPanel) songInfoPanel.refresh();
    if (window.playlistsUI) playlistsUI.playbackChanged();
    // Keeps media keys working while casting (see cast.js)
    if (window.castKeepAlive) {
      window.castKeepAlive.update(isPlaying);
    }
  }

  /* ───────────────────────── FUNCTION: updateVolumeIcon ───────────────────── */
  function updateVolumeIcon(v) {
    if (v == 0) {
      $(".volumeIcon").html('<?= icon("volume-x", 2) ?>');
    } else if (v <= 0.5) {
      $(".volumeIcon").html('<?= icon("volume-1", 2) ?>');
    } else {
      $(".volumeIcon").html('<?= icon("volume-2", 2) ?>');
    }
    $(".audioVolume").text(Math.round(v * 100) + "%");
  }

  /* ─────────────────────── FUNCTION: updateMediaMetadata ──────────────────── */
  // Artwork is the song's cover once known (see resolveCover), else the app logo.
  function updateMediaMetadata(title) {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === "undefined" || player.isMirror()) return;
    var art  = coverKnown(title) ? coverCache[title] : null;
    var info = songInfo(title);
    navigator.mediaSession.metadata = new MediaMetadata({
      title:   info.title,
      artist:  info.artist || siteTitle,
      album:   info.album,
      artwork: [ art ? { src: art } : { src: fallbackArtwork, sizes: "512x512", type: "image/png" } ],
    });
  }

  /* ──────────────────────────────── Cover art ─────────────────────────────── */
  // Covers come from cover.php (never extracted while rendering the page).
  // coverCache: song name -> absolute 512px cover URL, or null when it has none.
  var fallbackArtwork = new URL("assets/branding/logo.png", window.location.href).href;
  var coverCache      = {};
  function coverKnown(name) {
    return Object.prototype.hasOwnProperty.call(coverCache, name);
  }
  // Absolute cover URL for a song; reuses the versioned (?v=mtime) URL from its row.
  function coverUrl(name, size) {
    var id  = findIndexByFilename(name);
    var row = id !== null ? getSongByIndex(id) : null;
    var m   = row && /src="([^"]+)"/.exec(row.cover || "");
    var url = m ? m[1].replace(/&amp;/g, "&") : "cover.php?file=" + encodeURIComponent(name) + "&size=sm";
    url = url.replace(/([?&])size=sm\b/, "$1size=" + (size || "sm"));
    if (coverBust[name]) url += "&o=" + coverBust[name];
    if (size === "lg") url = withMediaToken(url); // used by Cast and the media session
    return new URL(url, window.location.href).href;
  }
  // The song info card found a cover online for a song without one (metadata.php):
  // load it fresh, past the browser's cached "no cover".
  var coverBust = {};
  function coverChanged(name) {
    coverBust[name] = Date.now();
    delete coverCache[name];
    if (name === songName) updateCoverArt(name);
  }
  // Calls cb(url) with the large cover URL, or cb(null) when the song has none.
  function resolveCover(name, cb) {
    if (!name) return cb(null);
    if (coverKnown(name)) return cb(coverCache[name]);
    var url = coverUrl(name, "lg");
    var img = new Image();
    img.onload  = function() { coverCache[name] = url;  cb(url); };
    img.onerror = function() { coverCache[name] = null; cb(null); };
    img.src = url;
  }
  // Playbar cover + Media Session artwork for the current song.
  function updateCoverArt(name) {
    var el = $("#playerCoverImg");
    if (!name || findIndexByFilename(name) === null) {
      el.attr("hidden", true).removeAttr("src");
      return;
    }
    resolveCover(name, function(url) {
      if (name !== songName) return;
      if (url) el.attr("src", url).removeAttr("hidden");
      else el.attr("hidden", true).removeAttr("src");
      updateMediaMetadata(name);
    });
  }

  /* ───────────────────────────── Library model ───────────────────────────── */
  // Every song in the music folder, captured once from the server-rendered table.
  // The table itself may show a playlist, so songs are always looked up here.
  var library     = null;   // rows in folder order
  var libraryById = {};     // String(id) -> row
  var libraryByName = {};   // file name -> String(id)
  var nextSongId    = 1;    // for songs added later; ids are never reused
  function initLibrary() {
    if (library) return;
    library = songTable.allRows();
    library.forEach(function(row) {
      row.id = String(row.id).trim();
      var name = urldecode(row.filename).trim();
      row._song = name;
      libraryById[row.id] = row;
      libraryByName[name] = row.id;
      nextSongId = Math.max(nextSongId, Number(row.id) + 1);
    });
  }
  // Add uploaded songs (songRow() in functions.php) to the library and the page.
  function addToLibrary(rows) {
    initLibrary();
    rows = rows.filter(function(row) {
      row._song = urldecode(row.filename).trim();
      if (findIndexByFilename(row._song) !== null) return false;
      row.id = String(nextSongId++);
      libraryById[row.id] = row;
      libraryByName[row._song] = row.id;
      return true;
    });
    if (!rows.length) return;
    library = library.concat(rows);
    songTable.add(rows);
    $("#noMusic").remove();
    if (window.playlistsUI) playlistsUI.libraryChanged(rows.map(function(row) { return row._song; }));
    queueChanged();
  }

  /* ──────────────────────── FUNCTION: findIndexByFilename ─────────────────── */
  function findIndexByFilename(name) {
    initLibrary();
    return Object.prototype.hasOwnProperty.call(libraryByName, name) ? libraryByName[name] : null;
  }

  /* ──────────────────────────── Playback context ──────────────────────────── */
  // Where playback was started from: the library or a playlist. Next/previous/
  // shuffle stay inside it, even if another view is shown in the table.
  var playContext = { type: "library", id: null };
  function currentView() {
    return window.playlistsUI ? playlistsUI.currentView() : { type: "library", id: null };
  }
  function sameContext(a, b) {
    return a.type === b.type && (a.type === "library" || a.id === b.id);
  }
  // playContext.sort: the library's order on the device the song was picked on,
  // when that is another one (playersync.js).
  function setContextFromView() {
    var view = currentView();
    playContext = { type: view.type, id: view.id };
  }
  // Song ids of the current context, in play order.
  function contextOrder() {
    initLibrary();
    if (playContext.type === "library" && playContext.sort != null && playContext.sort !== songTable.librarySortKey()) {
      var sorted = songTable.sortedIds(library, playContext.sort);
      if (sorted) return sorted;
    }
    if (sameContext(playContext, currentView())) {
      return songTable.rows().map(function(r) { return String(r.id); });
    }
    if (playContext.type === "playlist" && window.playlistsUI) {
      var ids = playlistsUI.orderFor(playContext.id);
      if (ids && ids.length) return ids;
    }
    return (songTable.libraryRows() || library)
      .filter(function(r) { return libraryById[r.id] === r; }) // skip deleted songs
      .map(function(r) { return r.id; });
  }

  /* ─────────────────────────── FUNCTION: saveState ────────────────────────── */
  function saveState() {
    if (!rememberPosition || player.isMirror()) return;
    try {
      localStorage.setItem(stateKey, JSON.stringify({
        filename: songName,
        time:     songName ? player.getTime() : 0,
        context:  playContext,
        repeat:   repeatMode,
        shuffle:  shuffle,
      }));
    } catch (e) {}
  }

  /* ────────────────────────── FUNCTION: restoreState ──────────────────────── */
  function restoreState() {
    if (sessionCode) return; // the session's state wins
    if (window.playerSync && playerSync.restore()) return; // the account's player
    var applyStartToggles = function() {
      setRepeat(startRepeat);
      if (startShuffle && !shuffle) toggleShuffle();
    };
    var state = null;
    if (rememberPosition) {
      try {
        state = JSON.parse(localStorage.getItem(stateKey) || "null");
      } catch (e) {}
    } else {
      try { localStorage.removeItem(stateKey); } catch (e) {}
    }
    if (!state) {
      applyStartToggles();
      return;
    }
    setRepeat(repeatOf(state));
    if (state.shuffle && !shuffle) toggleShuffle();
    if (!state.filename) return;
    var index = findIndexByFilename(state.filename);
    if (index === null) {
      try { localStorage.removeItem(stateKey); } catch (e) {}
      return;
    }
    if (state.context && (state.context.type === "library" || state.context.type === "playlist")) {
      playContext = { type: state.context.type, id: state.context.id || null };
    }
    playSong(index, { autoplay: false, startTime: +state.time || 0 });
  }

  /* ────────────────────────── FUNCTION: setWarning ────────────────────────── */
  function setWarning(selectorOrElement) {
    var element = (typeof selectorOrElement === 'string') ? $(selectorOrElement) : selectorOrElement;
    element.addClass(warningClass);
    element.removeClass(successClass);
  }

  /* ────────────────────────── FUNCTION: setSuccess ────────────────────────── */
  function setSuccess(selectorOrElement) {
    var element = (typeof selectorOrElement === 'string') ? $(selectorOrElement) : selectorOrElement;
    element.addClass(successClass);
    element.removeClass(warningClass);
  }

  /* ────────────────────────── FUNCTION: toggleFade ────────────────────────── */
  function toggleFade(selectorOrElement) {
    var element = (typeof selectorOrElement === 'string') ? $(selectorOrElement) : selectorOrElement;
    if ($(element).is(":visible")) {
      $(element).fadeOut();
      console.log("Fading out: " + element);
      return;
    }
    console.log("Fading in: " + element);
    element.fadeIn();
  }

  /* ─────────────────────────── FUNCTION: getSongNameByIndex ─────────────────── */
  function urldecode(str) {
    return decodeURIComponent((str + '').replace(/\+/g, '%20'));
  }

  /* ─────────────────────────── FUNCTION: getSongNameByIndex ─────────────────── */
  function getSongNameByIndex(index) {
    var row = getSongByIndex(index);
    return row ? row._song : null;
  }

  /* ──────────────────────── FUNCTION: getSongByIndex ──────────────────────── */
  function getSongByIndex(index) {
    initLibrary();
    return libraryById[String(index)] || null;
  }

  /* ────────────────────────── FUNCTION: updateTitle ───────────────────────── */
  function updateTitle(title) {
    if (typeof title === "undefined") {
      title = "Music Player";
    }
    if (title.length === 0) {
      title = "No song selected";
    }
    var info = findIndexByFilename(title) !== null ? songInfo(title) : null;
    if (info) title = info.title;
    $("#songtitle").text(title).attr("title", title);
    $("#songartist").text(info ? info.artist : "").attr("hidden", !(info && info.artist));
    if (info && info.artist) title += " – " + info.artist;
    updateCoverArt(songName);
    // if (playing) {
    //   title = playIcon + title;
    // } else {
    //   title = pauseIcon + title;
    // }
    document.title = title;
  }

  /* ────────────────────── FUNCTION: scrollToActiveSong ────────────────────── */
  function scrollToActiveSong() {
    if (!autoScroll) return;
    if (advancingOnEnd && !autoScrollOnEnd) return;
    songTable.reveal(currentIndex);
    var row = $("tr.songrow[data-uniqueid='" + currentIndex + "']")[0];
    // Leave the list alone when the song is already on screen (e.g. it was
    // just tapped): moving it under the finger on a phone made the next tap
    // land on another row, such as the playing song's pause button.
    if (row && !rowOnScreen(row)) row.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  // The part of the window not covered by the fixed playbar.
  function visibleBand() {
    var top = 0, bottom = window.innerHeight;
    var bar = $(".audio-player-container")[0];
    if (bar) {
      var b = bar.getBoundingClientRect();
      if (b.top <= 1) top = b.bottom; else bottom = b.top;
    }
    return { top: top, bottom: bottom };
  }
  function rowOnScreen(row) {
    var r = row.getBoundingClientRect(), band = visibleBand();
    return r.top >= band.top && r.bottom <= band.bottom;
  }

  /* ─────────────────────────────── Row selection ──────────────────────────── */
  // A single click selects a row (.songSelected); a double-click, Enter or the
  // play button on the cover plays it. Separate from the "now playing" row.
  var selectedId = null;
  function songRows() {
    return $("#playlistTable > tbody > tr[data-uniqueid]");
  }
  function selectSong(id, opts) {
    selectedId = (id === null || id === undefined) ? null : String(id);
    songRows().filter(".songSelected").removeClass("songSelected");
    if (selectedId === null) return;
    if (opts && opts.scroll) songTable.reveal(selectedId);
    var row = songRows().filter("[data-uniqueid='" + selectedId + "']");
    row.addClass("songSelected");
    if (opts && opts.scroll && row[0]) ensureRowVisible(row[0]);
  }
  // The user picked a row: an open song info panel shows it. Not part of
  // selectSong, which also runs on redraws and when playback moves on.
  function showSelectedInfo(delay) {
    if (selectedId !== null && window.songInfoPanel) songInfoPanel.select(getSongNameByIndex(selectedId), delay);
  }
  function moveSelection(delta) {
    var rows = songTable.rows();
    if (!rows.length) return;
    var idx = rows.findIndex(function(r) { return String(r.id) === selectedId; });
    idx = idx < 0 ? (delta > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, idx + delta));
    selectSong(rows[idx].id, { scroll: true });
    showSelectedInfo(200);
  }
  // Scroll a row into view, keeping clear of the fixed playbar.
  function ensureRowVisible(row) {
    var r = row.getBoundingClientRect();
    var band = visibleBand(), top = band.top, bottom = band.bottom;
    if (r.top < top) window.scrollBy(0, r.top - top - 8);
    else if (r.bottom > bottom) window.scrollBy(0, r.bottom - bottom + 8);
  }
  function playSelected() {
    if (selectedId === null) return;
    setContextFromView();
    playSong(selectedId);
  }

  /* ─────────────────────────── Song file actions ──────────────────────────── */
  // Shared by the table cells and the song menu (playlists.js).
  // Display name of a song as shown in the table.
  function songTitle(id) {
    var row = getSongByIndex(id);
    if (!row) return "";
    var text = new DOMParser().parseFromString(String(row.name || ""), "text/html").body.textContent.trim();
    return text || row._song;
  }
  // Title and artist to show for a song file: its ID3 tags when it has them,
  // else the display name and no artist. Tag cells are server-escaped HTML.
  function songInfo(name) {
    var id  = name ? findIndexByFilename(name) : null;
    var row = id !== null ? getSongByIndex(id) : null;
    var text = function (html) {
      return new DOMParser().parseFromString(String(html || ""), "text/html").body.textContent.trim();
    };
    if (!row) return { title: name || "", artist: "", album: "" };
    return { title: text(row.title) || songTitle(id), artist: text(row.artist), album: text(row.album) };
  }
  function downloadSong(id) {
    var file = getSongNameByIndex(id);
    if (file) window.open(songUrl(file), '_blank');
  }
  // Removes the file from the music folder (the server moves it aside).
  function deleteSong(id) {
    id = String(id);
    var file = getSongNameByIndex(id);
    if (!file) return;
    $.ajax({
      url: apiURL,
      type: 'POST',
      dataType: 'json',
      data: { action: 'rm', file: file, csrf_token: csrfToken },
      success: function(res) {
        if (res && res.status === "success") {
          showToast(res.response, "success");
          forgetSong(id);
        } else {
          showToast("Error deleting file: " + ((res && res.response) || "unknown error"), "danger");
        }
      },
      error: function() {
        showToast("An error occurred while deleting the file.", "danger");
      }
    });
  }
  // Drop a deleted song from the library, queue, selection and table.
  function forgetSong(id) {
    initLibrary();
    var row = libraryById[id];
    if (!row) return;
    library = library.filter(function(r) { return r !== row; });
    delete libraryById[id];
    delete libraryByName[row._song];
    queue = queue.filter(function(q) { return String(q) !== id; });
    if (selectedId === id) selectedId = null;
    songTable.remove(id);
    queueChanged();
  }

  /* ─────────────────────────── FUNCTION: showSong ─────────────────────────── */
  // Show a song as the current one without loading it: something else plays it
  // (a speaker, or another device). null: nothing.
  function showSong(file) {
    var index = file ? findIndexByFilename(file) : null;
    if (file && index === null) return;
    $("tr.songrow").removeClass(activeClass).children().removeClass(activeClass);
    songName = file || null;
    window.currentIndex = index === null ? undefined : index;
    updateTitle(file || undefined);
    if (file) {
      updateMediaMetadata(file);
      $("tr.songrow[data-uniqueid='" + index + "']").addClass(activeClass).children().addClass(activeClass);
    }
    if (window.playlistsUI) playlistsUI.songChanged();
    if (window.songInfoPanel) songInfoPanel.refresh();
    if (window.queuePanel) queuePanel.refresh();
    if (window.playlistsUI) playlistsUI.playbackChanged();
  }

  /* ─────────────────────────── FUNCTION: playSong ─────────────────────────── */
  function playSong(index, opts) {
    opts = opts || {};
    if (sessionBlocked()) return;
    console.log("Playing song at index: " + index);
    index = String(index);
    var playingRow = getSongByIndex(index);
    if (!playingRow) {
      showToast("That song is no longer in the library.", "danger");
      return;
    }
    if (forwarded({ "do": "play", song: playingRow._song, position: opts.startTime || 0, autoplay: opts.autoplay !== false })) return;
    $("tr.songrow").removeClass(activeClass).children().removeClass(activeClass);

    // Play history: opts.history "back"/"forward" is Previous/Next walking it;
    // anything else is a new pick, which starts a new forward path.
    var prevId = window.currentIndex === undefined || window.currentIndex === null ? null : String(window.currentIndex);
    if (prevId !== null && prevId !== index) {
      if (opts.history === "back") {
        forwardHistory.push(prevId);
      } else {
        playHistory.push(prevId);
        if (playHistory.length > HISTORY_MAX) playHistory.shift();
        if (opts.history !== "forward") forwardHistory = [];
      }
    }

    if (opts.queued) {
      if (queueReturn === null) queueReturn = prevId;
    } else if (prevId !== index) {
      queueReturn = null;
    }
    markShufflePlayed(index);

    window.songName = getSongNameByIndex(index);
    if (!songName || songName.length === 0) {
      showToast("Invalid songname: " + songName, "danger");
      return;
    }
    updateTitle(songName);
    updateMediaMetadata(songName);
    window.currentIndex = index; // before loading: a speaker also gets what follows it
    player.load(songName, { autoplay: opts.autoplay !== false, startTime: opts.startTime || 0 });
    var activeRow = $("tr.songrow[data-uniqueid='" + index + "']");
    activeRow.addClass(activeClass).children().addClass(activeClass);
    // A selection on the song that was playing follows playback to the new
    // song; a selection the user made elsewhere is left alone.
    if (selectedId !== null && (selectedId === prevId || selectedId === index)) selectSong(index);
    scrollToActiveSong();
    if (window.playlistsUI) playlistsUI.songChanged();
    if (window.songInfoPanel) songInfoPanel.refresh();
    queueChanged();
    sessionChanged({ position: opts.startTime || 0, playing: opts.autoplay !== false });
  }

  /* ─────────────────────────── FUNCTION: pauseSong ────────────────────────── */
  function pauseSong() {
    if (sessionBlocked() || forwarded({ "do": "pause" })) return;
    player.pause();
    saveState();
    sessionChanged({ playing: false });
  }

  /* ────────────────────────── FUNCTION: resumeSong ────────────────────────── */
  function resumeSong() {
    // In a session that is playing, Play on a device that isn't (autoplay was
    // blocked) starts listening here. It must not change the session.
    if (window.sessionSync && sessionSync.listenHere()) return;
    if (!songName) return;
    if (sessionBlocked() || forwarded({ "do": "resume" })) return;
    updateTitle(songName);
    player.play();
    sessionChanged({ playing: true });
  }

  /* ────────────────────────── FUNCTION: toggleSong ────────────────────────── */
  function toggleSong() {
    if (playing) {
      pauseSong();
      return;
    }
    resumeSong();
  }

  /* ────────────────────────── FUNCTION: randomSong ────────────────────────── */
  function randomSong() {
    if (sessionBlocked()) return;
    var order = contextOrder();
    if (!order.length) return;
    if (order.length > 1) {
      order = order.filter(function(id) { return id !== String(currentIndex); });
    }
    playSong(order[Math.floor(Math.random() * order.length)]);
  }

  /* ─────────────────────────── FUNCTION: stopSong ─────────────────────────── */
  function stopSong() {
    if (sessionBlocked() || forwarded({ "do": "stop" })) return;
    player.stop();
    window.currentIndex = undefined;
    songName = null;
    setPlayingUI(false);
    if (window.waveform) window.waveform.clear();
    $("tr.songrow").removeClass(activeClass).children().removeClass(activeClass);
    $(".audioCurrentTime, .audioDuration").text("0:00");
    $(".audioSlider").val(0);
    duration = 0;
    updateTitle();
    saveState();
    queueChanged();
    sessionChanged();
  }

  /* ───────────────────────── FUNCTION: prevSong ───────────────────────── */
  // Previous: restart the song if it has played a few seconds; otherwise go
  // back to the song played before it (play history, also with shuffle on).
  // With no history, step back in the play order, or restart when shuffling.
  function restartSong() {
    player.seek(0);
    updateTime();
    sessionChanged({ position: 0 });
  }
  function popValid(stack) {
    while (stack.length) {
      var id = stack.pop();
      if (id !== String(currentIndex) && getSongByIndex(id)) return id;
    }
    return null;
  }
  function prevSong() {
    if (sessionBlocked()) return;
    if (!songName || forwarded({ "do": "prev" })) return;
    if (player.getTime() > RESTART_AFTER) {
      restartSong();
      return;
    }
    var back = popValid(playHistory);
    if (back !== null) {
      playSong(back, { history: "back" });
      return;
    }
    if (shuffle) {
      restartSong();
      return;
    }
    var order = contextOrder();
    if (!order.length) return;
    var pos = order.indexOf(String(currentIndex));
    playSong(order[pos <= 0 ? order.length - 1 : pos - 1], { history: "back" });
  }

  /* ─────────────────────────── FUNCTION: nextSong ─────────────────────────── */
  function nextSong() {
    if (sessionBlocked() || forwarded({ "do": "next" })) return;
    if (queue.length > 0) {
      var nextQueueIndex = queue.shift();
      playSong(nextQueueIndex, { queued: true });
      return;
    }
    // After Previous, Next retraces the songs stepped back from.
    var forward = popValid(forwardHistory);
    if (forward !== null) {
      playSong(forward, { history: "forward" });
      return;
    }
    if (shuffle) {
      songsAhead(1); // fills the plan; keeps picks already handed to a speaker
      var pick = shufflePlan.picks.shift();
      if (pick !== undefined) {
        shufflePlan.after = pick;
        playSong(pick);
        return;
      }
      randomSong();
      return;
    }
    var order = contextOrder();
    if (!order.length) return;
    var pos = contextPosition(order);
    playSong(order[(pos + 1) % order.length]);
  }

  // While queued songs play: the song they interrupted. The context goes on after
  // it, wherever the queued songs are in the order.
  var queueReturn = null;
  function contextPosition(order) {
    return order.indexOf(queueReturn !== null ? queueReturn : String(currentIndex));
  }

  /* ───────────────────────── FUNCTION: getQueuedSong ──────────────────────── */
  function getQueuedSong() {
    if (queue.length > 0) {
      return queue[0];
    }
    return null;
  }

  /* ───────────────────────── FUNCTION: upcomingSongs ──────────────────────── */
  // The songs that will play after the current one when it ends, in order, as
  // ids (what advanceOnEnd/nextSong would pick). cast.js hands them to the
  // speaker ahead of time, so it keeps playing while the page is asleep (a
  // locked phone). Empty when nothing should follow on its own.
  // Shuffle picks made ahead of time, in order, after the song `after`. nextSong
  // follows them, so the page and the speaker agree on what comes next.
  var shufflePlan = { after: null, picks: [] };
  // Songs of the context played since shuffle went on, so that every song plays
  // once before any plays again, and playback can end when repeat is off.
  var shuffleRound = { context: null, ids: new Set() };
  function currentRound() {
    var context = playContext.type + ":" + (playContext.id || "");
    if (shuffleRound.context !== context) shuffleRound = { context: context, ids: new Set() };
    return shuffleRound.ids;
  }
  function markShufflePlayed(id) {
    if (!shuffle) return;
    var ids = currentRound();
    if (ids.has(id) && id === String(currentIndex)) return; // the same song again
    if (contextOrder().every(function(o) { return ids.has(o); })) ids.clear(); // a new round
    ids.add(id);
  }
  // Another device shuffles (playersync.js): take over its plan. A short plan
  // with repeat off is all that is left, so the other songs have played.
  function followShuffle(after, picks) {
    shufflePlan = { after: after, picks: picks };
    shuffleRound = { context: null, ids: new Set() };
    if (repeatMode !== "off" || picks.length >= UPCOMING_MAX) return;
    var ids = currentRound();
    contextOrder().forEach(function(id) { if (picks.indexOf(id) === -1) ids.add(id); });
  }
  var UPCOMING_MAX = 20; // songs to hand to a speaker
  function upcomingSongs(max) {
    max = max || UPCOMING_MAX;
    if (!songName || window.currentIndex === undefined || window.currentIndex === null) return [];
    if (window.sessionSync && sessionSync.active()) return [];
    var cur = String(currentIndex);
    if (repeatMode === "song") return new Array(max).fill(cur);
    return autoplayNext ? songsAhead(max) : [];
  }

  // What Next plays from here on, whether or not it starts by itself: the
  // queue, the songs stepped back from, then the context. Also lists the
  // shuffle picks in the queue panel. With repeat off it ends with the context.
  function songsAhead(max) {
    var cur = String(currentIndex);
    var ids = [];
    for (var i = 0; i < queue.length && ids.length < max; i++) {
      var q = String(queue[i]);
      if (!getSongByIndex(q)) return ids; // nextSong stops on a song that is gone
      ids.push(q);
    }
    // Playing a queued song clears the forward path, so it only counts right away.
    if (!ids.length) {
      for (var f = forwardHistory.length - 1; f >= 0 && ids.length < max; f--) {
        var id = forwardHistory[f];
        if (id !== (ids.length ? ids[ids.length - 1] : cur) && getSongByIndex(id)) ids.push(id);
      }
    }
    var order = contextOrder();
    if (!order.length) return ids;
    var want = max - ids.length;
    var last = ids.length ? ids[ids.length - 1] : cur;
    if (shuffle) {
      if (shufflePlan.after !== last) shufflePlan = { after: last, picks: [] };
      var picks = shufflePlan.picks;
      var played = currentRound();
      for (var k = 0; k < picks.length; k++) {
        var again = repeatMode === "off" && (played.has(picks[k]) || picks.indexOf(picks[k]) !== k);
        if (again || order.indexOf(picks[k]) === -1) { picks.length = k; break; }
      }
      while (picks.length < want) {
        var prev = picks.length ? picks[picks.length - 1] : last;
        // Songs that haven't played yet first; then no song twice in the plan, unless there are too few
        var pool = order.filter(function(o) { return o !== last && !played.has(o) && picks.indexOf(o) === -1; });
        if (!pool.length && repeatMode === "off") break;
        if (!pool.length) pool = order.filter(function(o) { return o !== last && picks.indexOf(o) === -1; });
        if (!pool.length) pool = order.length > 1 ? order.filter(function(o) { return o !== prev; }) : order;
        picks.push(pool[Math.floor(Math.random() * pool.length)]);
      }
      return ids.concat(picks.slice(0, want));
    }
    var pos = queue.length || !ids.length ? contextPosition(order) : order.indexOf(last);
    for (var n = 0; n < want; n++) {
      if (repeatMode === "off" && pos === order.length - 1) break;
      pos = (pos + 1) % order.length;
      ids.push(order[pos]);
    }
    return ids;
  }

  // A shuffle pick further down the plan is about to be played: go on from there.
  function skipShuffleTo(id) {
    var at = shuffle && !queue.length ? shufflePlan.picks.indexOf(String(id)) : -1;
    if (at === -1) return;
    shufflePlan.picks.splice(0, at + 1);
    shufflePlan.after = String(id);
  }

  // The speaker moved on to song `id` by itself (its own queue): do what
  // advanceOnEnd/nextSong would have done, without loading it again.
  function speakerAdvanced(id) {
    id = String(id);
    var queued = false;
    if (queue.length && String(queue[0]) === id) {
      queue.shift();
      queued = true;
    } else if (forwardHistory.length && forwardHistory[forwardHistory.length - 1] === id) {
      forwardHistory.pop();
      advancingOnEnd = true;
      try { playSong(id, { history: "forward" }); } finally { advancingOnEnd = false; }
      return;
    } else if (shufflePlan.picks[0] === id) {
      shufflePlan.picks.shift();
      shufflePlan.after = id;
    }
    advancingOnEnd = true;
    try { playSong(id, { queued: queued }); } finally { advancingOnEnd = false; }
  }

  /* ───────────────────────── FUNCTION: queueChanged ───────────────────────── */
  // Call after the queue, the current song or the play order changes: updates
  // the queue panel (queue.js) and the speaker's queue while casting.
  function queueChanged() {
    if (window.queuePanel) queuePanel.refresh();
    if (window.playlistsUI) playlistsUI.playbackChanged();
    if (window.castQueue) castQueue.sync();
  }

  /* ─────────────────────────── FUNCTION: queueSong ────────────────────────── */
  // opts.next: insert at the front ("Play next"); opts.silent: no toast
  function queueSong(index, opts) {
    opts = opts || {};
    if (sessionBlocked()) return;
    var ids = (Array.isArray(index) ? index : [index]).map(String).filter(function(id) { return !!getSongByIndex(id); });
    if (!ids.length) return;
    if (opts.next) {
      queue.unshift.apply(queue, ids);
    } else {
      queue.push.apply(queue, ids);
    }
    sessionChanged();
    if (!opts.silent) {
      var label = ids.length === 1 ? getSongNameByIndex(ids[0]) : ids.length + " songs";
      showToast((opts.next ? "Playing next: " : "Added to queue: ") + $("<div>").text(label).html(), "success");
    }
    queueChanged();
  }

  /* ─────────────────────────── Repeat: off, playlist, song ────────────────── */
  var REPEAT_MODES = ["off", "playlist", "song"];
  // The mode in a saved or synced state. Before there were three: loop, on or off.
  function repeatOf(state) {
    if (REPEAT_MODES.indexOf(state.repeat) !== -1) return state.repeat;
    return state.loop ? "song" : "off";
  }
  function cycleRepeat() {
    setRepeat(REPEAT_MODES[(REPEAT_MODES.indexOf(repeatMode) + 1) % REPEAT_MODES.length]);
  }
  function showRepeat() {
    player.audio().loop = repeatMode === "song"; // speakers: see upcomingSongs
    var label = "Repeat: " + (repeatMode === "song" ? "this song" : repeatMode);
    $(".repeatBtn")
      .toggleClass("active", repeatMode !== "off")
      .attr({ title: label + " (L)", "aria-label": label })
      .html(lucideIcon(repeatMode === "song" ? "repeat-1" : "repeat"));
  }
  function setRepeat(mode) {
    if (REPEAT_MODES.indexOf(mode) === -1 || mode === repeatMode || sessionBlocked()) return;
    repeatMode = mode;
    showRepeat();
    saveState();
    queueChanged();
    sessionChanged();
  }

  /* ───────────────────────── FUNCTION: toggleAutoplay ─────────────────────── */
  function toggleAutoplay(opts) {
    autoplayNext = !autoplayNext;
    try { localStorage.setItem("autoplayNext", autoplayNext ? "1" : "0"); } catch (e) {}
    updateAutoplayBtn();
    if (window.castQueue) castQueue.sync();
    if (window.playerSync) playerSync.changed();
    if (opts && opts.silent) return;
    showToast("Autoplay " + (autoplayNext ? "on: the next song plays automatically" : "off: playback stops after each song"), "info");
  }

  function updateAutoplayBtn() {
    $(".toggleAutoplayBtn")
      .toggleClass("active", autoplayNext)
      .attr("aria-pressed", autoplayNext ? "true" : "false")
      .attr("title", "Autoplay next song: " + (autoplayNext ? "on" : "off") + " (A)");
  }

  /* ───────────────────────── FUNCTION: toggleShuffle ──────────────────────── */
  function toggleShuffle() {
    if (sessionBlocked()) return;
    shuffle = !shuffle;
    shuffleRound = { context: null, ids: new Set() };
    if (songName) markShufflePlayed(String(currentIndex));
    console.log("Shuffle: " + shuffle);
    $(".toggleShuffleBtn").toggleClass("active", shuffle);
    saveState();
    queueChanged();
    sessionChanged();
  }

  /* ───────────────────────── FUNCTION: seekBy ─────────────────────────────── */
  function seekBy(seconds) {
    if (!songName) return;
    if (sessionBlocked()) return;
    var t = player.getTime() + seconds;
    var d = player.getDuration();
    t = Math.max(0, d ? Math.min(t, d - 0.5) : t);
    player.seek(t);
    updateTime();
    sessionChanged({ position: t });
  }

  /* ───────────────────────── FUNCTION: changeVolume ───────────────────────── */
  function changeVolume(delta) {
    var slider = $("#volumeSlider");
    var current = slider.length ? parseFloat(slider.val()) : player.localVolume();
    var v = Math.round(Math.min(1, Math.max(0, current + delta)) * 100) / 100;
    if (slider.length) {
      slider.val(v).trigger("input");
    } else {
      player.setVolume(v);
    }
  }

  /* ────────────────────────── FUNCTION: formatTime ────────────────────────── */
  function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return minutes + ":" + (secs < 10 ? "0" : "") + secs;
  }

  /* ────────────────────────── FUNCTION: updateTime ────────────────────────── */
  function updateTime() {
    currentTime = player.getTime() || 0;
    if (!player.isRemote() && player.audio().readyState > 0) player.lastTime = currentTime;
    var d = player.getDuration();
    if (d) duration = d;
    if (duration) {
      $(".audioDuration").text(playerTimeFormat === "remaining"
        ? "-" + formatTime(Math.max(0, duration - currentTime))
        : formatTime(duration));
    }
    $(".audioCurrentTime").text(formatTime(currentTime));
    $(".audioSlider").attr("max", duration);
    $(".audioSlider").val(currentTime);
    if ('mediaSession' in navigator && navigator.mediaSession.setPositionState && duration > 0 && !player.isRemote()) {
      try {
        navigator.mediaSession.setPositionState({
          duration:     duration,
          position:     Math.min(currentTime, duration),
          playbackRate: player.audio().playbackRate || 1,
        });
      } catch (e) {}
    }
  }

  /* ─────────────────────────── FUNCTION: showToast ────────────────────────── */
  var TOAST_ICONS = { success: "circle-check", info: "info", warning: "triangle-alert", danger: "triangle-alert" };
  function showToast(message, type = "info") {
    if (typeof(message) === "object") {
      message = JSON.stringify(message);
    }
    var $box = $("#apiResponse");
    var $toast = $('<div class="toast show appToast" aria-atomic="true"></div>')
      .addClass("appToast-" + type)
      .attr("role", type === "danger" || type === "warning" ? "alert" : "status")
      .append(lucideIcon(TOAST_ICONS[type] || "info", "toastIcon"))
      .append($('<div class="toastText"></div>').html(message))
      .append('<button type="button" class="btn-close" data-bs-dismiss="toast" aria-label="Close"></button>');
    // The same message again replaces the old one, and only the last few stay
    var text = $toast.find(".toastText").text();
    var $old = $box.children(".toast").not("#updateNotice");
    $old.filter(function() { return $(this).find(".toastText").text() === text; }).remove();
    $old = $box.children(".toast").not("#updateNotice");
    $old.slice(0, Math.max(0, $old.length - 2)).remove();
    $box.append($toast);
    setTimeout(function() {
      $toast.fadeOut(300, function() { $(this).remove(); });
    }, type === "danger" || type === "warning" ? 7000 : 4000);
  }

  /* ─────────────────────────── FUNCTION: api ─────────────────────────── */
  function api(action, data = {}, method = "GET", callback = null) {
    $.ajax({
      url: apiURL,
      type: method,
      data: { action: action, csrf_token: csrfToken, ...data },
      success: function(response) {
        console.log("API Response: ", response);
        statusCode = response.statuscode;
        responseMessage = response.response ? response.response : response;
        responseData = response.data ? response.data : response;
        // 0 = success, 1 = error
        if (statusCode == 0) {
          var type = "success";
        } else if (statusCode == 1) {
          var type = "danger";
        } else {
          var type = "warning";
        }
        showToast(responseMessage, type);
      },
      error: function(error) {
        console.log("API Error: ", error);
        res = JSON.stringify(error);
        showToast("An error occurred: " + res, "danger");
      }
    });
  }

  /* ──────────────────────── FUNCTION: changeFavicon ──────────────────────── */
  function changeFavicon(favicon) {
    var link = document.querySelector("link[rel~='icon']");
    if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
    }
    link.href = favicon;
  }

  /* ───────────────────────────── NOTE: Document Ready ───────────────────────────── */
  $(document).ready(function() {

    // Capture the full library before anything can load a playlist into the table
    initLibrary();

    /* ────────────────────── NOTE: autoheight ───────────────────── */
    $(".autoheight").each(function() {
      var lbr    = ($(this).text().match(/\n/g) || []).length;
      var height = (lbr * 25) + 25;
      $(this).css("height", height+"px");
      $(this).css("resize", "none");
    });

    /* ───────────────────────────── NOTE: Dropzone ───────────────────────────── */
    $("#musicDropzone").dropzone({
      url: apiURL,
      paramName: "files",
      // Follow the server's PHP limits (MiB); a little under post_max_size
      // leaves room for the rest of the form. null = no client-side cap.
      maxFilesize: <?= json_encode(uploadMaxBytes() ? floor(uploadMaxBytes() / 1048576 * 0.98) : null) ?>,
      acceptedFiles: <?= json_encode("." . implode(",.", audioTypes())) ?>,
      uploadMultiple: true,
      parallelUploads: 1,
      dictDefaultMessage: "Drag and drop audio files here or click to upload",
      clickable: ".dropzoneSelect",
      // Must be a function: Dropzone 6.2+ deep-merges an object `params` onto its
      // default params() function, so a plain object is silently never sent.
      params: function () { return { csrf_token: csrfToken }; },
      disablePreviews: true,
      dictInvalidFileType: <?= json_encode("Only " . implode(", ", audioTypes()) . " files can be uploaded.") ?>,
      dictFileTooBig: "File is too big ({{filesize}} MB). Max size: {{maxFilesize}} MB.",
      init: function() {
        // Server answered: the API replies with a JSON {status, statuscode, response}.
        this.on("successmultiple", function(files, res) {
          if (typeof res === 'string') {
            try { res = JSON.parse(res); } catch (e) {}
          }
          if (typeof res !== 'object' || res === null) {
            showToast("Unexpected upload response: " + res, "danger");
            return;
          }
          var results = (res.data && res.data.results) || [];
          addToLibrary(results.map(function(r) { return r.data && r.data.row; }).filter(Boolean));
          if (window.playlistsUI && res.data && res.data.filled) playlistsUI.playlistsFilled(res.data.filled);
          var batch = files[0].batch;
          results.forEach(function(r) {
            var song = r.data && r.data.song;
            if (batch && song) batch.onSong(song);
            else if (r.status !== "success") showToast(r.response, "danger");
          });
          if (!results.length || (!batch && res.statuscode === 0)) showToast(res.response, res.statuscode !== 0 ? "danger" : "success");
        });
        // Also after a refused or failed file
        this.on("completemultiple", function(files) {
          files.forEach(function(f) {
            if (f.batch && --f.batch.left === 0) f.batch.onDone();
          });
        });
        // Rejected in the browser (wrong type, too big) or the request failed.
        // A browser-side rejection has no xhr; the message is a plain string.
        this.on("errormultiple", function(files, message, xhr) {
          if (message && typeof message === 'object') message = message.response || JSON.stringify(message);
          if (!message) message = xhr ? ("Upload failed (HTTP " + xhr.status + ").") : "Upload failed.";
          var names = files.map(function(f) { return f.name; }).join(", ");
          showToast($("<div>").text(names).html() + ": " + message, "danger");
        });
      }
    });

    // Upload files dropped elsewhere (on a playlist) through the same queue and
    // checks. onSong(song) is called for each one now in the library, in order,
    // and onDone() after the last file.
    var uploadBox = $("#musicDropzone")[0];
    if (uploadBox && !demoMode) {
      window.uploadFiles = function(files, onSong, onDone) {
        var batch = { left: files.length, onSong: onSong, onDone: onDone };
        files.forEach(function(file) {
          file.batch = batch;
          uploadBox.dropzone.addFile(file);
        });
      };
    }

    // What's new: load the changelog the first time the dialog opens.
    $("#changelogModal").on("show.bs.modal", function() {
      var body = $(this).find(".changelogBody");
      if (body.data("loaded")) return;
      $.get("changelog.php").done(function(html) {
        body.html(html).data("loaded", true);
        relTime.refresh(body[0]);
      }).fail(function() {
        body.html('<p class="text-danger">Could not load the changelog.</p>');
      });
    });

    // The upload box is collapsed behind the + button: open it when files are
    // dragged onto the page, so dropping still works without clicking first.
    function isFileDrag(e) {
      var types = e.dataTransfer && e.dataTransfer.types;
      return !!types && Array.prototype.indexOf.call(types, "Files") !== -1;
    }
    document.addEventListener("dragenter", function(e) {
      if (!isFileDrag(e) || document.querySelector(".modal.show")) return;
      // Images go on a cover (dnd.js); opening the box would move it away.
      var items = Array.from(e.dataTransfer.items || []);
      if (items.length && items.every(function(i) { return i.type.startsWith("image/"); })) return;
      var box = document.getElementById("uploadCollapse");
      if (box) (window.bootstrap || window.tabler).Collapse.getOrCreateInstance(box, { toggle: false }).show(); // Tabler: no global bootstrap
    });
    // In the Android app the + button is always in view, but the box is at the top of the page.
    if (window.mp3webBridge) $("#uploadCollapse").on("show.bs.collapse", function() {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    // A file dropped next to the upload box would make the browser leave the
    // page to open it: refuse the drop everywhere but on the box.
    ["dragover", "drop"].forEach(function(type) {
      document.addEventListener(type, function(e) {
        if (!isFileDrag(e)) return;
        var t = e.target;
        if (t && t.closest && t.closest("#musicDropzone, input[type=file]")) return;
        e.preventDefault();
        if (type === "dragover") e.dataTransfer.dropEffect = "none";
      });
    });

    var audioElement = $("audio")[0];
    var storedVolume = NaN;
    try {
      var rawVolume = localStorage.getItem('volume');
      if (rawVolume !== null) storedVolume = parseFloat(rawVolume);
    } catch (e) {}
    var initialVolume = (!isNaN(storedVolume) && storedVolume >= 0 && storedVolume <= 1) ? storedVolume : defaultVolume;
    console.log("Initial volume: " + initialVolume);
    $("#volumeSlider").val(initialVolume);
    if (window.audioGraph) window.audioGraph.setVolume(initialVolume);
    else audioElement.volume = initialVolume;
    updateVolumeIcon(initialVolume);

    /* ───────────────────────── NOTE: Playbar size / phones ─────────────────── */
    // On phones the playbar is a compact bar; the chevron shows the full controls.
    var playerBar = $(".audio-player-container");
    function setPlayerExpanded(on) {
      playerBar.toggleClass("expanded", on);
      $(".playerExpandBtn").attr("aria-expanded", on ? "true" : "false")
        .attr("title", on ? "Fewer controls" : "More controls")
        .attr("aria-label", on ? "Fewer player controls" : "More player controls");
    }
    var savedExpanded = false;
    try { savedExpanded = localStorage.getItem("playerExpanded") === "1"; } catch (e) {}
    setPlayerExpanded(savedExpanded);
    $(".playerExpandBtn").on("click", function() {
      var on = !playerBar.hasClass("expanded");
      setPlayerExpanded(on);
      try { localStorage.setItem("playerExpanded", on ? "1" : "0"); } catch (e) {}
    });
    // Pad the page by the playbar's real height so it never covers the last songs
    function syncPlayerHeight() {
      if (!playerBar[0]) return;
      document.documentElement.style.setProperty("--player-h", Math.ceil(playerBar[0].getBoundingClientRect().height) + "px");
    }
    if (window.ResizeObserver && playerBar[0]) new ResizeObserver(syncPlayerHeight).observe(playerBar[0]);
    syncPlayerHeight();

    /* ──────────────────────────── NOTE: sessionBtn ──────────────────────────── */
    $(".sessionBtn").on("click", function() {
      $(".sessionForm").hide();
      var target = $(this).data("target");
      toggleFade(target);
    });

    playlistTable.on('songs:draw', function () {
      if (selectedId !== null) selectSong(selectedId); // keep the selection after re-renders
    });

    $(".cancelSessionBtn").on("click", function() {
      $(".sessionForm").hide();
    });

    /* ───────────────────────────── NOTE: Interval ───────────────────────────── */
    var tick = 0;
    setInterval(function() {
      updateTime();
      if (playing && ++tick % 5 === 0) {
        saveState();
      }
    }, 1000);
    window.addEventListener("pagehide", saveState);

    /* ──────────────────────── NOTE: table event listeners ──────────────────────── */
    playlistTable.on('songs:click', function (e, field, row, $element) {
      // field: The field name of the clicked cell
      // row: The entire row data object
      // $element: The jQuery object of the clicked cell element

      var rowid = String(row.id).trim();

      // Heart and ⋯ menu are handled by playlists.js and never start playback
      if (field === 'favorite' || field === 'more') {
        if (window.playlistsUI) playlistsUI.cellClicked(field, rowid, $element, e);
        return;
      }

      if (field === 'delete') {
        deleteSong(rowid);
      } else if (field === 'download') {
        downloadSong(rowid);
      } else if (field === 'queue') {
        queueSong(rowid);
      } else if (field === 'cover') {
        // The cover is a play button (also the touch-friendly way to play).
        // Ignore the second click of a double-click so the song doesn't restart.
        var now = Date.now();
        selectSong(rowid);
        showSelectedInfo();
        if (lastCoverPlay.id === rowid && now - lastCoverPlay.at < 500) return;
        lastCoverPlay = { id: rowid, at: now };
        setContextFromView();
        var isLoaded = String(currentIndex) === rowid && songName && songName === getSongNameByIndex(rowid);
        // The playing song shows a pause button: pause it
        if (isLoaded && playing) {
          pauseSong();
        // The loaded song, paused: carry on from where it stopped
        } else if (isLoaded) {
          resumeSong();
        } else {
          playSong(rowid);
        }
      } else {
        // Single click only selects; focus the table so ↑/↓/Enter act on it
        selectSong(rowid);
        showSelectedInfo();
        playlistTable[0].focus({ preventScroll: true });
      }
    });
    var lastCoverPlay = { id: null, at: 0 };

    // Double-click (double-tap on most touch browsers) plays the song
    var noDblClick = ['favorite', 'more', 'delete', 'download', 'queue', 'cover'];
    playlistTable.on('songs:dblclick', function (e, field, row) {
      if (noDblClick.indexOf(field) !== -1) return;
      selectSong(String(row.id).trim());
      playSelected();
    });
    // Don't select text when double-clicking a row
    playlistTable.on('mousedown', 'tbody > tr', function (e) {
      if (e.originalEvent && e.originalEvent.detail > 1) e.preventDefault();
    });
    playlistTable.attr('tabindex', '0');

    /* ────────────────────────────── NOTE: audioSlider ───────────────────────── */
    $(".audioSlider").on('input', function() {
      if (sessionBlocked()) {
        updateTime();
        return;
      }
      currentTime = parseFloat($(this).val());
      player.seek(currentTime);
      sessionChanged({ position: currentTime });
    });

    /* ────────────────────────────── NOTE: volumeSlider ──────────────────────── */
    $("#volumeSlider").on('input', function() {
      var v = parseFloat($(this).val());
      if (!player.isRemote()) {
        try { localStorage.setItem('volume', v); } catch (e) {}
      }
      player.setVolume(v);
      updateVolumeIcon(v);
    });

    /* ────────────────────────────── NOTE: volumeWheel ────────────────────────── */
    // Scroll adjusts volume while the pointer is over (or within a few px of)
    // the volume group. Trackpads fire many small deltas, so accumulate pixels
    // and step 5% per 100px (one Chrome wheel notch); line/page-mode wheels
    // (Firefox) step once per notch.
    var volumeWheelAcc = 0;
    document.addEventListener('wheel', function(e) {
      var group = document.querySelector('.volumeGroup');
      if (!group || !group.offsetParent) return;
      var r = group.getBoundingClientRect(), pad = 12;
      if (e.clientX < r.left - pad || e.clientX > r.right + pad ||
          e.clientY < r.top - pad || e.clientY > r.bottom + pad) return;
      e.preventDefault();
      var dy = e.deltaY;
      if (e.deltaMode !== 0) {
        if (dy) changeVolume(dy < 0 ? 0.05 : -0.05);
        return;
      }
      volumeWheelAcc += dy;
      while (Math.abs(volumeWheelAcc) >= 100) {
        changeVolume(volumeWheelAcc < 0 ? 0.05 : -0.05);
        volumeWheelAcc -= volumeWheelAcc < 0 ? -100 : 100;
      }
    }, { passive: false });

    /* ────────────────────────────── NOTE: volumeIcon ─────────────────────────── */
    $(".volumeIcon").on('click', function() {
      if ($("#volumeSlider").val() == 0) {
        $("#volumeSlider").val(0.5);
      } else {
        $("#volumeSlider").val(0);
      }
      $("#volumeSlider").trigger('input');
    });

    /* ────────────────────────────────────────────────────────────────────────── */
    /*                                Audio Element                               */
    /* ────────────────────────────────────────────────────────────────────────── */
    /* ────────────────────────────── NOTE: canplay ───────────────────────────── */
    $(audioElement).on('loadedmetadata canplay', function() {
      if (player.isRemote() || !isFinite(audioElement.duration)) return;
      duration = audioElement.duration;
      $(".audioDuration").text(formatTime(duration));
      $(".ctrlBtn").prop("disabled", false);
      updateTime();
    });

    /* ─────────────────────────────── NOTE: Ended ────────────────────────────── */
    $(audioElement).on('ended', function() {
      if (player.isRemote()) return;
      onSongEnded();
    });

    /* ─────────────────────────────── NOTE: Error ────────────────────────────── */
    // A decode error while playing: a damaged spot in the file (see skipBadSpot).
    // It fires before the element's "pause", so `playing` still says whether
    // the song was playing.
    $(audioElement).on('error', function() {
      var err = audioElement.error;
      if (player.isRemote() || audioElement.hasAttribute("src")) return;
      if (!err || !playing) return;
      var at = audioElement.currentTime || player.lastTime || 0;
      if (err.code === err.MEDIA_ERR_NETWORK) songLoadFailed(at); // the connection broke while playing
      if (err.code !== err.MEDIA_ERR_DECODE) return;
      setTimeout(function() { skipBadSpot(at, "this device"); }, 0);
    });
    // A song that doesn't load at all fires "error" on its <source>, not on the <audio>.
    $("#audioSource").on('error', function() {
      if (!$(this).attr("src") || audioElement.hasAttribute("src")) return;
      songLoadFailed(player.pendingStart || player.lastTime || 0);
    });
    $(audioElement).on('playing', function() {
      if (audioElement.hasAttribute("src")) return;
      clearTimeout(loadFail.timer);
      loadFail.song = null;
      loadFail.songs = 0;
    });

    /* ─────────────────────────────── NOTE: Play ─────────────────────────────── */
    $(audioElement).on('play', function() {
      if (player.isRemote() || audioElement.hasAttribute("src")) return; // src attr: session.js audio unlock
      setPlayingUI(true);
    });

    /* ────────────────────────────── NOTE: Pause ─────────────────────────────── */
    $(audioElement).on('pause', function() {
      if (player.isRemote() || audioElement.hasAttribute("src")) return;
      setPlayingUI(false);
      saveState();
    });

    if (window.history.replaceState) {
      const url = new URL(window.location);
      url.search = '';
      window.history.replaceState({ path: url.href }, '', url.href);
    }

    // Support media keys
    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('play', function() {
        resumeSong();
      });
      navigator.mediaSession.setActionHandler('pause', function() {
        pauseSong();
      });
      navigator.mediaSession.setActionHandler('previoustrack', function() {
        prevSong();
      });
      navigator.mediaSession.setActionHandler('nexttrack', function() {
        nextSong();
      });
      var seekHandlers = {
        seekto:       function(d) { if (sessionBlocked()) return; player.seek(d.seekTime); updateTime(); sessionChanged({ position: d.seekTime }); },
        seekbackward: function(d) { seekBy(-(d.seekOffset || seekStep)); },
        seekforward:  function(d) { seekBy(d.seekOffset || seekStep); },
      };
      $.each(seekHandlers, function(action, handler) {
        try { navigator.mediaSession.setActionHandler(action, handler); } catch (e) {}
      });
    }

    function dialogOpen() {
      return $(".modal.show, .plDialogBackdrop:visible, dialog[open]").length > 0;
    }

    /* ─────────────────────────── NOTE: Keyboard shortcuts ───────────────────── */
    // Space: play/pause · ←/→: seek 5s · Shift+←/→: prev/next · ↑/↓: volume · M: mute · L: repeat · S: shuffle
    // /: search · Ctrl+F: search, and again for the browser's own
    // While the song table has focus (click a row): ↑/↓ move the selection, Enter plays it, Esc leaves the table.
    $(document).on("keydown", function(e) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f") {
        if (!dialogOpen() && songTable.focusSearch()) e.preventDefault();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target === playlistTable[0] && !e.shiftKey && !$('.modal.show').length) {
        switch (e.code) {
          case 'ArrowUp':     moveSelection(-1); e.preventDefault(); return;
          case 'ArrowDown':   moveSelection(1);  e.preventDefault(); return;
          case 'Enter':
          case 'NumpadEnter': if (selectedId !== null) { playSelected(); e.preventDefault(); } return;
          case 'Escape':      playlistTable[0].blur(); return;
        }
      }
      var target = $(e.target);
      if (target.is('textarea, select, [contenteditable="true"]')) return;
      if (target.is('input') && !target.is('[type="range"], [type="checkbox"], [type="radio"], [type="button"]')) return;
      // Let a focused slider handle its own arrow keys
      if (target.is('[type="range"]') && e.code.indexOf('Arrow') === 0) return;
      if ($('.modal.show').length) return;

      // By character: on many keyboards / is Shift and another key
      if (e.key === "/") {
        if (!dialogOpen() && songTable.focusSearch()) e.preventDefault();
        return;
      }

      var handled = true;
      switch (e.code) {
        case 'Space':      toggleSong(); break;
        case 'ArrowLeft':  e.shiftKey ? prevSong() : seekBy(-seekStep); break;
        case 'ArrowRight': e.shiftKey ? nextSong() : seekBy(seekStep); break;
        case 'ArrowUp':    changeVolume(0.05); break;
        case 'ArrowDown':  changeVolume(-0.05); break;
        case 'KeyM':       $(".volumeIcon").first().trigger('click'); break;
        case 'KeyL':       cycleRepeat(); break;
        case 'KeyS':       toggleShuffle(); break;
        case 'KeyA':       toggleAutoplay(); break;
        case 'KeyQ':       if (window.queuePanel) queuePanel.toggle(); break;
        case 'KeyY':       if (window.lyricsPanel) lyricsPanel.toggle(); break;
        case 'KeyI':       if (window.songInfoPanel) songInfoPanel.toggle(); break;
        default:           handled = false;
      }
      if (handled) e.preventDefault();
    });

    updateAutoplayBtn();

    /* ─────────────────────────── NOTE: Restore state ────────────────────────── */
    restoreState();

    /* ────────────────────────────────────────────────────────────────────────── */
    /*                                Settings modal                              */
    /* ────────────────────────────────────────────────────────────────────────── */
    var settingsModal = $("#configModal");

    function settingValue(key) {
      var inputs = settingsModal.find(".settingInput[data-key='" + key + "']");
      if (!inputs.length) return undefined;
      if (inputs.is(":radio")) return inputs.filter(":checked").val();
      if (inputs.is(":checkbox")) return inputs.is(":checked");
      return inputs.val();
    }

    // Live preview for preset themes and accents (custom ones need a reload).
    // Player bar body classes: key -> class prefix
    var playerClassKeys = { player_size: "player-size-", player_progress: "player-progress-" };
    var waveformKeys = {
      show_waveform: "enabled", waveform_placement: "placement", waveform_style: "style",
      waveform_bars: "bars", waveform_color: "color", waveform_custom_color: "customColor",
      waveform_opacity: "opacity", waveform_sensitivity: "sensitivity",
    };

    // Plain JS variables the player reads as it goes: key -> setter
    var asBool = function(v) { return v === true || v === "true" || v === "1"; };
    var liveVars = {
      seek_step:              function(v) { seekStep = Math.max(1, parseInt(v, 10) || 1); },
      cast_end_action:        function(v) { castEndAction = String(v); },
      remember_position:      function(v) { rememberPosition = asBool(v); },
      auto_scroll:            function(v) { autoScroll = asBool(v); },
      auto_scroll_on_end:     function(v) { autoScrollOnEnd = asBool(v); },
      hold_song_menu:         function(v) { holdSongMenu = asBool(v); },
      // Defaults used on the next page load; nothing else to change now
      default_volume:         function(v) { defaultVolume = parseFloat(v); },
      start_shuffle:          function(v) { startShuffle = asBool(v); },
      start_repeat:           function(v) { startRepeat = String(v); },
      autoplay_next:          function() {},
    };

    // The server sends the recomputed theme (attributes + CSS) with every save.
    var autoThemeQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    function applyAutoTheme() {
      var root = document.documentElement;
      if (root.getAttribute("data-app-theme") !== "auto" || !autoThemeQuery) return;
      root.setAttribute("data-bs-theme", autoThemeQuery.matches ? "dark" : "light");
    }
    if (autoThemeQuery && autoThemeQuery.addEventListener) autoThemeQuery.addEventListener("change", applyAutoTheme);

    function applyTheme(theme) {
      if (!theme || !theme.attrs) return;
      var root = document.documentElement;
      ["data-bs-theme", "data-app-theme", "data-accent", "data-has-bg"].forEach(function(name) {
        if (theme.attrs[name] !== undefined) root.setAttribute(name, theme.attrs[name]);
        else root.removeAttribute(name);
      });
      $("#themeVars").text(theme.css || "");
      applyAutoTheme();
      var swatches = { green: "#2fb344", blue: "#3b82f6", purple: "#a855f7", pink: "#ec4899", orange: "#f97316", red: "#ef4444", teal: "#14b8a6", yellow: "#eab308" };
      var accent = theme.attrs["data-accent"];
      settingsModal.find(".accentDot").css("background", swatches[accent] || "var(--tblr-success)");
    }

    function applySetting(key, value) {
      var root = document.documentElement;
      var body = document.body;
      if (liveVars[key]) liveVars[key](value);
      if (key === "loudness_equalization") {
        window.loudnessEqualization = asBool(value);
        if (window.audioGraph && audioGraph.setLoudness) audioGraph.setLoudness(window.loudnessEqualization);
      }
      if (key === "site_title") {
        siteTitle = String(value);
        $(".siteTitle").text(siteTitle);
        if (!songName) document.title = siteTitle;
      }
      if (key === "no_song_text") {
        noSongText = String(value);
        if (!songName) $("#songtitle").text(noSongText).attr("title", noSongText);
      }
      if (key === "compact_rows") playlistTable.toggleClass("table-sm", asBool(value));
      if (key === "default_table_cols") songTable.showColumns(value);
      if (key === "default_sort" || key === "default_sort_order") {
        var sortName = settingValue("default_sort");
        if (["name", "duration", "size", "date"].indexOf(sortName) !== -1) {
          songTable.sortBy(sortName, settingValue("default_sort_order"));
        } else if (key === "default_sort") {
          songTable.sortBy("", ""); // none: back to folder order
        }
      }
      if (playerClassKeys[key]) {
        var prefix = playerClassKeys[key];
        body.className = body.className.split(/\s+/).filter(function(c) { return c.indexOf(prefix) !== 0; }).join(" ");
        body.classList.add(prefix + value);
      }
      if (key === "player_position") {
        body.classList.toggle("player-top", value === "top");
        body.classList.toggle("player-bottom", value !== "top");
      }
      if (key === "side_column") {
        body.dataset.sideColumn = value;
        sidePanels.layout();
      }
      if (key === "player_show_cover") body.classList.toggle("player-no-cover", !value);
      if (key === "player_buttons") {
        settingsModal.find(".settingMulti[data-key='player_buttons'] .multiOpt").each(function() {
          body.classList.toggle("hide-pbtn-" + this.value, (value || []).indexOf(this.value) === -1);
        });
      }
      if (key === "player_time_format") {
        playerTimeFormat = value;
        updateTime();
      }
      if (waveformKeys[key] && window.waveform && waveform.configure) {
        var opts = {};
        var v = value;
        if (key === "waveform_bars" || key === "waveform_opacity" || key === "waveform_sensitivity") v = parseFloat(value);
        if (key === "show_waveform") v = value === true || value === "true";
        opts[waveformKeys[key]] = v;
        waveform.configure(opts);
      }
    }

    function updateConditionalRows() {
      settingsModal.find(".settingRow[data-show-when]").each(function() {
        // Rules joined with & must all hold
        var show = String($(this).data("show-when")).split("&").every(function(rule) {
          if (rule.indexOf("!=") !== -1) {
            var parts = rule.split("!=");
            return String(settingValue(parts[0]) || "").trim() !== parts[1];
          }
          var eq = rule.split("=");
          return String(settingValue(eq[0])) === eq[1];
        });
        $(this).toggleClass("settingCondHidden", !show);
      });
      updateSearch();
    }

    // Resolves to true when the server saved it.
    function saveSetting(key, value, row) {
      return $.ajax({
        url: apiURL,
        type: "POST",
        dataType: "json",
        data: { action: "setconfig", csrf_token: csrfToken, config: { key: key, value: value } },
      }).then(function(res) {
        if (res.status !== "success") {
          showToast(res.response || "Could not save the setting.", "danger");
          return false;
        }
        if (row && row.length) {
          clearTimeout(row.data("savedTimer"));
          row.addClass("justSaved");
          row.data("savedTimer", setTimeout(function() { row.removeClass("justSaved"); }, 1500));
        }
        if (res.response === "No change.") return true;
        if (row && row.is("[data-reload]")) settingsModal.find(".settingsReloadAlert").prop("hidden", false);
        applySetting(key, value);
        if (res.data && res.data.theme) applyTheme(res.data.theme);
        return true;
      }, function() {
        showToast("Could not reach the server to save the setting.", "danger");
        return false;
      });
    }

    /* ───────────────────────── Music folders setting ─────────────────────── */
    // A list of folders, each with an "include subfolders" switch, and a
    // browser for the server's folders (api.php?action=browseDirs).
    function folderValues(box) {
      return box.find(".folderItem").map(function() {
        return { path: $(this).attr("data-path"), recursive: $(this).find(".folderRecursive").is(":checked") ? 1 : 0 };
      }).get();
    }
    // Save; on failure put the list back the way it was.
    function saveFolders(box, undo) {
      saveSetting(box.data("key"), folderValues(box), box.closest(".settingRow")).then(function(ok) {
        if (!ok && undo) undo();
      });
    }
    function folderItem(path) {
      var id = "folderSub-" + Math.random().toString(36).slice(2, 10);
      var li = $('<li class="folderItem">' + lucideIcon("folder") +
        '<span class="folderInfo"><span class="folderName"></span><span class="folderStatus">Reload to scan</span></span>' +
        '<label class="form-check form-switch folderSub m-0"><input class="form-check-input folderRecursive" type="checkbox" role="switch" checked>' +
        '<span class="form-check-label">Subfolders</span></label>' +
        '<button type="button" class="folderRemove">&times;</button></li>');
      li.attr("data-path", path).find(".folderName").text(path);
      li.find(".folderRecursive").attr("id", id).closest("label").attr("for", id);
      li.find(".folderRemove").attr("aria-label", "Remove " + path);
      return li;
    }
    function browseFolder(box, path) {
      var list = box.find(".folderDirs").attr("aria-busy", "true");
      $.getJSON(apiURL, { action: "browseDirs", path: path }).then(function(res) {
        list.removeAttr("aria-busy");
        if (res.status !== "success") {
          showToast(res.response || "Could not open that folder.", "danger");
          return;
        }
        var d = res.data;
        box.data("browse", d);
        box.find(".folderPathInput").val(d.path === "" ? "." : d.path);
        box.find(".folderUp").prop("disabled", !d.parent);
        list.empty();
        if (!d.readable) list.append('<li class="folderDirsEmpty text-danger">The web server can’t read this folder.</li>');
        else if (!d.dirs.length) list.append('<li class="folderDirsEmpty text-secondary">No subfolders.</li>');
        d.dirs.forEach(function(name) {
          var b = $('<button type="button" class="folderDir">' + lucideIcon("folder") + '<span></span></button>');
          b.attr("data-name", name).find("span").text(name);
          list.append($("<li>").append(b));
        });
      }, function() {
        list.removeAttr("aria-busy");
        showToast("Could not reach the server.", "danger");
      });
    }
    function closeFolderBrowser(box) {
      box.find(".folderBrowser").prop("hidden", true);
      box.find(".folderAddBtn").attr("aria-expanded", "false").trigger("focus");
    }

    settingsModal
      .on("change", ".folderRecursive", function() {
        var input = $(this);
        saveFolders(input.closest(".settingFolders"), function() { input.prop("checked", !input.is(":checked")); });
      })
      .on("click", ".folderRemove", function() {
        var box = $(this).closest(".settingFolders");
        var li = $(this).closest(".folderItem");
        if (box.find(".folderItem").length === 1) {
          showToast("Add another music folder before removing the last one.", "warning");
          return;
        }
        var next = li.next(), list = li.parent();
        li.detach();
        saveFolders(box, function() { next.length ? li.insertBefore(next) : list.append(li); });
      })
      .on("click", ".folderAddBtn", function() {
        var box = $(this).closest(".settingFolders");
        var panel = box.find(".folderBrowser");
        var open = panel.prop("hidden");
        panel.prop("hidden", !open);
        $(this).attr("aria-expanded", open ? "true" : "false");
        if (open) {
          browseFolder(box, "");
          box.find(".folderPathInput").trigger("focus");
        }
      })
      .on("click", ".folderDir", function() {
        var box = $(this).closest(".settingFolders");
        var d = box.data("browse");
        if (d) browseFolder(box, d.absolute.replace(/\/+$/, "") + "/" + $(this).attr("data-name"));
      })
      .on("click", ".folderUp", function() {
        var box = $(this).closest(".settingFolders");
        var d = box.data("browse");
        if (d && d.parent) browseFolder(box, d.parent);
      })
      .on("keydown", ".folderPathInput", function(e) {
        var box = $(this).closest(".settingFolders");
        if (e.key === "Enter") {
          e.preventDefault();
          browseFolder(box, $(this).val().trim());
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation(); // keep the settings dialog open
          closeFolderBrowser(box);
        }
      })
      .on("click", ".folderCancel", function() {
        closeFolderBrowser($(this).closest(".settingFolders"));
      })
      .on("click", ".folderUse", function() {
        var box = $(this).closest(".settingFolders");
        var d = box.data("browse");
        var typed = box.find(".folderPathInput").val().trim();
        // A typed path that wasn't opened yet: open it first
        if (!d || (typed !== (d.path === "" ? "." : d.path) && typed !== d.absolute)) {
          browseFolder(box, typed);
          return;
        }
        var path = d.path === "" ? "." : d.path;
        var exists = box.find(".folderItem").filter(function() { return $(this).attr("data-path") === path; }).length;
        if (exists) {
          showToast("That folder is already in the list.", "warning");
          return;
        }
        var li = folderItem(path).appendTo(box.find(".folderList"));
        closeFolderBrowser(box);
        saveFolders(box, function() { li.remove(); });
      });

    function chipValues(chips) {
      return chips.find(".chipText").map(function() { return $(this).text(); }).get();
    }

    function addChip(input) {
      var chips = input.closest(".settingChips");
      var text = input.val().trim().replace(/^\./, "");
      if (!text) return;
      if (chipValues(chips).indexOf(text) === -1) {
        var chip = $('<span class="settingChip"><span class="chipText"></span><button type="button" class="chipRemove">&times;</button></span>');
        chip.find(".chipText").text(text);
        chip.find(".chipRemove").attr("aria-label", "Remove " + text);
        chip.insertBefore(input);
        saveSetting(chips.data("key"), chipValues(chips), chips.closest(".settingRow"));
      }
      input.val("");
    }

    settingsModal
      // Plain controls: switches, pills, selects, ranges, numbers, colors, text
      .on("change", ".settingInput", function() {
        var el  = $(this);
        var key = el.data("key");
        if (!key) return;
        var value;
        if (el.is(":radio")) {
          if (!el.is(":checked")) return;
          value = el.val();
        } else if (el.is(":checkbox")) {
          value = el.is(":checked");
        } else {
          value = el.val();
        }
        if (el.is("[type=color]")) {
          el.closest(".settingControl").find(".settingColorHex").text(value);
        }
        saveSetting(key, value, el.closest(".settingRow"));
        updateConditionalRows();
      })
      .on("keydown", "input[type=text].settingInput", function(e) {
        if (e.key === "Enter") {
          e.preventDefault();
          $(this).trigger("blur");
        }
      })
      // Range value label while dragging
      .on("input", ".settingRange", function() {
        var v = parseFloat($(this).val());
        var format = $(this).data("format");
        var label = format === "px" ? Math.round(v) + " px"
                  : format === "count" ? (v === 0 ? "Auto" : String(Math.round(v)))
                  : Math.round(v * 100) + "%";
        $(this).siblings(".settingRangeValue").text(label);
        // Waveform sliders preview while dragging
        var key = $(this).data("key");
        if (waveformKeys[key]) applySetting(key, v);
      })
      // Chips (array settings)
      .on("click", ".chipRemove", function() {
        var chips = $(this).closest(".settingChips");
        $(this).closest(".settingChip").remove();
        saveSetting(chips.data("key"), chipValues(chips), chips.closest(".settingRow"));
      })
      .on("keydown", ".chipAdd", function(e) {
        if (e.key === "Enter" || e.key === ",") {
          e.preventDefault();
          addChip($(this));
        } else if (e.key === "Backspace" && !$(this).val()) {
          $(this).prev(".settingChip").find(".chipRemove").trigger("click");
        }
      })
      .on("blur", ".chipAdd", function() {
        addChip($(this));
      })
      .on("click", ".settingChips", function(e) {
        if (e.target === this) $(this).find(".chipAdd").trigger("focus");
      })
      // Multi-select pills
      .on("change", ".multiOpt", function() {
        var group = $(this).closest(".settingMulti");
        var values = group.find(".multiOpt:checked").map(function() { return this.value; }).get();
        saveSetting(group.data("key"), values, group.closest(".settingRow"));
      });

    /* ──────────────────────────────── Search ─────────────────────────────────── */
    function updateSearch() {
      var q = String(settingsModal.find(".settingsSearchInput").val() || "").trim().toLowerCase();
      var anyVisible = false;
      settingsModal.find(".settingRow").each(function() {
        var match = !q || String($(this).data("search")).indexOf(q) !== -1;
        $(this).toggleClass("settingSearchHidden", !match);
      });
      // While searching, rows that are normally hidden (e.g. custom colors) are shown if they match.
      settingsModal.find(".settingsContent").toggleClass("searchActive", !!q);
      settingsModal.find(".settingsSection").each(function() {
        var rows = $(this).find(".settingRow:not(.settingSearchHidden)");
        var visible = (q ? rows : rows.not(".settingCondHidden")).length > 0;
        $(this).toggle(visible);
        if (visible) anyVisible = true;
      });
      settingsModal.find(".settingsEmpty").toggle(!anyVisible);
      settingsModal.find(".settingsNav").toggleClass("searching", !!q);
    }
    settingsModal.on("input", ".settingsSearchInput", updateSearch);

    /* ─────────────────────────── Section navigation ──────────────────────────── */
    settingsModal.on("click", ".settingsNavLink", function(e) {
      e.preventDefault();
      var target = document.getElementById($(this).data("target"));
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    settingsModal.find(".settingsBody").on("scroll", function() {
      var bodyTop = this.getBoundingClientRect().top;
      var current = null;
      settingsModal.find(".settingsSection:visible").each(function() {
        if (this.getBoundingClientRect().top - bodyTop <= 120) current = this.id;
      });
      if (this.scrollTop + this.clientHeight >= this.scrollHeight - 4) {
        current = settingsModal.find(".settingsSection:visible").last().attr("id");
      }
      if (!current) current = settingsModal.find(".settingsSection:visible").first().attr("id");
      settingsModal.find(".settingsNavLink").each(function() {
        $(this).toggleClass("active", $(this).data("target") === current);
      });
    });
    settingsModal.on("shown.bs.modal", function() {
      settingsModal.find(".settingsBody").trigger("scroll");
    });

    updateConditionalRows();

});
</script>