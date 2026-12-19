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
  var knownTail        = [];    // [{itemId, file}] queued on the speaker after it
  var catchingUp       = false; // following the speaker's own advance: don't load
  var finishTimer      = null;  // waiting for the speaker to move on by itself
  var syncTimer        = null;
  var syncBusy         = false;
  var syncAgain        = false;
  var blindFor         = null;  // item whose queue was assumed empty (see runSync)
  var syncGen          = 0;     // bumped on disconnect: answers to older syncs are dropped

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
    if (finishedHandled || !player.remote || loadingMedia || userStopped) {
      castLog("finish signal ignored (" + source + ") " + flags() + " remote=" + !!player.remote);
      return;
    }
    if (knownTail.length) {
      // The speaker plays the next song itself; give it a moment to do so.
      var waitingOn = currentItemId;
      castLog("track finished (" + source + "), speaker has " + knownTail.length + " queued");
      clearTimeout(finishTimer);
      finishTimer = setTimeout(function () {
        finishTimer = null;
        if (!player.remote || currentItemId !== waitingOn) return;
        castLog("speaker didn't move on by itself");
        knownTail = [];
        trackFinished(source + ", speaker queue didn't advance");
      }, 8000);
      return;
    }
    finishedHandled = true;
    castLog("track finished (" + source + "), advancing. autoplayNext=" + autoplayNext + " loop=" + loop +
      " shuffle=" + shuffle + " listeningSession=" + !!(window.sessionSync && sessionSync.active()));
    onSongEnded();
  }

  // Signal 1: the media session reports idleReason FINISHED. Keep listening after
  // the song ends or fails: the speaker may move on to a queued song by itself.
  function watchMedia(media) {
    if (!media || media === watchedMedia) return;
    watchedMedia = media;
    media.addUpdateListener(function () {
      if (media !== watchedMedia || !player.remote) return;
      checkAdvance(media);
      if (media.playerState !== chrome.cast.media.PlayerState.IDLE) return;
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

  // The songs the speaker went through to get to item `id`, that one included.
  // [] when it isn't one we expected.
  function passedSongs(id, file) {
    for (var i = 0; i < knownTail.length; i++) {
      if (knownTail[i].itemId === id) return knownTail.slice(0, i + 1);
    }
    // The speaker may not have reported its queue yet: go by what we gave it
    var names = window.upcomingSongs().map(getSongNameByIndex);
    var at    = file ? names.indexOf(file) : -1;
    return names.slice(0, at + 1).map(function (name) { return { itemId: null, file: name }; });
  }

  // Called on every media update: notices the speaker moving on to a queued song.
  function checkAdvance(media) {
    if (!media || !player.remote || loadingMedia) return;
    var id = media.currentItemId;
    if (id === undefined || id === null) return;
    var file = fileOf(media);
    // Without a known item (the speaker moved on before it reported one), go by
    // the song instead.
    if (currentItemId !== null ? id !== currentItemId : (file && file !== songName)) {
      var passed = passedSongs(id, file);
      currentItemId = id;
      followSpeaker(passed, file, media);
    }
    currentItemId = id;
    var tail = tailOf(media);
    if (tail) knownTail = tail;
  }

  // The speaker moved on by itself: catch the page up (queue, history, UI).
  function followSpeaker(passed, file, media) {
    castLog("speaker moved on to " + file + " (" + passed.length + " step(s))");
    clearTimeout(finishTimer);
    finishTimer = null;
    catchingUp = true;
    try {
      passed.forEach(function (it) {
        var id = it.file ? findIndexByFilename(it.file) : null;
        if (id !== null) window.speakerAdvanced(id);
      });
    } finally {
      catchingUp = false;
    }
    if (file && file !== songName) showSpeakerSong(file);
    finishedHandled = false;
    errorHandled    = false;
    userStopped     = false;
    lastRemoteTime  = 0;
    lastDuration    = (media.media && media.media.duration) || 0;
    if (media.playerState === chrome.cast.media.PlayerState.PLAYING) setPlayingUI(true);
    window.castQueue.sync();
  }

  // Show the song the speaker plays without loading it (UI only).
  function showSpeakerSong(file) {
    var index = findIndexByFilename(file);
    if (index === null) return;
    songName = file;
    window.currentIndex = index;
    updateTitle(file);
    updateMediaMetadata(file);
    $("tr.songrow").removeClass(activeClass).children().removeClass(activeClass);
    $("tr.songrow[data-uniqueid='" + index + "']").addClass(activeClass).children().addClass(activeClass);
    if (window.songInfoPanel) songInfoPanel.refresh();
    if (window.queuePanel) queuePanel.refresh();
  }

  // Make the speaker's queue after the current song match upcomingSongs().
  function runSync() {
    syncTimer = null;
    if (!player.remote || loadingMedia || catchingUp || userStopped) return;
    if (syncBusy) { syncAgain = true; return; }
    var media = currentMedia();
    if (!media) return;
    var tail = tailOf(media);
    if (tail === null) {
      // No queue reported yet (a plain load): it holds just this song. Only
      // assume so once per song, so songs are never queued twice.
      if (media.currentItemId === undefined || media.currentItemId === null || blindFor === media.currentItemId) return;
      blindFor = media.currentItemId;
      tail = [];
    }
    var wanted = window.upcomingSongs().map(getSongNameByIndex).filter(Boolean);
    var have   = tail.map(function (t) { return t.file; });
    if (wanted.join("\n") === have.join("\n")) return;
    // Keep what already matches (the speaker may be preloading the next song)
    // and only replace what differs after it; usually that is one song to add.
    var keep = 0;
    while (keep < have.length && keep < wanted.length && have[keep] === wanted[keep]) keep++;
    var add = wanted.slice(keep);

    syncBusy = true;
    var token = loadToken;
    var gen   = syncGen;
    function done() {
      if (gen !== syncGen) return; // casting stopped meanwhile
      syncBusy = false;
      if (syncAgain) { syncAgain = false; runSync(); }
    }
    function fail(what) {
      return function (err) {
        castLog(what + " failed (" + (err && err.code ? err.code : err) + ")");
        done();
      };
    }
    function insert() {
      if (!add.length) return done();
      var arts = new Array(add.length), left = add.length;
      add.forEach(function (name, i) {
        resolveCover(name, function (art) {
          arts[i] = art || fallbackArtwork;
          if (--left) return;
          var now = currentMedia();
          if (token !== loadToken || now !== media) return done(); // a new song was loaded meanwhile
          var items = add.map(function (n, j) {
            var item = new chrome.cast.media.QueueItem(mediaInfo(songUrl(n), n, arts[j]));
            item.autoplay    = true;
            item.preloadTime = 20;
            return item;
          });
          media.queueInsertItems(new chrome.cast.media.QueueInsertItemsRequest(items), function () {
            castLog("queued " + items.length + " song(s) on the speaker");
            done();
          }, fail("queueing songs"));
        });
      });
    }
    var ids = tail.slice(keep).map(function (t) { return t.itemId; });
    if (!ids.length) return insert();
    media.queueRemoveItems(new chrome.cast.media.QueueRemoveItemsRequest(ids), insert, fail("clearing the speaker's queue"));
  }

  window.castQueue = {
    sync: function () {
      if (!player.remote) return;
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

  function castBtn()   { return $(".castBtn"); }
  function castGroup() { return $(".castGroup"); }

  function showButton(enabled, title) {
    castGroup().show();
    castBtn().prop("disabled", !enabled).attr("title", title);
  }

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
      resolveCover(name, function (art) {
        if (token !== loadToken) return; // a newer song was loaded meanwhile
        remote.loadWithArt(url, name, startTime, autoplay, art || fallbackArtwork, token, 0);
      });
    },
    loadWithArt: function (url, name, startTime, autoplay, art, token, attempt) {
      var session = currentSession();
      if (!session) { loadingMedia = false; return; }
      var info    = mediaInfo(url, name, art);
      var request         = new chrome.cast.media.LoadRequest(info);
      request.currentTime = startTime || 0;
      request.autoplay    = autoplay !== false;

      finishedHandled = false;
      lastRemoteTime  = startTime || 0;
      session.loadMedia(request).then(
        function () {
          if (token !== loadToken) return; // a newer song is loading
          loadingMedia = false;
          var media = currentMedia();
          // It may already have moved on to another song (checkAdvance follows it)
          var same  = media && (fileOf(media) || name) === name;
          currentItemId = same && media.currentItemId !== undefined ? media.currentItemId : null;
          knownTail     = [];
          watchMedia(media);
          checkAdvance(media);
          window.castQueue.sync();
        },
        function (err) {
          if (token !== loadToken || !player.remote) return; // superseded or disconnected
          // A session that has only just started sometimes refuses the first
          // load; one retry fixes it.
          if (!attempt) {
            castLog("load failed (" + (err && err.code ? err.code : err) + "), retrying");
            setTimeout(function () {
              if (token !== loadToken || !player.remote) return;
              remote.loadWithArt(url, name, startTime, autoplay, art, token, 1);
            }, 1000);
            return;
          }
          loadingMedia = false;
          watchedMedia = null; // the old media's error must not be handled again
          console.error("Cast: load failed", err);
          showToast("Could not cast this song: " + (err && err.code ? err.code : err), "danger");
        }
      );
    },
    play: function () {
      // Nothing on the speaker (a failed or interrupted load, or it went idle):
      // load the current song again instead of doing nothing.
      if (loadingMedia) return;
      var media = currentMedia();
      if (!media) { reloadCurrent("play with nothing loaded"); return; }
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
      controller.stop();
    },
    seek: function (t) {
      if (nothingLoaded()) { lastRemoteTime = t; return; }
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
      return nothingLoaded() ? lastRemoteTime : remotePlayer.currentTime;
    },
    getDuration: function () {
      return nothingLoaded() ? lastDuration : remotePlayer.duration;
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
      if (all[i].playerState !== chrome.cast.media.PlayerState.IDLE) return all[i];
    }
    return null;
  }

  // Catch up with whatever the speaker plays now, also in a new media session.
  function followCurrent() {
    var media = currentMedia();
    if (!media) return;
    checkAdvance(media);
    watchMedia(media);
  }

  // True while a load is in flight or the speaker has no usable media.
  function nothingLoaded() {
    return loadingMedia || !currentMedia();
  }

  function reloadCurrent(why) {
    if (!songName || !player.remote) return;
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
    if (player.remote) return;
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
    $(".castStatus").text("Casting to " + (device ? device.friendlyName : "speaker")).show();
    castBtn().removeClass("btn-ghost-secondary").addClass("btn-primary");

    // Reloaded the page while already casting: adopt what the speaker is playing.
    var media = currentMedia(session);
    var MS = chrome.cast.media.PlayerState;
    if (resumed && media && media.media) {
      watchMedia(media);
      currentItemId  = media.currentItemId !== undefined ? media.currentItemId : null;
      knownTail      = tailOf(media) || [];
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
      return;
    }

    setPlayingUI(false);
    if (songName) {
      castLog("handing off " + songName + " at " + Math.round(state.time) + "s, playing=" + state.playing);
      player.load(songName, { startTime: state.time, autoplay: state.playing });
    }
  }

  function onDisconnected() {
    if (!player.remote) return;
    var resumeAt      = lastRemoteTime;
    var speakerPlayed = !!window.playing;
    loadToken++;              // drop a load still waiting for its cover / retry
    player.remote = null;
    clearTimeout(finishTimer);
    clearTimeout(syncTimer);
    finishTimer   = null;
    syncTimer     = null;
    syncGen++;                // a sync still in flight no longer counts
    syncBusy      = false;
    syncAgain     = false;
    blindFor      = null;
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
    castBtn().removeClass("btn-primary").addClass("btn-ghost-secondary");
    setPlayingUI(false);

    // Hand the volume slider back to the local player
    showVolume(player.localVolume());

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

  /* ─────────────────────────── Remote player events ───────────────────────── */
  function bindRemoteEvents() {
    var E = cast.framework.RemotePlayerEventType;

    controller.addEventListener(E.PLAYER_STATE_CHANGED, function () {
      if (!player.remote) return;
      var state = remotePlayer.playerState;
      var S = chrome.cast.media.PlayerState;
      followCurrent();
      if (state === S.PLAYING) {
        wasPlaying = true;
        setPlayingUI(true);
      } else if (state === S.BUFFERING) {
        wasPlaying = true;
      } else if (state === S.PAUSED) {
        wasPlaying = false;
        setPlayingUI(false);
      } else if (state === S.IDLE || state === null) {
        setPlayingUI(false);
        if (wasPlaying && nearEnd()) {
          trackFinished("went idle at " + Math.round(lastRemoteTime) + "/" + Math.round(lastDuration) + "s");
        }
        wasPlaying = false;
      }
    });

    controller.addEventListener(E.CURRENT_TIME_CHANGED, function () {
      if (!player.remote) return;
      if (remotePlayer.currentTime > 0) lastRemoteTime = remotePlayer.currentTime;
      updateTime();
    });

    controller.addEventListener(E.DURATION_CHANGED, function () {
      if (!player.remote || !remotePlayer.duration) return;
      lastDuration = remotePlayer.duration;
      duration = remotePlayer.duration;
      $(".audioDuration").text(formatTime(duration));
      $(".ctrlBtn").prop("disabled", false);
      updateTime();
    });

    // The speaker may start a new media session for a queued song: follow it.
    controller.addEventListener(E.MEDIA_INFO_CHANGED, function () {
      if (!player.remote) return;
      followCurrent();
    });

    controller.addEventListener(E.VOLUME_LEVEL_CHANGED, function () {
      if (!player.remote) return;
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
        showButton(true, "Casting (click to stop or switch device)");
      } else {
        showButton(true, "Cast to a speaker");
      }
    }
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

    castBtn().off("click").on("click", function () {
      context.requestSession().catch(function (err) {
        if (err !== "cancel" && err !== chrome.cast.ErrorCode.CANCEL) {
          console.error("Cast: requestSession failed", err);
        }
      });
    });
  }

  /* ──────────────────────── Init: Remote Playback API ─────────────────────── */
  // Safari (AirPlay) and other browsers that implement HTMLMediaElement.remote.
  function initFallback() {
    if (initialized) return;
    initialized = true;
    var audio = player.audio();
    if (audio && audio.remote && typeof audio.remote.prompt === "function") {
      castBtn().off("click").on("click", function () {
        audio.remote.prompt().catch(function (err) {
          if (err && err.name !== "AbortError") {
            showToast("Casting isn't available: " + err.message, "warning");
          }
        });
      });
      var insecureChrome = window.chrome && !window.isSecureContext;
      var unavailableTitle = insecureChrome
        ? "Google Cast needs HTTPS (or localhost) in Chrome"
        : "No cast devices found";
      audio.remote.watchAvailability(function (available) {
        showButton(available, available ? "Cast / AirPlay" : unavailableTitle);
      }).catch(function () {
        // Availability can't be monitored; show the button and let prompt() decide.
        showButton(true, "Cast / AirPlay");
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
      var casting = window.player && player.isRemote && player.isRemote();
      if (!casting) {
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
      if (keepAlive && keepAlive.paused && window.playing && player.isRemote()) {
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
