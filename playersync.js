/* ────────────────────────────────────────────────────────────────────────── */
/*               One player per account, on every signed-in device             */
/* ────────────────────────────────────────────────────────────────────────── */
// One device is active: it plays (itself or on a speaker) and reports its state
// to playersync.php. The others are remotes: they show that state, and js.php
// sends what the user does through forward() instead of doing it here. Not to
// be confused with a listening session (session.js), where every device plays.
//
// Roles:  owner   this device is the active one
//         remote  another device is; player.remote is `mirror`
//         idle    nobody is: this device has the last song ready, paused
//         off     "Play separately on this device", or in a listening session
(function () {
  "use strict";

  // playerShare comes from js.php: the account's player when the page was made,
  // or null when there is no account to share with.
  if (!window.playerShare) return;

  var POLL_MS        = 1000;   // someone else is there, or this is a remote on screen
  var POLL_ALONE_MS  = 3000;
  var POLL_HIDDEN_MS = 5000;   // a hidden player has to hear a remote in time
  var POLL_AWAY_MS   = 15000;  // a hidden page that plays nothing
  var DRIFT_SECS     = 1.5;    // report the position again beyond this
  var ANSWER_MS      = 7000;   // the player didn't react to a command
  var REQUEST_MS     = 15000;  // a request from before the phone slept may never end
  var WAIT_MS        = 2500;   // for the old device to go quiet
  var IDLE_MS        = 10 * 60 * 1000; // paused this long: Play plays here instead
  var SPEAKER_MS     = 30 * 60 * 1000; // a speaker whose page is gone may still play

  var ID_KEY = "deviceId", NAME_KEY = "deviceName", SEPARATE_KEY = "playSeparately", LEFT_KEY = "playerLeft";

  var role        = "idle";
  var view        = playerShare;   // the server's last answer
  var state       = view.state;    // the account's player
  var stateAt     = view.updated_ms;
  var known       = view.version;
  var clockOffset = view.server_ms - Date.now();
  var separate    = get(localStorage, SEPARATE_KEY) === "1";
  var suspended   = !!window.sessionCode; // in a listening session
  var ready       = false;
  var timer       = null;
  var busy        = false, again = false;
  var epoch       = 0;      // bumped when the role changes here: older answers don't count
  var published   = null;   // what the server last got from this device
  var claiming    = false;  // started playing with nobody active
  var blocked     = false;  // the browser refused to start playing
  var holdUntil   = 0;      // while reloading a casting page: its speaker comes back first
  var lastCommand = 0, unacked = false;
  var sent        = [];     // commands waiting for an answer: {id, at}
  var sending     = 0;
  var released    = null;   // last position, after another device took over
  var startTimer  = null;   // waiting for the old device before starting here
  var castName    = "";

  function get(store, key) { try { return store.getItem(key); } catch (e) { return null; } }
  function put(store, key, value) { try { store.setItem(key, value); } catch (e) {} }
  function esc(s) { return $("<div>").text(s == null ? "" : String(s)).html(); }
  function now() { return Date.now() + clockOffset; }

  // A hidden page's timers may run only once a minute. Those of a worker don't.
  var later = (function () {
    var worker = null, waiting = {}, last = 0;
    try {
      var code = "onmessage = function (e) { setTimeout(postMessage, e.data.ms, e.data.id); };";
      worker = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
      worker.onmessage = function (e) {
        var fn = waiting[e.data];
        delete waiting[e.data];
        if (fn) fn();
      };
      worker.onerror = function () { // not allowed here
        worker = null;
        Object.keys(waiting).forEach(function (id) { setTimeout(waiting[id], 0); });
        waiting = {};
      };
    } catch (e) {}
    return {
      set: function (fn, ms) {
        if (!worker) return { timeout: setTimeout(fn, ms) };
        waiting[++last] = fn;
        worker.postMessage({ id: last, ms: ms });
        return { id: last };
      },
      clear: function (t) {
        if (!t) return;
        clearTimeout(t.timeout);
        delete waiting[t.id];
      },
    };
  })();

  /* ─────────────────────────────── This device ────────────────────────────── */
  var inApp     = !!window.mp3webBridge;  // the Android app
  var inDesktop = !!window.mp3webDesktop; // the desktop app
  // Per tab, so that a reload stays the same device. The app has one page, and
  // forgets its tab when it closes.
  var idStore = inApp || inDesktop ? localStorage : sessionStorage;

  function newId() {
    var id = "";
    crypto.getRandomValues(new Uint8Array(8)).forEach(function (b) { id += (b + 256).toString(16).slice(1); });
    put(idStore, ID_KEY, id);
    return id;
  }
  var me = get(idStore, ID_KEY);
  if (!/^[a-f0-9]{16}$/.test(me || "")) me = newId();

  var ua      = navigator.userAgent;
  var isPhone = /Android|iPhone|iPad|Mobile/.test(ua);
  function defaultName() {
    var os = /Android/.test(ua) ? "Android" : /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" :
             /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "Chromebook" :
             /Linux/.test(ua) ? "Linux" : "";
    if (inApp) return "Android app";
    if (inDesktop) return "Desktop app" + (os ? " on " + os : "");
    var browser = /Edg/.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox|FxiOS/.test(ua) ? "Firefox" :
                  /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Browser";
    return browser + (os ? " on " + os : "");
  }
  function myName() { return get(localStorage, NAME_KEY) || defaultName(); }

  // A duplicated tab starts with a copy of this tab's id: it needs its own.
  function checkId(done) {
    if (!navigator.locks) return done();
    var name = "mp3web-device-";
    navigator.locks.request(name + me, { ifAvailable: true }, function (lock) {
      if (!lock) {
        me = newId();
        if (role === "owner") setRole("idle");
        navigator.locks.request(name + me, function () { return new Promise(function () {}); });
      }
      done();
      return lock ? new Promise(function () {}) : undefined; // held until the page closes
    }).catch(done);
  }

  /* ───────────────────────────────── Devices ──────────────────────────────── */
  function device(id) {
    return (view.devices || []).filter(function (d) { return d.id === id; })[0] || null;
  }
  function activeName() {
    var d = device(view.active);
    return d ? d.name : "The other device";
  }
  // Another device plays, or did until a moment ago.
  function otherIsActive() {
    var d = device(view.active);
    if (view.active === me || !d || !state || !state.song) return false;
    var age = now() - stateAt;
    if (d.alive) return state.playing || !!d.cast || age < IDLE_MS;
    return !!d.cast && state.playing && age < SPEAKER_MS;
  }

  /* ───────────────────────────────── Remote ───────────────────────────────── */
  function positionNow() {
    if (!state || !state.song) return 0;
    var p = +state.position || 0;
    // The active device vanished: nobody knows whether it played on
    var until = view.lost_ms ? Math.min(now(), view.lost_ms) : now();
    if (state.playing && !state.waiting_for) p += Math.max(0, until - stateAt) / 1000;
    return state.duration ? Math.min(p, state.duration) : p;
  }
  // Until the active device answers, show what it will probably say.
  function expect(changes) {
    state = $.extend({}, state, { position: positionNow() }, changes);
    stateAt = now();
  }

  var seekTimer = null, volumeTimer = null;
  // Stands in for a speaker (see cast.js), so the progress bar, lyrics, seeking
  // and the volume work as usual.
  var mirror = {
    mirror: true,
    load: function () {}, play: function () {}, pause: function () {}, stop: function () {},
    seek: function (t) {
      expect({ position: t });
      clearTimeout(seekTimer);
      seekTimer = setTimeout(function () { seekTimer = null; command({ "do": "seek", position: t }); }, 150);
    },
    setVolume: function (v) {
      expect({ volume: v });
      clearTimeout(volumeTimer);
      volumeTimer = setTimeout(function () { volumeTimer = null; command({ "do": "volume", volume: v }); }, 150);
    },
    getTime: positionNow,
    getDuration: function () { return (state && state.duration) || 0; },
  };

  function showVolume(v) {
    $("#volumeSlider").val(v);
    updateVolumeIcon(v);
  }
  function idsOf(names) {
    return (names || []).map(findIndexByFilename).filter(function (id) { return id !== null; });
  }

  // Song, queue and buttons as in `state`. Loads nothing.
  function showState() {
    if (!state) return;
    repeatMode   = repeatOf(state);
    shuffle      = !!state.shuffle;
    autoplayNext = !!state.autoplay;
    showRepeat();
    $(".toggleShuffleBtn").toggleClass("active", shuffle);
    updateAutoplayBtn();
    var c = state.context || {};
    playContext = { type: c.type === "playlist" ? "playlist" : "library", id: c.id || null, sort: c.sort };
    queue = idsOf(state.queue);
    if (state.song !== songName) showSong(state.song);
    var last = queue.length ? queue[queue.length - 1] : currentIndex;
    if (shuffle) followShuffle(last === undefined ? null : String(last), idsOf(state.upcoming).map(String));
    $(".ctrlBtn").prop("disabled", !state.song);
    queueChanged();
  }
  function showRemote() {
    renderStatus();
    showState();
    if (!!state.playing !== !!playing) setPlayingUI(!!state.playing);
    showVolume(state.volume);
    updateTime();
  }

  function becomeRemote() {
    var position = player.getTime() || 0;
    cancelStart();
    if (player.remote !== mirror) {
      if (window.castRelease) castRelease((device(view.active) || {}).cast || "");
      player.remote = mirror; // first, so that the pause isn't taken for the user's
      player.audio().pause();
    }
    if (role === "owner" || (state && state.waiting_for === me)) released = position;
    if (released !== null) again = true; // tell the new device right away
    castName = "";
    setRole("remote");
    if (window.waveform) waveform.setRemote(true);
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = "none";
    }
    showRemote();
  }

  // Back to this device's own player, with the account's song ready.
  function leaveRemote(opts) {
    if (player.remote !== mirror) return;
    var at = positionNow();
    clearTimeout(seekTimer);
    clearTimeout(volumeTimer);
    player.remote = null;
    sent = [];
    if (window.waveform) waveform.setRemote(false);
    showVolume(player.localVolume());
    setPlayingUI(false);
    if (songName) {
      updateMediaMetadata(songName);
      player.load(songName, { startTime: at, autoplay: !!(opts && opts.autoplay) });
    }
  }

  function setRole(to) {
    if (role !== to) epoch++;
    role = to;
    if (to !== "owner") { published = null; claiming = false; }
    renderStatus();
  }

  /* ──────────────────────────────── Commands ──────────────────────────────── */
  // js.php asks before doing what the user wants. True: the active device does it.
  function forward(cmd) {
    if (role !== "remote") return false;
    if (cmd["do"] === "play") {
      cmd.context = contextOut();
      cmd.queue   = queue.map(getSongNameByIndex).filter(Boolean);
      expect({ song: cmd.song, position: cmd.position || 0, playing: cmd.autoplay !== false, duration: 0, queue: cmd.queue, context: cmd.context });
      showRemote();
    } else if (cmd["do"] === "pause" || cmd["do"] === "resume") {
      expect({ playing: cmd["do"] === "resume" });
      setPlayingUI(state.playing);
      renderStatus();
    }
    command(cmd);
    return true;
  }

  function command(cmd) {
    if (role !== "remote") return;
    var at = epoch;
    known = -1; // what we show is a guess from here on
    sending++;
    request("playerCommand", { command: JSON.stringify(cmd) }).then(function (res) {
      sending--;
      if (at !== epoch) return;
      if (res.status === "success") sent.push({ id: res.data.sent, at: Date.now() });
      kick(250);
    }, function () {
      sending--;
      showToast("Could not reach the server.", "danger");
    });
  }

  // Still waiting for the active device to do what was asked?
  // `asked`: when the request was made that returned these `pending` commands.
  function waitingForAnswer(pending, asked) {
    sent = sent.filter(function (c) { return c.at >= asked || pending.indexOf(c.id) !== -1; });
    if (sent.length && Date.now() - sent[0].at > ANSWER_MS) {
      sent = [];
      showToast(esc(activeName()) + " isn&rsquo;t answering. <a href=\"javascript:void(0);\" class=\"playHereLink\">Play here</a>", "warning");
    }
    return sent.length > 0 || sending > 0 || seekTimer !== null || volumeTimer !== null;
  }

  // The active device: do what a remote asked.
  function run(cmd) {
    switch (cmd["do"]) {
      case "play": {
        var id = findIndexByFilename(cmd.song);
        if (id === null) { showToast("That song isn't in the library: " + esc(cmd.song), "warning"); return; }
        var c = cmd.context || {};
        playContext = { type: c.type === "playlist" ? "playlist" : "library", id: c.id || null, sort: c.sort };
        queue = idsOf(cmd.queue);
        skipShuffleTo(id);
        playSong(id, { startTime: +cmd.position || 0, autoplay: cmd.autoplay !== false });
        break;
      }
      case "pause":  if (playing) pauseSong(); break;
      case "resume": if (!playing) resumeSong(); break;
      case "next":   nextSong(); break;
      case "prev":   prevSong(); break;
      case "stop":   stopSong(); break;
      case "seek":   player.seek(+cmd.position || 0); updateTime(); break;
      case "volume": $("#volumeSlider").val(+cmd.volume || 0).trigger("input"); break;
      case "options":
        setRepeat(repeatOf(cmd));
        if (!!cmd.shuffle !== !!shuffle) toggleShuffle();
        if (!!cmd.autoplay !== !!autoplayNext) toggleAutoplay({ silent: true });
        queue = idsOf(cmd.queue);
        queueChanged();
    }
  }

  /* ─────────────────────────────── Reporting ──────────────────────────────── */
  function contextOut() {
    return {
      type: playContext.type, id: playContext.id,
      sort: playContext.sort != null ? playContext.sort : songTable.librarySortKey(),
    };
  }
  function myState() {
    return {
      song:     songName || null,
      position: songName ? player.getTime() || 0 : 0,
      playing:  !!songName && !!playing,
      duration: player.getDuration() || 0,
      volume:   parseFloat($("#volumeSlider").val()) || 0,
      repeat:   repeatMode, shuffle: !!shuffle, autoplay: !!autoplayNext,
      queue:    queue.map(getSongNameByIndex).filter(Boolean),
      context:  contextOut(),
      upcoming: shuffle && songName ? songsAhead(queue.length + UPCOMING_MAX).slice(queue.length).map(getSongNameByIndex).filter(Boolean) : [],
      blocked:  blocked,
    };
  }
  // The state to send, or null when the server can work it out by itself.
  function news() {
    if (role !== "owner" || startTimer || Date.now() < holdUntil) return null;
    var s = myState();
    if (!s.song && !published) return null; // nothing here yet
    var key = JSON.stringify($.extend({}, s, { position: 0, duration: Math.round(s.duration), cast: castName }));
    if (published && published.key === key) {
      var expected = published.position + (s.playing ? (Date.now() - published.at) / 1000 : 0);
      if (Math.abs(s.position - expected) < DRIFT_SECS) return null;
    }
    return { state: s, key: key, position: s.position, at: Date.now() };
  }

  /* ───────────────────────────────── Polling ──────────────────────────────── */
  function request(action, data) {
    var t0 = Date.now();
    var body = new URLSearchParams($.extend({
      action: action, csrf_token: csrfToken, device: me, cast: castName,
      name: myName(), kind: inApp ? "app" : isPhone ? "phone" : "computer",
    }, data));
    // fetch, not jQuery: its callbacks go through timers, which hidden pages slow down
    return fetch(apiURL, { method: "POST", body: body, signal: AbortSignal.timeout(REQUEST_MS) }).then(function (r) { return r.json(); }).then(function (res) {
      if (res.data && res.data.server_ms && Date.now() - t0 < 2000) clockOffset = res.data.server_ms - (t0 + Date.now()) / 2;
      return res;
    });
  }

  function interval() {
    if (startTimer) return 300;
    if (role === "remote") return sent.length || sending ? 400 : document.hidden ? POLL_AWAY_MS : POLL_MS;
    var others = (view.devices || []).some(function (d) { return d.alive && d.id !== me; });
    if (role === "owner" && others) return document.hidden && !playing ? POLL_ALONE_MS : POLL_MS;
    if (!document.hidden) return POLL_ALONE_MS;
    return role === "owner" ? POLL_HIDDEN_MS : POLL_AWAY_MS;
  }
  function kick(delay) {
    if (!ready || role === "off") return;
    later.clear(timer);
    timer = later.set(poll, delay == null ? interval() : delay);
  }

  function poll() {
    if (!ready || role === "off") return;
    if (busy) { again = true; return; }
    busy = true;
    var asked = Date.now(), at = epoch, out = news(), data = { version: known };
    if (out) {
      data.state = JSON.stringify(out.state);
      if (claiming) data.claim = 1;
    }
    if (unacked) data.ack = lastCommand;
    if (released !== null) data.released = released;
    var gaveBack = released;
    request("playerSync", data).then(function (res) {
      busy = false;
      if (released === gaveBack) released = null;
      if (data.ack === lastCommand) unacked = false;
      if (!res.data || !res.data.server_ms) { // signed out, or a new csrf token
        kick(POLL_AWAY_MS);
        return;
      }
      if (at === epoch) {
        if (out && res.status === "success") published = out;
        receive(res.data, asked, res.status === "conflict");
      }
      next();
    }, function () {
      busy = false;
      kick(POLL_HIDDEN_MS);
    });
  }
  function next() {
    kick(again ? 0 : null);
    again = false;
  }

  function receive(v, asked, refused) {
    var wait = role === "remote" && waitingForAnswer(v.pending, asked);
    view = v;
    var fresh = v.state && !wait;
    if (fresh) {
      state   = v.state;
      stateAt = v.updated_ms;
      known   = v.version;
    }
    renderStatus();
    if (wait && v.active !== me) return;

    if (refused && claiming) {
      // Someone else was active after all. Still playing: leave it alone.
      claiming = false;
      if (otherIsActive() && state.playing) showToast(esc(activeName()) + " is already playing. This is now its remote.", "info");
      else { takeRole(); return; }
    }
    if (v.active === me) {
      claiming = false;
      if (v.state) { state = v.state; stateAt = v.updated_ms; known = v.version; }
      if (role !== "owner") {
        // Reloaded with "remember position" off: nothing to bring back
        if (role === "idle" && !rememberPosition && !state.playing && !state.waiting_for) return;
        startHere();
      }
      else if (startTimer && !state.waiting_for) start();
      if (role === "owner" && !startTimer && v.commands.length) {
        v.commands.forEach(function (cmd) {
          if (cmd.id <= lastCommand) return;
          lastCommand = cmd.id;
          try { run(cmd); } catch (e) { console.error("Remote command failed", cmd, e); }
        });
        // A moment first, so that the answer has the result (a speaker takes longer)
        later.set(function () { unacked = true; poll(); }, player.isRemote() ? 700 : 150);
      }
      return;
    }
    if (otherIsActive()) {
      if (role !== "remote") becomeRemote();
      else if (fresh) showRemote();
      // The page that started the speaker is gone, and this one can reach it too
      if (!device(view.active).alive && window.castAdopt) castAdopt();
      return;
    }
    if (claiming) return;
    if (role === "remote") {
      if (fresh) showState();
      setRole("idle");
      leaveRemote();
    } else if (role === "owner") {
      released = player.getTime() || 0;
      if (window.castRelease) castRelease("");
      player.audio().pause();
      setRole("idle");
    }
  }

  /* ──────────────────────────── Changing places ───────────────────────────── */
  // Become the active device right now, with what plays here.
  function takeRole(opts) {
    cancelStart();
    setRole("owner");
    claiming = false;
    var at = ++epoch;
    request("playerTransfer", $.extend({ target: me }, opts)).then(function (res) {
      if (at !== epoch) return;
      if (res.status === "success") { view = res.data; known = view.version; }
      renderStatus();
      kick(0);
    }, function () { kick(0); });
  }

  // This device was made the active one: play what the account was playing.
  function startHere() {
    if (role !== "remote") { // ready with something else, or still playing
      player.audio().pause();
      player.remote = mirror;
    }
    showState();
    setRole("owner");
    cancelStart();
    startTimer = later.set(start, WAIT_MS);
    if (!state.waiting_for) start();
  }
  function cancelStart() {
    later.clear(startTimer);
    startTimer = null;
  }
  function start() {
    cancelStart();
    delete state.waiting_for;
    leaveRemote({ autoplay: state.playing });
    kick(0);
  }

  function transfer(target) {
    var here = target === me;
    if (here && window.sessionSync) sessionSync.unlockAudio(); // still inside the tap
    request("playerTransfer", { target: target }).then(function (res) {
      if (res.status !== "success") showToast(esc(res.response), "danger");
      if (res.data && res.data.server_ms) receive(res.data, 0);
      kick();
    }, function () { showToast("Could not reach the server.", "danger"); });
  }

  function bye(leave) {
    var data = { action: "playerBye", csrf_token: csrfToken, device: me };
    if (role === "owner" && !startTimer) {
      data.position = player.getTime() || 0;
      put(idStore, LEFT_KEY, JSON.stringify({ song: songName, position: data.position, at: now() }));
    }
    if (leave) data.leave = 1;
    navigator.sendBeacon(apiURL, new URLSearchParams(data));
  }
  // Stop sharing (separate, or a listening session); what plays here plays on.
  function turnOff() {
    if (role === "off") return;
    bye(true);
    later.clear(timer);
    var wasRemote = role === "remote";
    cancelStart();
    setRole("off");
    if (wasRemote) leaveRemote();
  }
  function turnOn() {
    if (role !== "off" || separate || suspended) return;
    known = -1;
    setRole("idle");
    if (playing) changed({ playing: true });
    kick(0);
  }

  /* ─────────────────────────────── For js.php ─────────────────────────────── */
  // Something changed here: the song, the queue, a button.
  function changed(override) {
    if (role === "remote") {
      if (override) return; // a seek; the rest went through forward()
      command({ "do": "options", repeat: repeatMode, shuffle: !!shuffle, autoplay: !!autoplayNext, queue: queue.map(getSongNameByIndex).filter(Boolean) });
      expect({ repeat: repeatMode, shuffle: !!shuffle, autoplay: !!autoplayNext, queue: queue.map(getSongNameByIndex).filter(Boolean) });
      return;
    }
    if (role === "off") return;
    if (override && override.playing) {
      blocked = false;
      if (role === "idle") { setRole("owner"); claiming = true; }
    }
    if (role === "owner") kick(100);
  }

  // At page load, before anything plays. True when the player was set up here.
  function restore() {
    if (separate || suspended) { role = "off"; return false; }
    if (view.active !== me && otherIsActive()) {
      becomeRemote();
      return true;
    }
    if (!state || !state.song) return false;
    if (!rememberPosition || findIndexByFilename(state.song) === null) return false;
    if (view.active === me) {
      role = "owner";
      if ((device(me) || {}).cast) holdUntil = Date.now() + 6000;
    }
    var at = positionNow();
    if (view.active === me) {
      // A reload: the new page was made before the old one said goodbye
      var left = null;
      try { left = JSON.parse(get(idStore, LEFT_KEY)); } catch (e) {}
      if (left && left.song === state.song && left.at > stateAt) at = left.position;
    }
    showState();
    player.load(state.song, { startTime: at, autoplay: false });
    return true;
  }

  window.playerSync = {
    restore: restore,
    menuItems: menuItems,
    isRemote: function () { return role === "remote"; },
    forward: forward,
    changed: changed,
    suspend: function () { suspended = true; turnOff(); },
    resume:  function () { suspended = false; turnOn(); },
    // The browser wants a tap before it plays anything
    playBlocked: function () {
      if (role !== "owner") return;
      blocked = true;
      showToast("Your browser blocked playback. Press Play to start.", "warning");
      kick(0);
    },
    // cast.js: may this page follow a speaker it found connected at page load?
    mayAdopt: function () {
      return role !== "remote" || !(device(view.active) || {}).alive;
    },
    // cast.js: playback moved to or from a speaker. `takeOver`: the user did it.
    castChanged: function (name, takeOver) {
      castName = name || "";
      holdUntil = 0;
      if (role === "off") return;
      if (castName && takeOver && role !== "owner") takeRole();
      else kick(100);
    },
  };

  /* ─────────────────────────────────── UI ─────────────────────────────────── */
  // The button itself belongs to cast.js, which adds the speakers to the menu.
  function renderStatus() {
    var remote = role === "remote";
    var d = remote ? device(view.active) : null;
    var text = !remote ? "" :
      !d || !d.alive ? activeName() + " isn’t answering" :
      (state.playing ? "Playing on " : state.blocked ? "Press Play on " : "Paused on ") + d.name + (d.cast ? " · " + d.cast : "");
    $(".deviceStatus").text(text).toggle(remote);
    if (window.castButton) castButton.render();
  }

  // castItem: the menu item for speakers, or null
  function menuItems(castItem) {
    var items = [{ header: "Play on" }];
    var current = role === "off" ? me : view.active;
    var mine = { id: me, name: myName(), cast: castName, alive: true, kind: inApp || isPhone ? "phone" : "computer" };
    [mine].concat(role === "off" ? [] : view.devices.filter(function (d) { return d.id !== me && d.alive; })).forEach(function (d) {
      var label = d.name + (d.id === me ? " (this device)" : "") + (d.cast ? " · " + d.cast : "");
      items.push({
        label: label,
        // While this device casts, the speaker has the check mark (castItem)
        icon: d.id === current && !(d.id === me && castName) ? "circle-check" : d.kind === "computer" ? "monitor" : "smartphone",
        run: function () {
          if (d.id !== current) transfer(d.id);
          else if (d.id === me && castName) castStop(); // from the speaker to this device
        },
      });
    });
    if (castItem) items.push(castItem);
    items.push("-", {
      label: "Play separately on this device", icon: separate ? "circle-check" : "unlink",
      disabled: suspended,
      run: function () { setSeparate(!separate); },
    }, {
      label: "Rename this device…", icon: "pencil",
      run: function () {
        playlistsUI.askText("Name of this device", myName(), function (name) {
          put(localStorage, NAME_KEY, name.trim().slice(0, 40));
          kick(0);
        });
      },
    });
    return items;
  }

  function setSeparate(on) {
    separate = on;
    put(localStorage, SEPARATE_KEY, on ? "1" : "0");
    if (on) turnOff(); else turnOn();
    showToast(on ? "This device now plays separately from your other devices."
                 : "This device shares playback with your other devices again.", "info");
  }

  $(document).on("click", ".playHereLink", function () {
    $(this).closest(".toast").remove();
    transfer(me);
  });

  document.addEventListener("visibilitychange", function () { if (!document.hidden) kick(0); });
  window.addEventListener("online", function () { kick(0); });
  window.addEventListener("pagehide", function () { if (role !== "off") bye(false); });
  window.addEventListener("pageshow", function (e) { if (e.persisted) { known = -1; published = null; kick(0); } });

  $(function () { // after js.php restored the player
    renderStatus();
    checkId(function () {
      ready = true;
      kick(0);
    });
  });
})();
