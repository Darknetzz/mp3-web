/* ──────────────────────────────────────────────────────────────────────────
 * Shared drag and drop (native HTML5 DnD) for every list that can be dragged:
 * song table rows, queue panel items and the playlist pills in the sidebar.
 *
 * dnd.sortable(root, itemSelector, opts) makes the matching items draggable
 * (delegated, so re-rendered items keep working) and shows a drop line
 * before/after the item under the pointer. opts:
 *   song(el)         → song id when the item is a song: while it is dragged,
 *                      dnd.song() returns it and body gets .plDraggingSong so
 *                      playlist pills can take it (see dnd.songDropTarget).
 *   text(el)         → text put on the clipboard-ish dataTransfer (Firefox
 *                      needs some data to start a drag); defaults to the song.
 *   canDrag(el)      → false to refuse the drag.
 *   canDrop(from,to) → false to refuse reordering onto `to`.
 *   horizontal()     → true when the items are laid out left to right.
 *   onStart(el) / onEnd() → around the drag (e.g. to hold re-renders).
 *   onDrop(from, to, after) → reorder: put `from` before/after `to`.
 *   touchHandle      → selector inside the item: with a finger or pen, the item is
 *                      dragged by this, at once. Browsers start their own drag only
 *                      after a long press, which is left to the item's menu.
 *
 * dnd.songDropTarget(root, selector, onDrop(id, el)) makes elements accept
 * a song dragged from any sortable list.
 *
 * dnd.fileDropTarget(root, selector, onDrop(files, el), enabled(el)) makes
 * elements accept files (not just images) dragged in from outside the page.
 *
 * dnd.imageDropTarget(el, onFile(file), enabled(), other) makes an element accept an
 * image file dragged in from outside the page (Dropzone.js). `el` must stay in
 * the page: attach it to a container whose content is re-rendered, not to the
 * cover itself. It has .dz-drag-hover while an image is over it.
 * other: { onDrop(files), enabled() } takes files that aren't images.
 * ────────────────────────────────────────────────────────────────────────── */
window.dnd = (function () {
  "use strict";

  var DRAGGING = "plDragging", BEFORE = "plDropBefore", AFTER = "plDropAfter", TARGET = "plDropTarget";
  var songId = null;

  function dt(e) { return e.originalEvent.dataTransfer; }
  // The pointer moved off `el` itself (not just onto one of its children)
  function left(el, e) { return !el.contains(e.originalEvent.relatedTarget); }

  function sortable(root, sel, o) {
    o = o || {};
    var cur = null;
    root = $(root);

    function clearLine() { root.find("." + BEFORE + ", ." + AFTER).removeClass(BEFORE + " " + AFTER); }
    function end() {
      if (!cur) return;
      $(cur).removeClass(DRAGGING);
      cur = null;
      clearLine();
      if (songId !== null) {
        songId = null;
        $("body").removeClass("plDraggingSong");
        $("." + TARGET).removeClass(TARGET);
      }
      if (o.onEnd) o.onEnd();
    }

    root
      .on("dragstart", sel, function (e) {
        if (cur || (o.canDrag && !o.canDrag(this))) { e.preventDefault(); return; }
        cur = this;
        var id = o.song ? o.song(this) : null;
        if (id != null) {
          songId = String(id);
          $("body").addClass("plDraggingSong");
        }
        dt(e).effectAllowed = id != null ? "copyMove" : "move";
        dt(e).setData("text/plain", o.text ? o.text(this) : (songId || ""));
        $(this).addClass(DRAGGING);
        if (o.onStart) o.onStart(this);
      })
      .on("dragover", sel, function (e) {
        if (!cur || cur === this || !o.onDrop || (o.canDrop && !o.canDrop(cur, this))) return;
        e.preventDefault();
        dt(e).dropEffect = "move";
        var r = this.getBoundingClientRect(), ev = e.originalEvent;
        var after = o.horizontal && o.horizontal()
          ? ev.clientX > r.left + r.width / 2
          : ev.clientY > r.top + r.height / 2;
        root.find(sel).not(this).removeClass(BEFORE + " " + AFTER);
        $(this).toggleClass(AFTER, after).toggleClass(BEFORE, !after);
      })
      .on("dragleave", sel, function (e) {
        if (left(this, e)) $(this).removeClass(BEFORE + " " + AFTER);
      })
      .on("drop", sel, function (e) {
        if (!cur) return;
        e.preventDefault();
        var from = cur, to = this, after = $(this).hasClass(AFTER), ok = $(this).is("." + BEFORE + ", ." + AFTER);
        end();
        if (ok && from !== to) o.onDrop(from, to, after);
      })
      .on("dragend", sel, end);

    if (o.touchHandle) touchSort(root, sel, o);
  }

  // Reordering with a finger or pen: the item follows it, and the others make room.
  function touchSort(root, sel, o) {
    var EDGE = 56, MAX_STEP = 14; // px from the list's edge where it scrolls, px per frame
    // The drag: {item, id, y, startY, box, startTop, height, others: [{el, top, bottom}], from, at, frame}.
    // `from` and `at`: how many of the others come before the item, at first and now.
    var t = null;

    function scrollBox(el) {
      for (var e = el.parentElement; e; e = e.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
      }
      return document.scrollingElement;
    }
    function begin(item, ev) {
      var box = scrollBox(item), top = box.scrollTop;
      var items = root.find(sel).get().filter(function (el) { return el === item || !o.canDrop || o.canDrop(item, el); });
      var others = items.filter(function (el) { return el !== item; }).map(function (el) {
        var r = el.getBoundingClientRect();
        return { el: el, top: r.top + top, bottom: r.bottom + top };
      });
      var from = items.indexOf(item);
      t = { item: item, id: ev.pointerId, y: ev.clientY, startY: ev.clientY, box: box, startTop: top,
            height: item.getBoundingClientRect().height, others: others, from: from, at: from };
    }
    function update() {
      var y = t.y + t.box.scrollTop;
      t.item.style.transform = "translateY(" + (y - t.startY - t.startTop) + "px)";
      t.at = t.others.filter(function (r) { return y > (r.top + r.bottom) / 2; }).length;
      t.others.forEach(function (r, i) {
        var shift = i >= t.at && i < t.from ? t.height : i < t.at && i >= t.from ? -t.height : 0;
        r.el.style.transform = shift ? "translateY(" + shift + "px)" : "";
      });
    }
    function frame() {
      if (!t) return;
      update();
      var n = t.others.length, box = t.box.getBoundingClientRect(), step = 0;
      if (n) {
        var up = box.top + EDGE - t.y, down = t.y - (box.bottom - EDGE), top = t.box.scrollTop;
        // Not past the items it can go to
        if (up > 0 && t.others[0].top - top < box.top + EDGE) step = -up;
        else if (down > 0 && t.others[n - 1].bottom - top > box.bottom - EDGE) step = down;
      }
      if (step) t.box.scrollTop += Math.max(-1, Math.min(1, step / EDGE)) * MAX_STEP;
      t.frame = requestAnimationFrame(frame);
    }
    function finish(drop) {
      if (!t) return;
      if (drop) update();
      var d = t;
      t = null;
      cancelAnimationFrame(d.frame);
      root.removeClass("plTouchSorting");
      $(d.item).removeClass("plTouchDragging");
      d.item.style.transform = "";
      d.others.forEach(function (r) { r.el.style.transform = ""; });
      if (o.onEnd) o.onEnd();
      if (!drop || d.at === d.from) return;
      var last = d.at === d.others.length;
      o.onDrop(d.item, d.others[last ? d.at - 1 : d.at].el, last);
    }

    root
      .on("pointerdown", sel, function (e) {
        this.setAttribute("draggable", e.originalEvent.pointerType === "mouse" ? "true" : "false");
      })
      .on("pointerdown", o.touchHandle, function (e) {
        var ev = e.originalEvent, item = $(this).closest(sel)[0];
        if (t || !item || ev.pointerType === "mouse" || (o.canDrag && !o.canDrag(item))) return;
        begin(item, ev);
        this.setPointerCapture(ev.pointerId);
        root.addClass("plTouchSorting");
        $(item).addClass("plTouchDragging");
        if (o.onStart) o.onStart(item);
        t.frame = requestAnimationFrame(frame);
      })
      .on("pointermove", o.touchHandle, function (e) {
        if (t && e.originalEvent.pointerId === t.id) t.y = e.originalEvent.clientY;
      })
      .on("pointerup", o.touchHandle, function (e) {
        if (!t || e.originalEvent.pointerId !== t.id) return;
        t.y = e.originalEvent.clientY;
        finish(true);
      })
      .on("pointercancel lostpointercapture", o.touchHandle, function (e) {
        if (t && e.originalEvent.pointerId === t.id) finish(false);
      })
      // Holding the finger still is not a long press
      .on("contextmenu", o.touchHandle, function (e) {
        if (t) { e.preventDefault(); e.stopPropagation(); }
      });
  }

  function songDropTarget(root, sel, onDrop) {
    $(root)
      .on("dragover", sel, function (e) {
        if (songId === null) return;
        e.preventDefault();
        dt(e).dropEffect = "copy";
        $("." + TARGET).not(this).removeClass(TARGET);
        $(this).addClass(TARGET);
      })
      .on("dragleave", sel, function (e) {
        if (left(this, e)) $(this).removeClass(TARGET);
      })
      .on("drop", sel, function (e) {
        if (songId === null) return;
        e.preventDefault();
        var id = songId;
        $(this).removeClass(TARGET);
        onDrop(id, this);
        // dragend on the source cleans up the rest
      });
  }

  // Files from outside the page that aren't all images. Browsers may hide what is
  // dragged until the drop; then it counts as a file. Takes native events.
  function otherFiles(e) {
    var data = e.dataTransfer;
    if (songId !== null || !data || Array.from(data.types).indexOf("Files") === -1) return false;
    var items = Array.from(data.items || []);
    return !items.length || items.some(function (i) { return i.type.indexOf("image/") !== 0; });
  }
  function hasImage(e) {
    return Array.from(e.dataTransfer.files).some(function (f) { return f.type.indexOf("image/") === 0; });
  }
  function fileOver(e, el) {
    e.preventDefault();
    e.stopPropagation(); // js.php refuses files everywhere else
    e.dataTransfer.dropEffect = "copy";
    $("." + TARGET).not(el).removeClass(TARGET);
    $(el).addClass(TARGET);
  }
  function fileDrop(e, el, onDrop) {
    e.preventDefault();
    e.stopPropagation();
    $(el).removeClass(TARGET);
    var files = Array.from(e.dataTransfer.files);
    if (files.length) onDrop(files, el);
  }
  function fileDropTarget(root, sel, onDrop, enabled) {
    $(root)
      .on("dragover", sel, function (e) {
        if (otherFiles(e.originalEvent) && enabled(this)) fileOver(e.originalEvent, this);
      })
      .on("dragleave", sel, function (e) {
        if (left(this, e)) $(this).removeClass(TARGET);
      })
      .on("drop", sel, function (e) {
        if (otherFiles(e.originalEvent) && enabled(this)) { e.stopPropagation(); fileDrop(e.originalEvent, this, onDrop); }
      });
  }

  function imageDropTarget(el, onFile, enabled, other) {
    el = $(el)[0];
    if (!el || !window.Dropzone) return;
    // Capture, and before Dropzone's own listeners: it would take any drag
    ["dragenter", "dragover", "drop"].forEach(function (type) {
      el.addEventListener(type, function (e) {
        var types = e.dataTransfer ? Array.from(e.dataTransfer.types) : [];
        var files = songId === null && types.indexOf("Files") !== -1;
        if (files && other && other.enabled() && otherFiles(e) && (type !== "drop" || !hasImage(e))) {
          e.stopImmediatePropagation();
          if (type === "drop") fileDrop(e, el, other.onDrop); else fileOver(e, el);
          return;
        }
        if (files && enabled()) return;
        e.stopImmediatePropagation();
        if (!files) return;
        e.preventDefault(); // or the browser leaves the page to open the file
        e.dataTransfer.dropEffect = "none";
      }, true);
    });
    if (other) el.addEventListener("dragleave", function (e) {
      if (!el.contains(e.relatedTarget)) $(el).removeClass(TARGET);
    });
    // Dropzone takes the drop and checks the file; the caller does the upload.
    new Dropzone(el, {
      url: apiURL,
      clickable: false,
      disablePreviews: true,
      createImageThumbnails: false,
      autoQueue: false,
      autoProcessQueue: false,
      maxFiles: 1,
      maxFilesize: 40, // MiB; imagecrop.js shrinks it before the upload
      acceptedFiles: "image/jpeg,image/png,image/gif,image/webp",
      dictInvalidFileType: "Choose a JPEG, PNG, GIF or WebP image.",
      dictFileTooBig: "That image is too large (max {{maxFilesize}} MB).",
      dictMaxFilesExceeded: "Drop one image at a time.",
      accept: function (file, done) { done(); onFile(file); },
      init: function () {
        this.on("drop", function () { this.removeAllFiles(true); }); // forget the last drop
        this.on("error", function (file, message) { showToast(message, "danger"); });
      }
    });
  }

  return {
    sortable: sortable,
    songDropTarget: songDropTarget,
    fileDropTarget: fileDropTarget,
    imageDropTarget: imageDropTarget,
    song: function () { return songId; }
  };
})();
