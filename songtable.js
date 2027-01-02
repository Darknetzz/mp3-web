/* ────────────────────────────────────────────────────────────────────────── */
/*                                 Song table                                 */
/* ────────────────────────────────────────────────────────────────────────── */
// The only file that talks to DataTables. Loaded in <head>, so its ready handler
// runs before the one in js.php, which reads the library from here. Columns come
// from window.songColumns (index.php); rows are objects keyed by column.
// Of a long list only the rows around the window are in the page; they are swapped
// while scrolling. Use rows() for all songs, and reveal() before looking for a <tr>.
//
// Events on #playlistTable:
//   songs:draw                              (event, scrolled) after the rows were (re)drawn;
//                                           scrolled: the list is the same
//   songs:click / songs:dblclick            (event, field, row, $cell)
window.songTable = (function () {
  "use strict";

  var VIEW_KEY = "songView";           // localStorage: "grid" or "list"
  var SORT_KEY = "songSort";           // localStorage: the library's sort, "field:dir" or ""
  var LAYOUT_KEY = "songTable";        // localStorage: the columns, without an account
  var SORTS    = [
    ["", "Folder order"],
    ["date:desc", "Recently added"],
    ["date:asc", "Oldest first"],
    ["title:asc", "Title A–Z"],
    ["title:desc", "Title Z–A"],
    ["name:asc", "Name A–Z"],
    ["name:desc", "Name Z–A"],
    ["duration:asc", "Shortest first"],
    ["duration:desc", "Longest first"]
  ];
  var BEST     = "best";               // in the sort menu, while searching
  var MARKS    = "table-active text-success songSelected plDropBefore plDropAfter";
  var MIN_ROWS = 100;                  // lists up to this long are drawn whole
  var NEAR     = 800;                  // px above and below the window that must be drawn,
  var AHEAD    = 1800;                 // and how far to draw when they aren't
  var body = null, checking = false, scrolled = null;
  var api = null, table = null, columns = [], grid = false;
  var sortSelect = null, currentSort = "", inLibrary = true, libraryRows = null;
  var sorted = {};                     // the last answer of sortedIds
  var prefs = {};                      // window.songTablePrefs (index.php)
  var unsaved = null, saveTimer = null, quiet = false;
  var searchBox = null, searched = ""; // the search as typed
  var query = null, scores = {};       // and parsed (songsearch.js), with each match's score
  var picked = false;                  // the user picked the sort; else a search shows the best matches first

  /* ─────────────────────────────── Sort values ────────────────────────────── */
  var LYRICS = ["synced", "plain", "instrumental", "none"]; // songs with lyrics first, not looked up last
  var sortValue = {
    lyrics: function (v) { return (LYRICS.indexOf(v) + 1) || 9; },
    number: function (v) { return parseFloat(v) || 0; },
    duration: function (v) {
      return String(v).split(":").reduce(function (acc, n) { return acc * 60 + (Number(n) || 0); }, 0);
    }
  };

  function columnDef(c) {
    var format = c.formatter ? window[c.formatter] : null;
    var toSort = sortValue[c.sort];
    return {
      data: c.field,
      name: c.field,
      defaultContent: "",
      visible: c.visible,
      orderable: c.sortable,
      searchable: false, // songsearch.js does it
      width: c.width ? c.width + "px" : null,
      className: c.className,
      type: toSort ? "num" : "string-utf8",
      // Sort uses the plain value, not the formatted markup
      render: function (value, type, row) {
        if (type === "display") return format ? format(value, row) : value;
        if (type === "sort" && toSort) return toSort(value);
        return value;
      },
      createdCell: function (td) { td.setAttribute("data-field", c.field); }
    };
  }

  // Position in `columns`, which is the order the page came with. Columns can be
  // moved, so DataTables may have it somewhere else: see position and fieldAt.
  function indexOf(field) {
    return columns.findIndex(function (c) { return c.field === field; });
  }
  function position(field) {
    return !api || indexOf(field) === -1 ? indexOf(field) : api.column(field + ":name").index();
  }
  function fieldAt(i) { return api.column(i).dataSrc(); }
  function orderFor(sort) {
    var i = sort ? position(sort.field) : -1;
    return i === -1 ? [] : [[i, sort.dir === "desc" ? "desc" : "asc"]];
  }

  /* ────────────────────────────── Saved layout ────────────────────────────── */
  // The shown columns, their order and the library's sort are saved to the
  // user's account (songcolumns.php), which has them in the page already.
  // Without an account they are kept in the browser.
  function saveLayout(changes) {
    if (!prefs.account) {
      try {
        localStorage.setItem(LAYOUT_KEY, JSON.stringify($.extend(JSON.parse(localStorage.getItem(LAYOUT_KEY) || "{}"), changes)));
      } catch (e) {}
      return;
    }
    unsaved = $.extend(unsaved || {}, changes);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(sendLayout, 400);
  }
  function sendLayout() {
    clearTimeout(saveTimer);
    if (!unsaved) return;
    var body = new URLSearchParams({ action: "setTablePrefs", csrf_token: csrfToken, prefs: JSON.stringify(unsaved) });
    unsaved = null;
    // keepalive: also gets there when the page is closing
    fetch(apiURL, { method: "POST", body: body, keepalive: true }).catch(function () {});
  }
  function columnsChanged() {
    if (quiet) return;
    var visible = {};
    columns.forEach(function (c) { if (c.switchable) visible[c.field] = api.column(c.field + ":name").visible(); });
    saveLayout({ order: api.columns().dataSrc().toArray(), visible: visible });
  }
  // Change columns without saving it as the user's choice.
  function applyColumns(order, visible) {
    quiet = true;
    if (order) {
      var known = order.filter(function (f) { return indexOf(f) !== -1; });
      columns.forEach(function (c) { if (known.indexOf(c.field) === -1) known.push(c.field); });
      api.colReorder.order(known.map(indexOf), true);
    }
    columns.forEach(function (c) {
      if (c.switchable && c.field in visible) api.column(c.field + ":name").visible(visible[c.field]);
    });
    quiet = false;
  }
  function restoreBrowserLayout() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "null"); } catch (e) {}
    if (saved) applyColumns(saved.order, saved.visible || {});
  }
  function resetColumns() {
    applyColumns(prefs.defaults.order, prefs.defaults.visible);
    saveLayout({ order: null, visible: null });
  }

  /* ───────────────────────────── Moving columns ───────────────────────────── */
  // Drag a header: a line shows where the column goes, and it moves there on release.
  // ColReorder's own dragging moves it past every column on the way, and renders all
  // the drawn rows again each time. The cover stays first.
  function dragColumns(e) {
    var th = e.target.closest("th[data-field]");
    if (!th || th.getAttribute("data-field") === "cover" || e.button !== 0 || !e.isPrimary) return;
    var field = th.getAttribute("data-field"), startX = e.clientX, startY = e.clientY;
    var box = th.getBoundingClientRect(), ghost = null, line = null, to = null;
    var pointer = e.pointerId; // not a second finger

    function start() {
      ghost = $('<div class="colGhost">').text($(th).text().trim() || th.title || "⋯").css({ width: box.width, height: box.height });
      line = $('<div class="colDropLine">');
      $("body").addClass("colDragging").append(ghost, line);
      $(body).find('> tr > td[data-field="' + field + '"]').addClass("colMoving");
    }
    function move(e) {
      if (e.pointerId !== pointer) return;
      if (!ghost) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 5) return; // a click: sort
        start();
      }
      ghost.css({ left: e.clientX - startX + box.left, top: e.clientY - startY + box.top });
      // Without those style.css hides on phones
      var heads = $(table.tHead).find("th[data-field]").not('[data-field="cover"]').get()
        .filter(function (h) { return h.offsetWidth > 0; });
      var rects = heads.map(function (h) { return h.getBoundingClientRect(); });
      var gap = rects.filter(function (r) { return r.left + r.width / 2 < e.clientX; }).length;
      var from = heads.indexOf(th), stays = gap === from || gap === from + 1;
      to = null;
      if (!stays) {
        // The place among all columns, also the hidden ones, once this one is taken out
        var last = gap === heads.length;
        var next = position(heads[last ? gap - 1 : gap].getAttribute("data-field")) + (last ? 1 : 0);
        to = next > position(field) ? next - 1 : next;
      }
      line.toggle(!stays).css({
        left: gap < heads.length ? rects[gap].left : rects[gap - 1].right,
        top: rects[0].top,
        height: Math.max(0, Math.min(table.getBoundingClientRect().bottom, window.innerHeight) - rects[0].top)
      });
    }
    function end(e) {
      if (e.type !== "keydown" && e.pointerId !== pointer) return;
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", end);
      document.removeEventListener("pointercancel", end);
      document.removeEventListener("keydown", cancel, true);
      if (!ghost) return;
      ghost.add(line).remove();
      $("body").removeClass("colDragging");
      $(body).find(".colMoving").removeClass("colMoving");
      // The click that follows would sort
      var noClick = function (e) { e.stopPropagation(); e.preventDefault(); };
      window.addEventListener("click", noClick, true);
      // After Escape the button is still down, so the click comes later
      var released = ["pointerup", "pointercancel"];
      var allow = function (e) {
        if (e.pointerId !== pointer) return;
        released.forEach(function (type) { window.removeEventListener(type, allow); });
        setTimeout(function () { window.removeEventListener("click", noClick, true); }, 50);
      };
      if (e.type === "keydown") released.forEach(function (type) { window.addEventListener(type, allow); });
      else allow(e);
      if (e.type === "pointerup" && to !== null) api.colReorder.move(position(field), to);
    }
    function cancel(e) {
      if (e.key !== "Escape" || !ghost) return;
      e.preventDefault();
      e.stopPropagation();
      end(e);
    }
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", end);
    document.addEventListener("pointercancel", end);
    document.addEventListener("keydown", cancel, true);
  }

  /* ─────────────────────────────── Sort menu ──────────────────────────────── */
  // The select and the column headers set the same order. A sort picked in the
  // library is remembered; a playlist always opens in its own order.
  function parseSort(key) {
    var p = String(key).split(":");
    return { field: p[0], dir: p[1] };
  }
  function sortKey() {
    var o = api.order().filter(function (o) { return !!o[1]; })[0];
    return o ? fieldAt(o[0]) + ":" + o[1] : "";
  }
  function saveSort(key) {
    prefs.sort = key;
    if (prefs.account) saveLayout({ sort: key });
    else try { localStorage.setItem(SORT_KEY, key); } catch (e) {}
  }
  // The library's sort as the user last picked it, or null
  function savedSort() {
    var saved = prefs.sort;
    if (saved == null) try { saved = localStorage.getItem(SORT_KEY); } catch (e) {}
    return saved === "" || (saved && indexOf(parseSort(saved).field) !== -1) ? saved : null;
  }
  function librarySort() {
    var saved = savedSort();
    if (saved !== null) return parseSort(saved);
    return { field: $(table).attr("data-sort-name"), dir: $(table).attr("data-sort-order") };
  }
  function buildSortSelect() {
    sortSelect = $('<select class="form-select songSort" aria-label="Sort songs" title="Sort songs"></select>');
    SORTS.forEach(function (s) { sortSelect.append($("<option>").val(s[0]).text(s[1])); });
    sortSelect.on("change", function () {
      picked = this.value !== BEST;
      if (picked) {
        // Also when it's the default, which was there all along
        if (inLibrary && this.value === sortKey()) saveSort(this.value);
        api.order(orderFor(parseSort(this.value)));
      }
      api.draw();
    });
    return sortSelect[0];
  }
  function showSort() {
    var key = sortKey(), best = bestFirst();
    $(api.table().container()).toggleClass("songsBestFirst", best);
    sortSelect.find(".songSortBest").remove();
    if (query) $('<option class="songSortBest">').val(BEST).text("Best match").prependTo(sortSelect);
    sortSelect.find('option[value=""]').text(inLibrary ? "Folder order" : "Playlist order");
    sortSelect.find(".songSortOther").remove();
    // Sorted by a column that isn't in the menu (a click on its header)
    if (!SORTS.some(function (s) { return s[0] === key; })) {
      var sort = parseSort(key);
      var title = $(api.column(position(sort.field)).header()).text().trim();
      $('<option class="songSortOther">').val(key)
        .text(title + (sort.dir === "desc" ? " ↓" : " ↑")).appendTo(sortSelect);
    }
    sortSelect.val(best ? BEST : key);
  }
  function sortDrawn() {
    showSort();
    showCount();
  }
  // A click on a column header, or the menu, changed the sort: before the rows are filtered
  function sortChanged() {
    var key = sortKey();
    if (key === currentSort) return;
    currentSort = key;
    picked = true;
    if (inLibrary) saveSort(key);
  }

  /* ───────────────────────────────── Search ───────────────────────────────── */
  function bestFirst() { return !!query && !picked; }
  // Without a search, only a sort that isn't the list's own order counts as picked
  function resetPicked() { picked = !!(inLibrary ? savedSort() : sortKey()); }

  function buildSearch() {
    var box = $('<div class="dt-search songSearch"><span class="songCount" role="status"></span>' +
      '<input type="search" class="form-control form-control-sm" placeholder="Search" aria-label="Search songs" autocomplete="off" spellcheck="false" ' +
      'title="Search songs ( / ). Also artist:, album:, title:, folder:, year:1990-1999, lyrics:no, &quot;a phrase&quot; and -without"></div>');
    searchBox = box.find("input")
      .on("input", function () { search(this.value); })
      .on("keydown", function (e) {
        if (e.key !== "Escape" || e.originalEvent.isComposing) return;
        e.preventDefault();
        if (this.value) clearSearch(); else this.blur();
      });
    return box[0];
  }
  function search(text) {
    var parsed = songSearch.parse(text), before = query;
    searched = text;
    query = parsed.terms.length ? parsed : null;
    if (!before || !query) resetPicked(); // a sort picked while searching is for that search
    api.draw();
  }
  function clearSearch() {
    searchBox.val("").trigger("focus");
    search("");
  }
  // DataTables asks this for every row on every full draw
  function matches(text, row, i) {
    if (!query) return true;
    scores[i] = songSearch.score(row, query);
    return scores[i] >= 0;
  }
  // The rows are filtered, in the table's order. DataTables can't sort by something
  // that isn't a column, so its list of rows to show is sorted here.
  function rank() {
    if (bestFirst()) api.settings()[0].display.sort(function (a, b) { return scores[b] - scores[a]; });
  }
  // The best matches are shown first, whatever the table is sorted by: a click on a
  // header starts there, not at what follows a sort that isn't visible.
  function headerClicked(e) {
    if (e.type === "keypress" && e.which !== 13) return;
    var th = bestFirst() && e.target.closest("th[data-field]");
    if (!th || !columns[indexOf(th.getAttribute("data-field"))].sortable) return;
    api.order([]);
    currentSort = null; // so that the default sort counts as picked too
  }
  function showCount() {
    var info = api.page.info(), n = info.recordsDisplay;
    var text = query ? n + (n === 1 ? " song" : " songs") : "", count = searchBox.prev();
    if (count.text() !== text) count.text(text);
  }

  /* ──────────────────────────── Rows on demand ────────────────────────────── */
  // The songs in the page (index.php), as rows
  function pageRows() {
    var data = window.songData;
    delete window.songData;
    return data.rows.map(function (cells) {
      var row = $.extend({}, data.same);
      data.fields.forEach(function (f, i) { row[f] = cells[i]; });
      row.cover = data.cover.replace("{src}", function () { return row.cover; });
      return row;
    });
  }
  // How the drawn rows lie: cards per line (1 in the list) and the height of a line
  function lines() {
    var rows = body.rows, n = rows.length, perLine = 1;
    if (!n || !rows[0].hasAttribute("data-uniqueid")) return null;
    while (perLine < n && rows[perLine].offsetTop === rows[0].offsetTop) perLine++;
    var count = Math.ceil(n / perLine);
    var height = count > 1 ? (rows[n - 1].offsetTop - rows[0].offsetTop) / (count - 1) : rows[0].offsetHeight;
    return height > 0 ? { perLine: perLine, height: height } : null; // null: the table is hidden
  }
  // Room for the rows that aren't drawn (style.css), so that the scrollbar is right
  function setRoom(side, px) {
    body.classList.toggle("songs-" + side, px > 0);
    body.style.setProperty("--songs-" + side, px + "px");
  }
  function makeRoom() {
    // While scrolling, as measured before the draw: laying out the rows is slow
    var l = scrolled || lines(), info = api.page.info();
    setRoom("above", l ? info.start / l.perLine * l.height : 0);
    setRoom("below", l ? Math.ceil((info.recordsDisplay - info.end) / l.perLine) * l.height : 0);
  }
  // Draw at least these rows, without moving the ones in the window.
  function drawRows(from, to) {
    var l = lines(), info = api.page.info();
    if (!l) return;
    var step = l.perLine * 2; // start at a new line, and at an odd one: they are striped
    to = Math.min(to, info.recordsDisplay);
    from = Math.max(0, Math.min(from, to - 1));
    // DataTables starts at a multiple of the page length: find one that fits
    var length = Math.ceil(Math.max(MIN_ROWS, to - from) / step) * step;
    while (from - from % length + length < to) length += step;

    var anchor = Array.from(body.rows).find(function (tr) { return tr.getBoundingClientRect().bottom > 0; });
    var top = anchor && anchor.getBoundingClientRect().top;
    var focused = body.contains(document.activeElement) ? document.activeElement : null;
    scrolled = l;
    api.page.len(length).page(Math.floor(from / length)).draw("page");
    scrolled = null;
    if (focused && focused.isConnected) focused.focus({ preventScroll: true });
    // Lines differ in height in the grid, so the room above may be a bit off
    var moved = anchor && anchor.isConnected ? anchor.getBoundingClientRect().top - top : 0;
    if (Math.abs(moved) < 1) return;
    if (api.page.info().start) setRoom("above", Math.max(1, parseFloat(body.style.getPropertyValue("--songs-above")) - moved));
    else window.scrollBy({ top: moved, behavior: "instant" });
  }
  function drawVisible() {
    checking = false;
    var info = api.page.info(), l = lines();
    if (!l || (info.start === 0 && info.end === info.recordsDisplay)) return;
    var first = body.rows[0].getBoundingClientRect().top;
    var rowAt = function (y) {
      return Math.max(0, Math.min(info.recordsDisplay, info.start + Math.floor((y - first) / l.height) * l.perLine));
    };
    var bottom = window.innerHeight;
    if (rowAt(-NEAR) >= info.start && rowAt(bottom + NEAR) <= info.end) return;
    var from = rowAt(-AHEAD), to = Math.max(from, rowAt(bottom + AHEAD)) + l.perLine;
    // The browser ends a drag when its row leaves the page
    if (body.querySelector(".plDragging")) { from = Math.min(from, info.start); to = Math.max(to, info.end); }
    drawRows(from, to);
  }
  function checkVisible() {
    if (checking) return;
    checking = true;
    requestAnimationFrame(drawVisible);
  }

  function replaceRows(rows, order) {
    api.clear();
    api.rows.add(rows);
    api.order(order);
    currentSort = sortKey(); // not the user's choice, so don't save it
    resetPicked();
    api.draw();
  }

  function byId(id) {
    return function (idx, row) { return String(row.id).trim() === String(id); };
  }

  // Rows filtered out by a search keep their old marks, so clear them on every
  // draw; the listeners mark the playing and selected song again.
  function drawn() {
    $(table).find("> tbody > tr").removeClass(MARKS).children().removeClass(MARKS);
    makeRoom();
    $(table).trigger("songs:draw", [!!scrolled]);
    checkVisible();
  }

  /* ─────────────────────────────── List / Grid ────────────────────────────── */
  // Grid view is a class on the container, styled as cards in style.css. The name
  // and cover formatters render differently in it, so the rows are redrawn.
  function applyGrid() {
    $(api.table().container()).toggleClass("songGrid", grid);
  }
  function gridLabel() {
    var text = grid ? "List view" : "Grid view";
    return '<i class="lucide-i icon-' + (grid ? "list" : "layout-grid") + '" aria-hidden="true"></i>' +
           '<span class="visually-hidden">' + text + '</span>';
  }
  function setGrid(on) {
    grid = !!on;
    try { localStorage.setItem(VIEW_KEY, grid ? "grid" : "list"); } catch (e) {}
    applyGrid();
    api.button("grid:name").text(gridLabel());
    $(api.button("grid:name").node()).attr("title", grid ? "List view" : "Grid view");
    api.rows().invalidate("data").draw(false);
  }

  /* ──────────────────────────────── Set up ────────────────────────────────── */
  function init() {
    table = document.getElementById("playlistTable");
    if (!table || !window.songColumns) return;
    columns = window.songColumns;
    prefs = window.songTablePrefs;
    try { grid = localStorage.getItem(VIEW_KEY) === "grid"; } catch (e) {}

    var switchable = columns.filter(function (c) { return c.switchable; }).map(function (c) { return c.field + ":name"; });
    var showAll = function (on) {
      return function (e, dt) { dt.columns(switchable).visible(on); };
    };

    body = table.tBodies[0];
    api = new DataTable(table, {
      data: pageRows(),
      columns: columns.map(columnDef),
      order: orderFor(librarySort()),
      paging: true, // the page is what's around the window: see drawRows
      pageLength: MIN_ROWS,
      info: false,
      autoWidth: false,
      colReorder: { enable: false }, // dragging: see dragColumns
      createdRow: function (tr, row) {
        $(tr).addClass("songrow hover-pointer").attr("data-uniqueid", String(row.id).trim());
      },
      language: {
        emptyTable: "No songs here",
        zeroRecords: 'No songs match your search. <button type="button" class="btn btn-sm ms-2 songSearchClear">Clear search</button>'
      },
      layout: {
        topStart: null,
        bottomStart: null,
        bottomEnd: null,
        topEnd: [
          buildSortSelect,
          buildSearch,
          {
            buttons: {
              buttons: [
                { name: "grid", text: gridLabel(), titleAttr: grid ? "List view" : "Grid view", action: function () { setGrid(!grid); } },
                {
                  extend: "collection",
                  text: '<i class="lucide-i icon-columns-3" aria-hidden="true"></i><span class="visually-hidden">Columns</span>',
                  titleAttr: "Columns",
                  align: "button-right",
                  buttons: [
                    { text: "Show all", action: showAll(true) },
                    { text: "Hide all", action: showAll(false) },
                    { text: "Reset columns", action: resetColumns }
                  ].concat(switchable.map(function (name) { return { extend: "columnToggle", columns: name }; }))
                }
              ]
            }
          }
        ]
      }
    });
    window.addEventListener("scroll", checkVisible, { passive: true });
    window.addEventListener("resize", function () { makeRoom(); checkVisible(); });
    applyGrid();
    if (!prefs.account) restoreBrowserLayout();
    drawn();
    currentSort = sortKey();
    resetPicked();
    showSort();
    // No columns: matches() doesn't use their text, and ColReorder 3.1.3 can't move a
    // column when it's null, the default (it stops halfway, on every mouse move)
    api.search.fixed("songs", matches, { columns: [] });
    api.on("order", sortChanged);
    api.on("search", rank);
    // Before DataTables, which listens on the headers
    ["click", "keypress"].forEach(function (type) { table.tHead.addEventListener(type, headerClicked, true); });
    $(table).on("click", ".songSearchClear", clearSearch);
    api.on("draw", function () { sortDrawn(); drawn(); });
    api.on("column-visibility columns-reordered", function () { columnsChanged(); drawn(); });
    // beforeunload comes before a reload asks for the page again; phones may only fire pagehide
    ["beforeunload", "pagehide"].forEach(function (type) { window.addEventListener(type, sendLayout); });

    table.tHead.addEventListener("pointerdown", dragColumns);

    ["click", "dblclick"].forEach(function (type) {
      $(table).on(type, "> tbody > tr[data-uniqueid] > td", function () {
        var row = api.row(this.parentNode).data();
        if (row) $(table).trigger("songs:" + type, [$(this).attr("data-field"), row, $(this)]);
      });
    });

    // Text trimmed with "…" shows in full as a tooltip
    $(table).on("mouseenter", "> tbody > tr[data-uniqueid] > td", function () {
      if (this.scrollWidth > this.clientWidth && !this.firstElementChild) this.title = this.textContent.trim();
      else this.removeAttribute("title");
    });
  }
  $(init);

  /* ─────────────────────────────── Public API ─────────────────────────────── */
  return {
    // The rows as shown: filtered by the search, in sort order.
    rows: function () {
      // Not api.rows(), which undoes rank()
      var settings = api.settings()[0];
      return settings.display.map(function (i) { return settings.data[i].data; });
    },
    // Draw this song's row, if it's in the view. Scroll to it at once: the next
    // frame draws what's around the window again.
    reveal: function (id) {
      var i = this.rows().findIndex(function (r) { return String(r.id) === String(id); });
      var info = api.page.info();
      if (i !== -1 && (i < info.start || i >= info.end)) drawRows(i, i + 1);
    },
    // Every row in its original (folder) order, whatever the sort and search.
    allRows: function () { return api.rows({ order: "index" }).data().toArray(); },
    // The library as last sorted on screen, or null if it hasn't been left yet.
    libraryRows: function () { return libraryRows; },
    // Show the library, sorted as last picked (or by the default_sort setting).
    loadLibrary: function (rows) {
      inLibrary = true;
      replaceRows(rows, orderFor(librarySort()));
    },
    // Show a playlist's rows in the given order.
    load: function (rows) {
      if (inLibrary) libraryRows = api.rows({ order: "applied" }).data().toArray();
      inLibrary = false;
      replaceRows(rows, []);
    },
    // The library's sort as "field:dir" ("" for folder order), also while a
    // playlist is shown.
    librarySortKey: function () {
      if (inLibrary) return sortKey();
      var s = librarySort();
      return s.field ? s.field + ":" + (s.dir === "desc" ? "desc" : "asc") : "";
    },
    // The ids of these rows in the given order, whatever the table shows. null
    // when it can't be sorted that way.
    sortedIds: function (rows, key) {
      var sort = parseSort(key), i = indexOf(sort.field);
      if (key !== "" && i === -1) return null;
      if (sorted.rows === rows && sorted.key === key) return sorted.ids;
      var list = rows.slice();
      if (key !== "") {
        var toSort  = sortValue[columns[i].sort];
        var compare = new Intl.Collator().compare;
        var values  = new Map(rows.map(function (r) {
          return [r, toSort ? toSort(r[sort.field]) : String(r[sort.field] == null ? "" : r[sort.field]).trim().toLowerCase()];
        }));
        var flip = sort.dir === "desc" ? -1 : 1;
        list.sort(function (a, b) {
          var x = values.get(a), y = values.get(b);
          return flip * (toSort ? x - y : compare(x, y));
        });
      }
      sorted = { rows: rows, key: key, ids: list.map(function (r) { return String(r.id); }) };
      return sorted.ids;
    },
    // Add new library rows. A playlist on screen is left alone.
    add: function (rows) {
      if (inLibrary) api.rows.add(rows).draw(false);
      else if (libraryRows) libraryRows = libraryRows.concat(rows);
    },
    remove: function (id) { api.rows(byId(id)).remove().draw(false); },
    // Redraw a song after its row object changed.
    update: function (id) { api.rows(byId(id)).invalidate("data").draw(false); },
    // The same, but the songs stay where they are, also when the change matters to the sort or
    // the search: what plays next follows the list.
    updateInPlace: function (ids) {
      ids.forEach(function (id) { api.rows(byId(id)).invalidate("data"); });
      api.draw("page");
    },
    // The same for many songs at once.
    updateAll: function (ids) {
      var changed = {};
      ids.forEach(function (id) { changed[id] = true; });
      api.rows(function (i, row) { return !!changed[row.id]; }).invalidate("data").draw(false);
    },
    // Used when the default_sort setting changes; replaces the library's remembered
    // sort ("" for folder order). A playlist on screen keeps its order.
    sortBy: function (field, dir) {
      var order = orderFor({ field: field, dir: dir });
      saveSort(order.length ? field + ":" + order[0][1] : "");
      if (!inLibrary) return;
      api.order(order);
      currentSort = sortKey();
      resetPicked();
      api.draw();
    },
    // Used when the default_table_cols setting changes; replaces the user's own
    // choice of columns, but not their order.
    showColumns: function (fields) {
      var visible = prefs.defaults.visible;
      columns.forEach(function (c) {
        if (c.switchable) visible[c.field] = fields.indexOf(c.field === "id" ? "#" : c.field) !== -1;
      });
      applyColumns(null, visible);
      saveLayout({ visible: null });
    },
    isSorted: function () { return api.order().some(function (o) { return !!o[1]; }); },
    search: function (text) {
      searchBox.val(text);
      search(text);
    },
    searchText: function () { return searched.trim(); },
    // Go to the search box. false when it already has focus or isn't on screen.
    focusSearch: function () {
      if (!searchBox || !searchBox[0].offsetParent || document.activeElement === searchBox[0]) return false;
      searchBox.trigger("focus").trigger("select");
      return true;
    },
    isGrid: function () { return grid; },
    setGrid: setGrid
  };
})();
