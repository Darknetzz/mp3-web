/* ──────────────────────────────────────────────────────────────────────────
 * Album and artist images (libraryimages.php), shown for songs without their
 * own cover. For admins.
 *
 * libraryImages.row(entry)   HTML of one album or artist: its image, name and
 *                            buttons. Works anywhere on the page: in the song
 *                            editor (songedit.js) and in the dialog here
 * libraryImages.set(id, blob, options)  position an image, then upload it
 * libraryImages.droppedOn()  the row the last file was dropped on, or null
 * libraryImages.open()       the searchable dialog with every album and artist;
 *                            any [data-library-images] button opens it
 *
 * After a change "libraryimages:changed" is triggered on the document.
 *
 * Uses globals from js.php: apiURL, csrfToken, showToast, coverUrl, coverChanged,
 * findIndexByFilename, getSongByIndex, lucideIcon; also imageCrop and dnd.
 * ────────────────────────────────────────────────────────────────────────── */
window.libraryImages = (function () {
  "use strict";

  var BATCH = 60;       // rows drawn at a time
  var known = {};       // id → entry, of every row drawn
  var busy = false;

  function esc(str) {
    return $("<div>").text(str == null ? "" : String(str)).html().replace(/"/g, "&quot;");
  }

  /* ────────────────────────────────── Rows ───────────────────────────────── */
  function button(act, icon, label) {
    return '<button type="button" class="btn btn-sm btn-icon btn-ghost-secondary" data-lib="' + act + '" title="' + label + '" aria-label="' + label + '">' + lucideIcon(icon) + '</button>';
  }
  function row(e) {
    known[e.id] = e;
    var src = e.image ? "cover.php?image=" + e.id + "&size=sm&v=" + e.image : e.sample ? coverUrl(e.sample, "sm") : "";
    var songs = e.songs + (e.songs === 1 ? " song" : " songs");
    var sub = e.type === "album" ? ["Album", e.artist, songs] : ["Artist", songs];
    return '<div class="libImg" data-id="' + e.id + '">' +
      '<button type="button" class="coverThumb libImgThumb" data-lib="choose" title="Choose or drop an image" aria-label="Choose an image for ' + esc(e.name) + '">' +
        (src ? '<img class="coverImg' + (e.image ? "" : " libImgSample") + '" alt="" loading="lazy" decoding="async" src="' + esc(src) + '" onerror="this.hidden=true">' : "") +
      '</button>' +
      '<div class="libImgText"><div class="text-truncate" title="' + esc(e.name) + '">' + esc(e.name) + '</div>' +
        '<div class="small text-secondary text-truncate">' + esc(sub.filter(Boolean).join(" · ")) + '</div></div>' +
      '<div class="libImgButtons">' + button("choose", "upload", "Choose image") +
        (e.image ? button("adjust", "crop", "Move or zoom the image") + button("remove", "trash-2", "Remove image") : "") + '</div>' +
    '</div>';
  }

  /* ───────────────────────────────── Changes ─────────────────────────────── */
  // Messages: in the dialog when it is open, since it covers the toasts
  function say(text, type) {
    if (dialog.open) status.text(text).toggleClass("text-danger", type === "danger");
    else showToast(text, type);
  }
  function send(action, id, form) {
    form.append("action", action);
    form.append("csrf_token", csrfToken);
    form.append("id", id);
    busy = true;
    return $.ajax({ url: apiURL, type: "POST", data: form, processData: false, contentType: false, dataType: "json" })
      .then(function (res) {
        if (!res || res.status !== "success") return say((res && res.response) || "Something went wrong.", "danger");
        changed(id, res.data);
        say(res.response, "success");
      }, function () { say("Something went wrong.", "danger"); })
      .always(function () { busy = false; });
  }

  // Show the new covers everywhere: the table, the player, the panels and playlists
  function changed(id, data) {
    var rows = [];
    Object.keys(data.covers).forEach(function (song) {
      var i = findIndexByFilename(song);
      var r = i !== null ? getSongByIndex(i) : null;
      if (!r) return;
      r.cover = String(r.cover).replace(/src="[^"]*"/, 'src="' + esc(data.covers[song]) + '"');
      rows.push(r.id);
      coverChanged(song);
    });
    songTable.updateAll(rows);
    var shown = window.songInfoPanel && songInfoPanel.song();
    if (shown && data.covers[shown]) songInfoPanel.songEdited(shown);
    if (window.playlistsUI) playlistsUI.coversChanged();

    if (entries) {
      entries = entries.map(function (e) { return e.id === id ? data.entry : e; }).filter(Boolean);
      // Redraw what is on screen, also the samples; the filters apply again on the next search
      listEl.find(".libImg").each(function () {
        var e = entries.filter(function (x) { return x.id === $(this).data("id"); }, this)[0];
        if (e) $(this).replaceWith(row(e)); else $(this).remove();
      });
    }
    $(document).trigger("libraryimages:changed", [id]);
  }

  function set(id, blob, options) {
    if (busy || !blob) return;
    imageCrop.open(blob, options).then(function (picked) {
      if (!picked || busy) return;
      var form = new FormData();
      form.append("image", picked.image, "image.jpg");
      form.append("source", picked.source, "source.jpg");
      form.append("crop", picked.crop);
      if (dialog.open) say("Saving…", "info");
      send("setLibraryImage", id, form);
    });
  }

  var picking = null;   // id the file picker is open for
  var input = $('<input type="file" accept="image/jpeg,image/png,image/gif,image/webp" hidden>').appendTo(document.body);
  input.on("change", function () {
    var file = this.files && this.files[0];
    this.value = "";
    set(picking, file);
  });

  $(document).on("click", "[data-lib]", function () {
    var id = $(this).closest(".libImg").data("id"), e = known[id];
    if (busy || !e) return;
    switch ($(this).data("lib")) {
      case "choose":
        picking = id;
        input.trigger("click");
        break;
      case "adjust":
        imageCrop.load(apiURL + "?action=libraryImageSource&id=" + id).then(function (blob) {
          set(id, blob, { crop: e.crop, stored: true });
        }, function () { say("Could not load the image.", "danger"); });
        break;
      case "remove":
        send("removeLibraryImage", id, new FormData());
        break;
    }
  });

  /* ──────────────────────────────── Dropping ─────────────────────────────── */
  // The drop targets are the editor's form and the dialog; which row is it on?
  var dropRow = null;
  function rowOf(e) {
    return e.target.closest ? e.target.closest(".libImg") : null;
  }
  function mark(el) {
    $(".libImgOver").not(el).removeClass("libImgOver");
    $(el).addClass("libImgOver");
  }
  document.addEventListener("dragover", function (e) {
    var files = e.dataTransfer && Array.from(e.dataTransfer.types).indexOf("Files") !== -1;
    mark(files ? rowOf(e) : null);
  }, true);
  document.addEventListener("dragleave", function (e) { if (!e.relatedTarget) mark(null); }, true);
  document.addEventListener("drop", function (e) { dropRow = rowOf(e); mark(null); }, true);

  /* ───────────────────────────────── Dialog ──────────────────────────────── */
  var el = $(
    '<dialog class="libImgDialog" aria-labelledby="libImgTitle">' +
      '<div class="libImgHead"><h3 id="libImgTitle">Album and artist images</h3>' +
        '<button type="button" class="btn-close" aria-label="Close"></button></div>' +
      '<input type="search" class="form-control" placeholder="Search albums and artists" aria-label="Search albums and artists">' +
      '<div class="libImgFilters"><div class="btn-group" role="group" aria-label="Show">' +
          '<input type="radio" class="btn-check" name="libImgType" id="libImgAlbums" value="album" checked><label class="btn btn-sm" for="libImgAlbums">Albums</label>' +
          '<input type="radio" class="btn-check" name="libImgType" id="libImgArtists" value="artist"><label class="btn btn-sm" for="libImgArtists">Artists</label></div>' +
        '<label class="form-check mb-0"><input type="checkbox" class="form-check-input"><span class="form-check-label">Only without image</span></label></div>' +
      '<div class="libImgList"></div>' +
      '<div class="libImgStatus small text-secondary" role="status"></div>' +
    '</dialog>'
  ).appendTo(document.body);
  var dialog = el[0], listEl = el.find(".libImgList"), status = el.find(".libImgStatus"), search = el.find("[type=search]");
  var entries = null;   // every album and artist while the dialog is open
  var found = [], drawn = 0;

  function drawMore() {
    listEl.append(found.slice(drawn, drawn + BATCH).map(row).join(""));
    drawn += BATCH;
  }
  function filter() {
    if (!entries) return;
    var words = search.val().toLowerCase().split(/\s+/).filter(Boolean);
    var type = el.find("[name=libImgType]:checked").val(), without = el.find("[type=checkbox]").prop("checked");
    var hits = entries.filter(function (e) {
      var text = (e.name + " " + e.artist).toLowerCase();
      return !(without && e.image) && words.every(function (w) { return text.indexOf(w) !== -1; });
    });
    // How many of each match, so that a search shows where to look
    ["album", "artist"].forEach(function (t) {
      var n = hits.filter(function (e) { return e.type === t; }).length;
      el.find("[name=libImgType][value=" + t + "] + label").text((t === "album" ? "Albums" : "Artists") + " (" + n + ")");
    });
    found = hits.filter(function (e) { return e.type === type; });
    drawn = 0;
    listEl.empty().scrollTop(0);
    if (found.length) drawMore();
    else listEl.html('<div class="text-secondary p-3 text-center">Nothing found.</div>');
  }
  listEl.on("scroll", function () {
    if (drawn < found.length && this.scrollTop + this.clientHeight > this.scrollHeight - 300) drawMore();
  });
  search.on("input", filter);
  el.on("change", "[name=libImgType], [type=checkbox]", filter);
  el.find(".btn-close").on("click", function () { dialog.close(); });
  // The page's shortcuts (Space, arrows, Esc) must not see these keys
  el.on("keydown", function (e) { e.stopPropagation(); });
  dialog.addEventListener("close", function () { entries = null; listEl.empty(); });
  dnd.imageDropTarget(dialog, function (file) {
    if (dropRow) set($(dropRow).data("id"), file);
    else say("Drop the image on an album or artist.", "danger");
  }, function () { return !busy; });

  function open() {
    if (dialog.open) return;
    listEl.html('<div class="text-secondary p-3 text-center">Loading…</div>');
    status.text("").removeClass("text-danger");
    dialog.showModal();
    search.trigger("focus");
    $.getJSON(apiURL, { action: "libraryImages" }).done(function (res) {
      if (!dialog.open) return;
      if (!res || res.status !== "success") {
        listEl.empty();
        return say((res && res.response) || "Could not load the list.", "danger");
      }
      var compare = new Intl.Collator().compare;
      entries = res.data.entries.sort(function (a, b) { return compare(a.name, b.name) || compare(a.artist, b.artist); });
      filter();
    }).fail(function () {
      listEl.empty();
      say("Could not reach the server.", "danger");
    });
  }
  $(document).on("click", "[data-library-images]", open);

  return { row: row, set: set, open: open, droppedOn: function () { return dropRow; } };
})();
