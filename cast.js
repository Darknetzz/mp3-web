/* ────────────────────────────────────────────────────────────────────────── */
/*                                    Cast                                    */
/* ────────────────────────────────────────────────────────────────────────── */
// Google Cast (Chrome/Edge) with an AirPlay/Remote Playback fallback (Safari).
// While a Cast session is active, `player.remote` (js.php) routes all playback
// controls to the speaker.
(function () {
  "use strict";

  var remotePlayer     = null;
  var controller       = null;
  var lastRemoteTime   = 0;
  var finishedHandled  = false;
  var warnedLocalhost  = false;
  var initialized      = false;
  var watchedMedia     = null;
  var lastDuration     = 0;     // last known duration; remotePlayer resets it at idle
  var wasPlaying       = false; // speaker was playing/buffering before the last state change
  var loadingMedia     = false; // a load is in flight (the old track goes IDLE/INTERRUPTED)
  var errorHandled     = false; // the current song's error was dealt with (the SDK repeats it)
  var userStopped      = false; // Stop was pressed (the track goes IDLE/CANCELLED)
  var resumeTimer      = null;  // pending "keep playing here" after casting stopped
  // The speaker's own queue: the songs after the current one are handed to it
  // ahead of time (upcomingSongs in js.php), so it moves on by itself even when
  // the page is asleep (a locked phone stops running it).
  var currentItemId    = null;  // the speaker's queue item that is playing
  // [{itemId, file}] queued on the speaker after it, as far as we know. The
  // speaker may report only the items next to the current one, so this is kept
  // here and only checked against its reports (itemId is null until it names it).
  var knownTail        = [];
  var lastItems        = null;  // the speaker's last item report that was looked at
  var catchingUp       = false; // following the speaker's own advance: don't load
  var finishTimer      = null;  // waiting for the speaker to move on by itself
  var syncTimer        = null;
  var syncBusy         = false;
  var syncAgain        = false;
  var syncRetryAt      = 0;     // after a failed queue change: not before this time
  // A load in flight: what we asked for, and the media the speaker had before it
  var pendingLoad      = null;  // {token, name, files, sessionId, itemId}
  // Catching up after the page was asleep (see refreshStatus)
  var deadMedia        = null;  // the speaker no longer has it, whatever the SDK says
  var refreshing       = false;
  var misses           = 0;     // status requests in a row without an answer
  var overdueSince     = 0;     // when the song should have ended, by our clock
  var lastTick         = Date.now();
  var speakerName      = "";
  var foundSession     = null;  // connected at page load, but another device is playing
  // Shown as playing while the time stands still (see checkStuck)
  var stuckAt          = null;  // the time it stands at
  var stuckSince       = 0;     // since when, by our clock; 0 when it moves
  var stalled          = false; // gave up waiting for the speaker: Play loads the song again
  var seekingTo        = null;  // a seek sent without the SDK's help, not answered yet
  var syncGen          = 0;     // bumped on disconnect: answers to older syncs are dropped

  // player.remote can also be another device of the user (playersync.js).
  function casting() {
    return player.remote === remote;
  }

  function castLog(msg) {
    console.log("Cast: " + msg);
  }

  function flags() {
    return "t=" + Math.round(lastRemoteTime) + "/" + Math.round(lastDuration) +
      " wasPlaying=" + wasPlaying + " loading=" + loadingMedia + " stopped=" + userStopped +
      " handled=" + finishedHandled + " error=" + errorHandled;
  }

  // Advance to the next song exactly once per track, whichever signal comes first.
  function trackFinished(source) {
    if (finishedHandled || !casting() || loadingMedia || userStopped) {
      castLog("finish signal ignored (" + source + ") " + flags() + " remote=" + casting());
      return;
    }
    if (finishTimer) return; // already waiting for the speaker
    if (knownTail.length) {
      // The speaker plays the next song itself; give it a moment to do so.
      var waitingOn = currentItemId;
      castLog("track finished (" + source + "), speaker has " + knownTail.length + " queued");
      clearTimeout(finishTimer);
      finishTimer = setTimeout(function () {
        finishTimer = null;
        if (!casting() || currentItemId !== waitingOn) return;
        castLog("speaker didn't move on by itself");
        knownTail = [];
        trackFinished(source + ", speaker queue didn't advance");
      }, 8000);
      return;
    }
    finishedHandled = true;
    castLog("track finished (" + source + "), advancing. autoplayNext=" + autoplayNext + " repeat=" + repeatMode +
      " shuffle=" + shuffle + " listeningSession=" + !!(window.sessionSync && sessionSync.active()));
    onSongEnded();
  }

  // Signal 1: the media session reports idleReason FINISHED. Keep listening after
  // the song ends or fails: the speaker may move on to a queued song by itself.
  function watchMedia(media) {
    if (!media || media === watchedMedia) return;
    watchedMedia = media;
    media.addUpdateListener(function () {
      var back = media === deadMedia;
      if (back) deadMedia = null; // it spoke: not gone after all
      if (media !== watchedMedia || !casting()) return;
      if (back && !loadingMedia && media.playerState === chrome.cast.media.PlayerState.PLAYING) setPlayingUI(true);
      checkAdvance(media);
      window.castQueue.sync();
      if (media.playerState !== chrome.cast.media.PlayerState.IDLE) {
        if (sdkLost() && !loadingMedia && !userStopped) {
          if (media.playerState === chrome.cast.media.PlayerState.PLAYING) resetStuck();
          showSpeakerState();
          showLostTime();
        }
        return;
      }
      if (media.idleReason === chrome.cast.media.IdleReason.FINISHED) {
        if (!finishedHandled) trackFinished("idleReason FINISHED");
      } else if (media.idleReason === chrome.cast.media.IdleReason.ERROR &&
                 !loadingMedia && !userStopped && !errorHandled && !finishedHandled) {
        errorHandled = true;
        castLog("speaker stopped with an error " + flags());
        // In the last seconds there is nothing left to skip to, and loading the
        // song again would interrupt the speaker moving on to the next one.
        if (nearEnd()) trackFinished("error near the end");
        else window.skipBadSpot(lastRemoteTime, "the speaker"); // e.g. a damaged spot in the file
      }
    });
  }

  /* ───────────────────────────── Speaker queue ────────────────────────────── */
  function fileOf(item) {
    var info = item && item.media;
    return (info && info.customData && info.customData.file) || null;
  }

  // The items queued on the speaker after the one playing, or null when the
  // speaker doesn't say.
  function tailOf(media) {
    if (!media || !media.items || media.currentItemId === undefined || media.currentItemId === null) return null;
    for (var i = 0; i < media.items.length; i++) {
      if (media.items[i].itemId === media.currentItemId) {
        return media.items.slice(i + 1).map(function (it) { return { itemId: it.itemId, file: fileOf(it) }; });
      }
    }
    return null;
  }

  // Compare what we know of the speaker's queue with what it reports.
  function learnTail(media) {
    if (syncBusy || !media || !media.items || media.items === lastItems) return;
    var seen = tailOf(media);
    if (!seen) return;
    lastItems = media.items;
    var same = seen.length <= knownTail.length && seen.every(function (it, i) {
      return !it.file || !knownTail[i].file || it.file === knownTail[i].file;
    });
    // Nothing after the current song, or other songs than we thought
    if (!seen.length || !same) { knownTail = seen; return; }
    seen.forEach(function (it, i) { knownTail[i].itemId = it.itemId; });
  }

  // The songs the speaker went through to get to item `id`, that one included.
  // [] when it isn't one we expected.
  function passedSongs(id, file) {
    for (var i = 0; i < knownTail.length; i++) {
      if (knownTail[i].itemId === id) return knownTail.slice(0, i + 1);
    }
    for (var j = 0; j < knownTail.length; j++) {
      if (file && knownTail[j].itemId === null && knownTail[j].file === file) return knownTail.slice(0, j + 1);
    }
    return [];
  }

  // Called on every media update: notices the speaker moving on to a queued song.
  function checkAdvance(media) {
    if (!media || !casting() || loadingMedia) return;
    var id = media.currentItemId;
    if (id === undefined || id === null) return;
    var file = fileOf(media);
    // Without a known item (the speaker moved on before it reported one), go by
    // the song instead.
    if (currentItemId !== null ? id !== currentItemId : (file && file !== songName)) {
      var passed = passedSongs(id, file);
      knownTail = passed.length ? knownTail.slice(passed.length) : [];
      if (!passed.length) lastItems = null; // not expected: go by its own report
      currentItemId = id;
      followSpeaker(passed, file, media);
    }
    currentItemId = id;
    learnTail(media);
  }

  // The speaker moved on by itself: catch the page up (queue, history, UI).
  function followSpeaker(passed, file, media) {
    castLog("speaker moved on to " + file + " (" + passed.length + " step(s))");
    clearTimeout(finishTimer);
    finishTimer = null;
    catchingUp = true;
    if (window.listenTracker) listenTracker.speakerPassed(passed.map(function (it) { return it.file; }));
    try {
      passed.forEach(function (it) {
        var id = it.file ? findIndexByFilename(it.file) : null;
        if (id !== null) window.speakerAdvanced(id);
      });
    } finally {
      catchingUp = false;
    }
    if (file && file !== songName) showSong(file);
    finishedHandled = false;
    errorHandled    = false;
    userStopped     = false;
    overdueSince    = 0;
    misses          = 0;
    resetStuck();
    seekingTo       = null;
    lastRemoteTime  = 0;
    lastDuration    = (media.media && media.media.duration) || 0;
    if (media.playerState === chrome.cast.media.PlayerState.PLAYING) setPlayingUI(true);
    window.castQueue.sync();
  }

  // A song as an item in the speaker's queue. A cover that isn't known yet isn't
  // waited for: the song gets the app logo instead.
  function queueItem(name, art) {
    if (!art) art = (coverKnown(name) && coverCache[name]) || fallbackArtwork;
    var item = new chrome.cast.media.QueueItem(mediaInfo(songUrl(name), name, art));
    item.autoplay    = true;
    item.preloadTime = 20;
    return item;
  }

  // The SDK refuses messages over 32768 characters: as many items as fit.
  var MESSAGE_MAX = 28000;
  function fitItems(items) {
    var size = 0;
    for (var i = 0; i < items.length; i++) {
      size += JSON.stringify(items[i]).length + 1;
      if (size > MESSAGE_MAX && i > 0) return items.slice(0, i);
    }
    return items;
  }

  function wantedFiles() {
    return window.upcomingSongs().map(getSongNameByIndex).filter(Boolean);
  }

  // Look up the covers of these songs, but only wait briefly for them.
  function warmCovers(names, cb) {
    var left = 1, timer = null;
    function done() {
      if (left < 0 || --left > 0) return;
      left = -1;
      clearTimeout(timer);
      cb();
    }
    names.forEach(function (n) {
      if (!coverKnown(n)) { left++; resolveCover(n, done); }
    });
    timer = setTimeout(function () { left = 1; done(); }, 400);
    done();
  }

  // Make the speaker's queue after the current song match upcomingSongs().
  function runSync() {
    syncTimer = null;
    if (!casting() || loadingMedia || catchingUp || userStopped) return;
    if (syncBusy) { syncAgain = true; return; }
    if (Date.now() < syncRetryAt) {
      syncTimer = setTimeout(runSync, syncRetryAt - Date.now());
      return;
    }
    var media = currentMedia();
    if (!media || media.currentItemId === undefined || media.currentItemId === null) return;
    learnTail(media);
    var wanted = wantedFiles();
    var have   = knownTail.slice();
    var keep   = 0;
    while (keep < have.length && keep < wanted.length && have[keep].file === wanted[keep]) keep++;
    // All there. Anything after it is left over from an earlier order, and is
    // dealt with when its turn comes.
    if (keep === wanted.length && (wanted.length || !have.length)) return;

    // Keep what already matches (the speaker may be preloading the next song)
    // and only change what differs after it; usually that is one song to add.
    var stale  = have.slice(keep);
    var named  = stale.filter(function (t) { return t.itemId !== null; });
    var remove = [], before = null, at = keep;
    if (named.length === stale.length || (!wanted.length && named.length)) {
      remove = named;
    } else {
      // The speaker hasn't named all of them, so they can't be removed: put the
      // new order in front of the last one it did name.
      while (at >= 0 && have[at].itemId === null) at--;
      if (at < 0) { refreshStatus("to learn the speaker's queue"); syncRetryAt = Date.now() + 5000; return; }
      before = have[at].itemId;
    }
    var add = wanted.slice(at);

    syncBusy = true;
    var token = loadToken, gen = syncGen, over = false;
    var timeout = setTimeout(function () { finish("no answer"); }, 15000);
    function finish(error) {
      if (over) return;
      over = true;
      clearTimeout(timeout);
      if (gen !== syncGen) return; // casting stopped or another song was loaded meanwhile
      syncBusy  = false;
      lastItems = null;
      if (error) {
        castLog("changing the speaker's queue failed (" + error + ")");
        syncRetryAt = Date.now() + 30000;
        knownTail   = tailOf(media) || [];
      }
      learnTail(currentMedia());
      // It took the songs but shows none: don't keep sending them
      if (!error && add.length && !knownTail.length) syncRetryAt = Date.now() + 30000;
      syncAgain = false;
      window.castQueue.sync(); // returns at once when nothing is left to do
    }
    function fail(err) { finish((err && err.code) || String(err)); }
    function insert() {
      if (over || gen !== syncGen) return;
      if (remove.length) knownTail = knownTail.filter(function (t) { return remove.indexOf(t) === -1; });
      if (!add.length) return finish();
      warmCovers(add, function () {
        if (over || gen !== syncGen) return;
        // The speaker moved on meanwhile: work it out again
        if (token !== loadToken || currentMedia() !== media || media.currentItemId !== startItem) return finish();
        var items   = fitItems(add.map(function (n) { return queueItem(n); }));
        var request = new chrome.cast.media.QueueInsertItemsRequest(items);
        if (before !== null) request.insertBefore = before;
        var added = add.slice(0, items.length).map(function (n) { return { itemId: null, file: n }; });
        knownTail = knownTail.slice(0, at).concat(added, knownTail.slice(at));
        media.queueInsertItems(request, function () {
          castLog("queued " + items.length + " song(s) on the speaker");
          finish();
        }, fail);
      });
    }
    var startItem = media.currentItemId;
    if (!remove.length) return insert();
    media.queueRemoveItems(new chrome.cast.media.QueueRemoveItemsRequest(
      remove.map(function (t) { return t.itemId; })), insert, fail);
  }

  window.castQueue = {
    sync: function () {
      if (!casting()) return;
      clearTimeout(syncTimer);
      syncTimer = setTimeout(runSync, 300);
    },
  };

  // Signal 2 (fallback): the speaker went idle right at the end of the track.
  function nearEnd() {
    return lastDuration > 0 && lastRemoteTime >= lastDuration - 5;
  }

  var MIME_TYPES = {
    mp3:  "audio/mpeg",
    ogg:  "audio/ogg",
    oga:  "audio/ogg",
    opus: "audio/ogg",
    wav:  "audio/wav",
    m4a:  "audio/mp4",
    aac:  "audio/aac",
    flac: "audio/flac",
    webm: "audio/webm",
  };

  function mimeFor(name) {
    var ext = String(name).split(".").pop().toLowerCase();
    return MIME_TYPES[ext] || "audio/mpeg";
  }

  /* ─────────────────────────────── The button ─────────────────────────────── */
  // One button for "where does this play?": a menu with the account's devices
  // (playersync.js) and the speakers. Without devices to list, it casts directly.
  var castOption = null;  // {enabled, label}, or null when this browser can't cast
  var castPrompt = null;  // opens the browser's speaker picker

  function showButton(enabled, label) {
    castOption = { enabled: enabled, label: label };
    renderButton();
  }

  function castLabel() {
    return casting() ? "Casting to " + speakerName + "…" : castOption.label;
  }

  function renderButton() {
    var sync = window.playerSync;
    var on   = casting() || !!(sync && sync.isRemote());
    var btn  = $(".devicesBtn");
    btn.prop("hidden", !sync && !castOption)
       .prop("disabled", !sync && !!castOption && !castOption.enabled)
       .attr("title", sync || !castOption ? "Play on…" : castLabel())
       .toggleClass("btn-primary", on).toggleClass("btn-ghost-secondary", !on);
    if (sync) btn.attr("aria-haspopup", "menu");
  }

  $(".devicesBtn").on("click", function () {
    if (!window.playerSync) {
      if (castPrompt) castPrompt();
      return;
    }
    var castItem = castOption && {
      label: castLabel(), icon: casting() ? "circle-check" : "cast", disabled: !castOption.enabled || !castPrompt,
      run: function () { castPrompt(); },
    };
    playlistsUI.openMenu(this, playerSync.menuItems(castItem), { label: "Play on" });
  });

  window.castButton = { render: renderButton };

  function currentSession() {
    return cast.framework.CastContext.getInstance().getCurrentSession();
  }

  function mediaInfo(url, name, art) {
    var info        = new chrome.cast.media.MediaInfo(url, mimeFor(name));
    info.streamType = chrome.cast.media.StreamType.BUFFERED;
    var metadata       = new chrome.cast.media.MusicTrackMediaMetadata();
    var tags           = songInfo(name);
    metadata.title     = tags.title;
    metadata.artist    = tags.artist;
    metadata.albumName = tags.album || siteTitle;
    metadata.images    = [new chrome.cast.Image(art)];  // absolute URL
    info.metadata      = metadata;
    info.customData    = { file: name };  // the title may be a tag, not the file name
    return info;
  }

  /* ─────────────────────────── Remote player impl ─────────────────────────── */
  var loadToken = 0;
  var remote = {
    load: function (url, name, startTime, autoplay) {
      if (catchingUp) return; // the speaker already plays it (followSpeaker)
      var session = currentSession();
      if (!session) return;
      clearTimeout(finishTimer);
      finishTimer   = null;
      currentItemId = null;   // a load replaces the speaker's queue
      knownTail     = [];
      lastItems     = null;
      overdueSince  = 0;
      misses        = 0;
      resetStuck();
      seekingTo     = null;
      syncGen++;              // a queue change still in flight no longer counts
      syncBusy      = false;
      syncRetryAt   = 0;
      if (!warnedLocalhost && /^(localhost|127\.|\[?::1\]?$)/.test(window.location.hostname)) {
        warnedLocalhost = true;
        showToast("The speaker can't reach <code>localhost</code>. Open this page via your LAN address to cast.", "warning");
      }
      // Look up the cover first (cached after the first time) so the speaker
      // gets real artwork, or the app logo when the song has none.
      var token = ++loadToken;
      finishedHandled = false;
      errorHandled    = false;
      userStopped     = false;
      loadingMedia    = true;
      lastRemoteTime  = startTime || 0;
      lastDuration    = 0;
      // A cover that is slow to come isn't waited for.
      var sent = false;
      function send(art) {
        if (sent) return;
        sent = true;
        clearTimeout(coverTimer);
        if (token !== loadToken) return; // a newer song was loaded meanwhile
        remote.loadWithArt(url, name, startTime, autoplay, art || fallbackArtwork, token, 0);
      }
      var coverTimer = setTimeout(send, 5000, null);
      resolveCover(name, send);
    },
    loadWithArt: function (url, name, startTime, autoplay, art, token, attempt) {
      var session = currentSession();
      if (!session) { loadingMedia = false; return; }
      var start   = startTime || 0;
      var files   = attempt ? [] : wantedFiles();
      if (files.length && !files.every(coverKnown) && !remote.warmed) {
        remote.warmed = true; // once per load
        warmCovers(files, function () {
          if (token === loadToken && casting()) remote.loadWithArt(url, name, startTime, autoplay, art, token, attempt);
        });
        return;
      }
      remote.warmed = false;

      // The songs that follow go along in the same message: a phone that is
      // locked right after this may not get to send another one.
      var first         = queueItem(name, art);
      first.startTime   = start;
      first.autoplay    = autoplay !== false;
      var items         = fitItems([first].concat(files.map(function (n) { return queueItem(n); })));
      var old           = currentMedia();
      pendingLoad = {
        token: token, name: name, files: files.slice(0, items.length - 1),
        sessionId: old ? old.mediaSessionId : null, itemId: old ? old.currentItemId : null,
      };

      finishedHandled = false;
      lastRemoteTime  = start;
      var answered = false;
      var timeout  = setTimeout(function () { failed("no answer"); }, 20000);
      function loaded() {
        if (answered) return;
        answered = true;
        clearTimeout(timeout);
        if (token !== loadToken || !loadingMedia) return; // a newer song, or settleLoad saw it first
        settle(currentMedia());
      }
      function failed(err) {
        if (answered) return;
        answered = true;
        clearTimeout(timeout);
        if (token !== loadToken || !casting() || !loadingMedia) return; // superseded, disconnected or playing
        // A session that has only just started sometimes refuses the first
        // load; one retry fixes it. Without the queue, in case that was it.
        if (!attempt) {
          castLog("load failed (" + (err && err.code ? err.code : err) + "), retrying");
          setTimeout(function () {
            if (token !== loadToken || !casting() || !loadingMedia) return;
            remote.loadWithArt(url, name, startTime, autoplay, art, token, 1);
          }, 1000);
          return;
        }
        loadingMedia = false;
        pendingLoad  = null;
        watchedMedia = null; // the old media's error must not be handled again
        showSpeakerState();
        console.error("Cast: load failed", err);
        showToast("Could not cast this song: " + (err && err.code ? err.code : err), "danger");
      }

      if (items.length > 1) {
        session.getSessionObj().queueLoad(new chrome.cast.media.QueueLoadRequest(items), loaded, failed);
      } else {
        var request         = new chrome.cast.media.LoadRequest(first.media);
        request.currentTime = start;
        request.autoplay    = first.autoplay;
        session.loadMedia(request).then(loaded, failed);
      }
    },
    play: function () {
      // Nothing on the speaker (a failed or interrupted load, or it went idle):
      // load the current song again instead of doing nothing.
      if (loadingMedia) return;
      var media = currentMedia();
      if (!media) { reloadCurrent("play with nothing loaded"); return; }
      if (stalled) { reloadCurrent("play after the speaker got stuck"); return; }
      if (media.playerState === chrome.cast.media.PlayerState.PAUSED) {
        media.play(null, function () {}, function (err) {
          reloadCurrent("play refused (" + (err && err.code ? err.code : err) + ")");
        });
      }
    },
    pause: function () {
      var media = currentMedia();
      if (!media) { setPlayingUI(false); return; }
      media.pause(null, function () {}, function (err) {
        castLog("pause refused (" + (err && err.code ? err.code : err) + ")");
      });
    },
    stop: function () {
      userStopped = true;
      knownTail   = [];   // stopping clears the speaker's queue
      if (sdkLost()) currentMedia().stop(null, function () {}, function () {});
      else controller.stop();
    },
    seek: function (t) {
      if (nothingLoaded()) { lastRemoteTime = t; return; }
      if (sdkLost()) {
        var request = new chrome.cast.media.SeekRequest();
        var done    = function () { if (seekingTo === t) seekingTo = null; };
        request.currentTime = t;
        lastRemoteTime = seekingTo = t;
        currentMedia().seek(request, done, done);
        return;
      }
      remotePlayer.currentTime = t;
      controller.seek();
    },
    setVolume: function (v) {
      remotePlayer.volumeLevel = v;
      controller.setVolumeLevel();
    },
    // While loading (or with nothing loaded) remotePlayer still describes the
    // previous track, so report the position we asked for instead.
    getTime: function () {
      if (nothingLoaded()) return lastRemoteTime;
      if (!sdkLost()) return remotePlayer.currentTime;
      return seekingTo !== null ? seekingTo : currentMedia().getEstimatedTime();
    },
    getDuration: function () {
      if (nothingLoaded()) return lastDuration;
      if (!sdkLost()) return remotePlayer.duration;
      var info = currentMedia().media;
      return (info && info.duration) || lastDuration;
    },
  };

  // The speaker's current media, or null when it has none it can play
  // (never loaded, load failed, finished, stopped or taken over by another app).
  // Not session.getMediaSession(): that hides media which ever had an idleReason,
  // and the SDK doesn't clear it when the speaker goes on to its next queued song.
  function currentMedia(of) {
    var session = of || currentSession();
    var all     = (session && session.getSessionObj().media) || [];
    for (var i = all.length - 1; i >= 0; i--) {
      if (all[i] !== deadMedia && all[i].playerState !== chrome.cast.media.PlayerState.IDLE) return all[i];
    }
    return null;
  }

  // The speaker plays, but remotePlayer doesn't follow it: it uses
  // session.getMediaSession() (see above), so it stays at 0:00 for the songs after
  // one that went idle in between. Go by the media itself then.
  function sdkLost() {
    return remotePlayer.isMediaLoaded === false && !!currentMedia();
  }

  // remotePlayer sends no time updates then either.
  function showLostTime() {
    if (!casting() || loadingMedia || userStopped || !sdkLost()) return;
    lastRemoteTime = remote.getTime();
    lastDuration   = remote.getDuration();
    updateTime();
  }
  setInterval(showLostTime, 1000);

  // The load went through: from here on the speaker's reports count.
  function settle(media) {
    var load      = pendingLoad;
    pendingLoad   = null;
    loadingMedia  = false;
    // It may already have moved on to another song (checkAdvance follows it)
    var same      = media && (fileOf(media) || load.name) === load.name;
    currentItemId = same && media.currentItemId !== undefined ? media.currentItemId : null;
    lastItems     = null;
    knownTail     = load.files.map(function (f) { return { itemId: null, file: f }; });
    if (load.files.length) castLog("sent " + load.files.length + " more song(s) along");
    watchMedia(media);
    checkAdvance(media);
    window.castQueue.sync();
  }

  // The reply to a load can get lost (seen with a phone), and then nothing that
  // follows would count. The speaker playing what we asked for is as good.
  function settleLoad(media) {
    if (!pendingLoad || pendingLoad.token !== loadToken || fileOf(media) !== pendingLoad.name) return;
    if (media.currentItemId === undefined || media.currentItemId === null) return;
    if (media.mediaSessionId === pendingLoad.sessionId && media.currentItemId === pendingLoad.itemId) return;
    settle(media);
  }

  // Catch up with whatever the speaker plays now, also in a new media session.
  function followCurrent() {
    var media = currentMedia();
    if (!media) return;
    if (loadingMedia) { settleLoad(media); return; }
    checkAdvance(media);
    watchMedia(media);
    window.castQueue.sync();
  }

  /* ─────────────────────────── Catching up after sleep ────────────────────── */
  // A locked phone suspends the connection to the speaker. What the speaker
  // reports meanwhile is lost, and nobody asks for it again afterwards: the page
  // would show the old song as playing forever. So ask.
  var LONG_GONE = 10 * 60 * 1000;

  // By our clock, the song should be over.
  function overdue() {
    return !!window.playing && !loadingMedia && !userStopped && !finishedHandled && lastDuration > 0 &&
      remote.getTime() >= lastDuration - 0.5;
  }

  // Show playing or paused by what the speaker last reported. Buffering counts
  // as playing, unless it has gone on for too long.
  function showSpeakerState() {
    var media = currentMedia();
    var S     = chrome.cast.media.PlayerState;
    var state = media ? media.playerState : S.IDLE;
    if (state === S.PLAYING) { setPlayingUI(true); return; }
    if (state !== S.IDLE && state !== S.PAUSED) {
      if (!stuckSince || Date.now() - stuckSince < STUCK_GIVE_UP) return;
      castLog("the speaker is stuck (" + state + ") " + flags());
      stalled = true;
    }
    setPlayingUI(false);
  }

  function resetStuck() {
    stuckAt    = null;
    stuckSince = 0;
    stalled    = false;
  }

  // Shown as playing, but the time stands still: the speaker stopped or never
  // started, and its report was lost or never came. Ask it.
  var STUCK_ASK     = 8000;
  var STUCK_GIVE_UP = 30000;
  function checkStuck(now) {
    if (!casting() || !window.playing || loadingMedia || userStopped || finishedHandled || finishTimer) {
      stuckSince = 0;
      return;
    }
    var at = remote.getTime();
    // Moving, just started looking, or the page was asleep meanwhile
    if (!stuckSince || at !== stuckAt || now - lastTick > 30000) {
      stuckAt    = at;
      stuckSince = now;
      return;
    }
    if (now - stuckSince < STUCK_ASK) return;
    if (!currentMedia()) {
      castLog("shown as playing with nothing on the speaker " + flags());
      setPlayingUI(false);
    } else if (!overdue()) { // the end of a song is handled below
      refreshStatus("the time stands still", true);
    }
  }

  function refreshStatus(why, stuck) {
    if (refreshing || !casting() || loadingMedia || userStopped) return;
    var media = currentMedia();
    if (!media) return;
    var token = loadToken, lastSeen = lastTick, over = false;
    refreshing = true;
    castLog("asking the speaker for its status (" + why + ")");
    function finish(answered, nothing) {
      if (over) return;
      over = true;
      refreshing = false;
      clearTimeout(timeout);
      if (!casting() || token !== loadToken || loadingMedia) return;
      if (answered && !nothing) {
        misses = 0;
        followCurrent();
        // Unless the song ended just now and the next one is on its way
        if (stuck && !loadingMedia && !finishTimer && !finishedHandled) showSpeakerState();
        return; // an ended song was handled by the update listener
      }
      if (!answered) {
        // No connection: likely while the phone is locked, so silence only counts
        // with the page on screen. Give up later when the speaker has songs
        // queued: it is probably playing them, and a load would cut them off.
        if (document.hidden) { misses = 0; return; }
        if (!(overdue() || (stuck && stuckSince)) || ++misses < (knownTail.length ? 6 : 2)) return;
      }
      // The speaker has nothing (left) to play
      var ended = overdue();
      misses    = 0;
      deadMedia = media;
      knownTail = [];
      if (!ended) { setPlayingUI(false); return; }
      if (Date.now() - Math.min(overdueSince || Infinity, lastSeen) > LONG_GONE) {
        // It fell silent long ago: don't start playing out of the blue
        castLog("the speaker finished a while ago");
        finishedHandled = true;
        setPlayingUI(false);
        return;
      }
      trackFinished("the speaker has nothing left");
    }
    var timeout = setTimeout(function () { finish(false); }, 4000);
    media.getStatus(null, function () { finish(true); }, function (err) {
      // The SDK calls an empty status a session error
      finish(!!err && err.code === chrome.cast.ErrorCode.SESSION_ERROR, true);
    });
  }

  function onWake() {
    refreshStatus("the page woke up");
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) onWake(); });
  window.addEventListener("pageshow", onWake);
  window.addEventListener("online", onWake);
  setInterval(function () {
    var now = Date.now();
    if (!casting() || !overdue()) overdueSince = 0;
    else if (!overdueSince) overdueSince = now - lastTick > 30000 ? lastTick : now; // asleep meanwhile
    else if (now - overdueSince > 3000 && !finishTimer) refreshStatus("the song should have ended");
    checkStuck(now);
    lastTick = now;
  }, 5000);

  // True while a load is in flight or the speaker has no usable media.
  function nothingLoaded() {
    return loadingMedia || !currentMedia();
  }

  function reloadCurrent(why) {
    if (!songName || !casting()) return;
    var at = nearEnd() ? 0 : lastRemoteTime;
    castLog(why + ", reloading " + songName + " at " + Math.round(at) + "s");
    remote.load(songUrl(songName), songName, at, true);
  }

  /* ─────────────────────────── Session lifecycle ──────────────────────────── */
  function cancelLocalResume() {
    if (resumeTimer) clearTimeout(resumeTimer);
    resumeTimer = null;
  }

  function castConnecting() {
    var s = cast.framework.CastContext.getInstance().getCastState();
    return s === cast.framework.CastState.CONNECTING || s === cast.framework.CastState.CONNECTED;
  }

  // Point the volume slider (and icon) at whichever device is playing.
  function showVolume(v) {
    if (typeof v !== "number" || !isFinite(v)) return;
    v = Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
    $("#volumeSlider").val(v);
    updateVolumeIcon(v);
  }

  function onConnected(session, resumed) {
    if (casting()) return;
    // Another tab of this browser casts, or did before another device took over:
    // leave the speaker alone.
    if (resumed && window.playerSync && !playerSync.mayAdopt()) {
      foundSession = session;
      return;
    }
    foundSession = null;
    var audio = player.audio();
    // Read before `player.remote` is set. A local resume still pending (we're
    // switching from one speaker to another) counts as playing.
    var state = player.handoff();
    if (resumeTimer) state.playing = true;
    cancelLocalResume();

    player.remote = remote;   // set first so the local pause event is ignored
    audio.pause();
    if (window.waveform) window.waveform.setRemote(true);

    // The speaker keeps its own volume. VOLUME_LEVEL_CHANGED only fires when it
    // changes, so read it now (RemotePlayer may not have caught up yet).
    var speakerVolume = session.getVolume ? session.getVolume() : null;
    showVolume(speakerVolume !== null && speakerVolume !== undefined ? speakerVolume : remotePlayer.volumeLevel);

    var device = session.getCastDevice();
    speakerName = device ? device.friendlyName : "speaker";
    $(".castStatus").text("Casting to " + speakerName).show();
    renderButton();

    // Reloaded the page while already casting: adopt what the speaker is playing.
    var media = currentMedia(session);
    var MS = chrome.cast.media.PlayerState;
    if (resumed && media && media.media) {
      watchMedia(media);
      currentItemId  = media.currentItemId !== undefined ? media.currentItemId : null;
      knownTail      = tailOf(media) || [];
      lastItems      = media.items;
      lastRemoteTime = media.getEstimatedTime ? media.getEstimatedTime() : (media.currentTime || 0);
      lastDuration   = media.media.duration || 0;
      var title = (media.media.customData && media.media.customData.file) ||
                  (media.media.metadata && media.media.metadata.title);
      if (title) {
        var index = findIndexByFilename(title);
        if (index !== null) {
          songName = title;
          window.currentIndex = index;
          updateTitle(title);
          $("tr.songrow").removeClass(activeClass).children().removeClass(activeClass);
          $("tr.songrow[data-uniqueid='" + index + "']").addClass(activeClass).children().addClass(activeClass);
        }
      }
      setPlayingUI(media.playerState === MS.PLAYING || media.playerState === MS.BUFFERING);
      $(".ctrlBtn").prop("disabled", false);
      window.castQueue.sync(); // what follows may have changed since the page was left
      if (window.playerSync) playerSync.castChanged(speakerName, true);
      return;
    }

    setPlayingUI(false);
    if (songName) {
      castLog("handing off " + songName + " at " + Math.round(state.time) + "s, playing=" + state.playing);
      player.load(songName, { startTime: state.time, autoplay: state.playing });
    }
    if (window.playerSync) playerSync.castChanged(speakerName, !resumed);
  }

  // Forget the speaker; this device's own player is next.
  function resetCast() {
    loadToken++;              // drop a load still waiting for its cover / retry
    player.remote = null;
    clearTimeout(finishTimer);
    clearTimeout(syncTimer);
    finishTimer   = null;
    syncTimer     = null;
    syncGen++;                // a sync still in flight no longer counts
    syncBusy      = false;
    syncAgain     = false;
    syncRetryAt   = 0;
    lastItems     = null;
    pendingLoad   = null;
    deadMedia     = null;
    misses        = 0;
    overdueSince  = 0;
    resetStuck();
    seekingTo     = null;
    currentItemId = null;
    knownTail     = [];
    watchedMedia  = null;
    loadingMedia  = false;
    errorHandled  = false;
    userStopped   = false;
    wasPlaying    = false;
    lastDuration  = 0;
    if (window.waveform) window.waveform.setRemote(false);
    $(".castStatus").hide().text("");
    renderButton();
    setPlayingUI(false);

    // Hand the volume slider back to the local player
    showVolume(player.localVolume());
  }

  function onDisconnected() {
    foundSession = null;
    if (!casting()) return;
    var resumeAt      = lastRemoteTime;
    var speakerPlayed = !!window.playing;
    resetCast();
    if (window.playerSync) playerSync.castChanged("", false);

    if (!songName) return;
    player.load(songName, { startTime: resumeAt, autoplay: false });
    if (!speakerPlayed || castEndAction === "pause") return;

    // Keep playing here, but wait a moment: when switching to another speaker
    // the new session starts right after this one ends, and the computer
    // shouldn't blip in between. onConnected() cancels this.
    cancelLocalResume();
    resumeTimer = setTimeout(function () {
      resumeTimer = null;
      if (player.remote || castConnecting()) return;
      castLog("casting stopped, continuing here at " + Math.round(resumeAt) + "s");
      player.play();
    }, 1500);
  }

  // Disconnect from the speaker. `stop`: also stop what it plays.
  function endCast(stop) {
    var context = cast.framework.CastContext.getInstance();
    resetCast(); // first, so that onDisconnected() has nothing left to do
    // Older versions of the Android app can't disconnect from here
    if (context.endCurrentSession) context.endCurrentSession(stop);
    else if (stop) controller.stop();
  }

  // Another device of the user plays now (playersync.js): let go of the speaker,
  // and don't go on here. When that device uses the same speaker, the music stays.
  window.castRelease = function (newSpeaker) {
    cancelLocalResume();
    if (!casting()) return;
    var stop = newSpeaker !== speakerName;
    castLog("another device took over, " + (stop ? "stopping the speaker" : "leaving the speaker to it"));
    endCast(stop);
  };

  // The user picked this device instead of its speaker: stop that and go on here,
  // whatever "When casting stops" says.
  window.castStop = function () {
    cancelLocalResume();
    if (!casting()) return;
    var at = remote.getTime() || lastRemoteTime, wasOn = !!window.playing;
    castLog("moving from the speaker to this device at " + Math.round(at) + "s");
    endCast(true);
    if (window.playerSync) playerSync.castChanged("", false);
    if (songName) player.load(songName, { startTime: at, autoplay: wasOn });
  };

  // The device that started the speaker is gone, and this page is connected to
  // it as well: take over.
  window.castAdopt = function () {
    if (!foundSession || foundSession !== currentSession() || !currentMedia(foundSession)) return;
    onConnected(foundSession, true);
  };

  /* ─────────────────────────── Remote player events ───────────────────────── */
  function bindRemoteEvents() {
    var E = cast.framework.RemotePlayerEventType;

    controller.addEventListener(E.PLAYER_STATE_CHANGED, function () {
      if (!casting()) return;
      var state = remotePlayer.playerState;
      var S = chrome.cast.media.PlayerState;
      followCurrent();
      if (state === S.PLAYING) {
        wasPlaying = true;
        resetStuck();
        setPlayingUI(true);
      } else if (state === S.BUFFERING) {
        wasPlaying = true;
      } else if (state === S.PAUSED) {
        wasPlaying = false;
        setPlayingUI(false);
      } else if (sdkLost() && !loadingMedia && !userStopped) {
        showSpeakerState(); // not idle, whatever the SDK says
      } else if (state === S.IDLE || state === null) {
        setPlayingUI(false);
        if (wasPlaying && nearEnd()) {
          trackFinished("went idle at " + Math.round(lastRemoteTime) + "/" + Math.round(lastDuration) + "s");
        }
        wasPlaying = false;
      }
    });

    controller.addEventListener(E.CURRENT_TIME_CHANGED, function () {
      if (!casting()) return;
      if (remotePlayer.currentTime > 0) lastRemoteTime = remotePlayer.currentTime;
      updateTime();
    });

    controller.addEventListener(E.DURATION_CHANGED, function () {
      if (!casting() || !remotePlayer.duration) return;
      lastDuration = remotePlayer.duration;
      duration = remotePlayer.duration;
      $(".audioDuration").text(formatTime(duration));
      $(".ctrlBtn").prop("disabled", false);
      updateTime();
    });

    // The speaker may start a new media session for a queued song: follow it.
    controller.addEventListener(E.MEDIA_INFO_CHANGED, function () {
      if (!casting()) return;
      followCurrent();
    });

    controller.addEventListener(E.VOLUME_LEVEL_CHANGED, function () {
      if (!casting()) return;
      showVolume(remotePlayer.volumeLevel);
    });
  }

  /* ─────────────────────────────── Init: Cast ─────────────────────────────── */
  function initCast() {
    if (initialized) return;
    initialized = true;
    var context = cast.framework.CastContext.getInstance();
    context.setOptions({
      receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
      autoJoinPolicy:        chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
    });

    remotePlayer = new cast.framework.RemotePlayer();
    controller   = new cast.framework.RemotePlayerController(remotePlayer);
    bindRemoteEvents();

    function updateButton(state) {
      if (state === cast.framework.CastState.NO_DEVICES_AVAILABLE) {
        showButton(false, "No Cast devices found on your network");
      } else if (state === cast.framework.CastState.CONNECTED) {
        showButton(true, "Stop casting or switch speaker…");
      } else {
        showButton(true, "Cast to a speaker…");
      }
    }
    castPrompt = function () {
      context.requestSession().catch(function (err) {
        if (err !== "cancel" && err !== chrome.cast.ErrorCode.CANCEL) {
          console.error("Cast: requestSession failed", err);
        }
      });
    };
    updateButton(context.getCastState());

    context.addEventListener(cast.framework.CastContextEventType.CAST_STATE_CHANGED, function (e) {
      updateButton(e.castState);
    });

    context.addEventListener(cast.framework.CastContextEventType.SESSION_STATE_CHANGED, function (e) {
      var S = cast.framework.SessionState;
      if (e.sessionState === S.SESSION_STARTED) {
        onConnected(e.session, false);
      } else if (e.sessionState === S.SESSION_RESUMED) {
        onConnected(e.session, true);
      } else if (e.sessionState === S.SESSION_ENDED) {
        onDisconnected();
      }
    });
  }

  /* ──────────────────────── Init: Remote Playback API ─────────────────────── */
  // Safari (AirPlay) and other browsers that implement HTMLMediaElement.remote.
  function initFallback() {
    if (initialized) return;
    initialized = true;
    var audio = player.audio();
    if (audio && audio.remote && typeof audio.remote.prompt === "function") {
      castPrompt = function () {
        audio.remote.prompt().catch(function (err) {
          if (err && err.name !== "AbortError") {
            showToast("Casting isn't available: " + err.message, "warning");
          }
        });
      };
      var insecureChrome = window.chrome && !window.isSecureContext;
      var unavailableTitle = insecureChrome
        ? "Google Cast needs HTTPS (or localhost) in Chrome"
        : "No cast devices found";
      audio.remote.watchAvailability(function (available) {
        showButton(available, available ? "Cast / AirPlay…" : unavailableTitle);
      }).catch(function () {
        // Availability can't be monitored; show the button and let prompt() decide.
        showButton(true, "Cast / AirPlay…");
      });
      return;
    }
    if (window.chrome && !window.isSecureContext) {
      showButton(false, "Casting needs HTTPS (or localhost) in Chrome");
    }
  }

  /* ───────────────────────────── Media keys ──────────────────────────────── */
  // Chrome sends media keys (and shows its media controls) only to a tab that is
  // playing audio. While casting, the tab is silent, so the keys went nowhere.
  // A looping silent clip keeps the tab's media session alive; its play/pause
  // state mirrors the speaker, so the play/pause key toggles the right way.
  // Chrome ignores clips shorter than about 5 s, so the clip is 10 s long.
  var keepAlive = null;

  function silentWavUrl(seconds) {
    var rate = 8000, n = rate * seconds;
    var buf = new ArrayBuffer(44 + n), v = new DataView(buf);
    function str(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    str(0, "RIFF"); v.setUint32(4, 36 + n, true); str(8, "WAVE");
    str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
    str(36, "data"); v.setUint32(40, n, true);
    new Uint8Array(buf, 44).fill(128); // 8-bit unsigned silence
    return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
  }

  window.castKeepAlive = {
    update: function (isPlaying) {
      if (!casting()) {
        if (keepAlive) keepAlive.pause();
        return;
      }
      if (!keepAlive) {
        keepAlive = new Audio(silentWavUrl(10));
        keepAlive.loop = true;
      }
      if (isPlaying) {
        // Without a prior user gesture (e.g. a resumed session on page load) this
        // is refused; the gesture listener below retries.
        var p = keepAlive.play();
        if (p && p.catch) p.catch(function () {});
      } else {
        keepAlive.pause();
      }
    },
  };
  ["pointerdown", "keydown"].forEach(function (type) {
    document.addEventListener(type, function () {
      if (keepAlive && keepAlive.paused && window.playing && casting()) {
        window.castKeepAlive.update(true);
      }
    }, true);
  });

  window.__onGCastApiAvailable = function (isAvailable) {
    $(function () {
      if (isAvailable && window.cast && cast.framework) {
        initCast();
      } else {
        initFallback();
      }
    });
  };

  // If the Cast SDK fails to load (blocked or offline), still set up the fallback.
  window.addEventListener("load", function () {
    setTimeout(function () {
      if (!window.cast || !window.cast.framework) {
        initFallback();
      }
    }, 3000);
  });
})();
