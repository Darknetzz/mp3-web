/* ────────────────────────────────────────────────────────────────────────── */
/*                                 Song table                                 */
/* ────────────────────────────────────────────────────────────────────────── */
// The only file that talks to DataTables. Loaded in <head>, so its ready handler
// runs before the one in js.php, which reads the library from here. Columns come
// from window.songColumns (index.php); rows are objects keyed by column.
//
// Events on #playlistTable:
//   songs:draw                              after the rows were (re)drawn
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
  var MARKS    = "table-active text-success songSelected plDropBefore plDropAfter";
  var api = null, table = null, columns = [], grid = false;
  var sortSelect = null, currentSort = "", inLibrary = true, libraryRows = null;
  var sorted = {};                     // the last answer of sortedIds
  var prefs = {};                      // window.songTablePrefs (index.php)
  var unsaved = null, saveTimer = null, quiet = false;

  /* ─────────────────────────────── Sort values ────────────────────────────── */
  var sortValue = {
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
      searchable: c.searchable,
      width: c.width ? c.width + "px" : null,
      className: c.className,
      type: toSort ? "num" : "string-utf8",
      // Search and sort use the plain value, not the formatted markup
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
  function librarySort() {
    var saved = prefs.sort;
    if (saved == null) try { saved = localStorage.getItem(SORT_KEY); } catch (e) {}
    if (saved === "" || (saved && indexOf(parseSort(saved).field) !== -1)) return parseSort(saved);
    return { field: $(table).attr("data-sort-name"), dir: $(table).attr("data-sort-order") };
  }
  function buildSortSelect() {
    sortSelect = $('<select class="form-select songSort" aria-label="Sort songs" title="Sort songs"></select>');
    SORTS.forEach(function (s) { sortSelect.append($("<option>").val(s[0]).text(s[1])); });
    sortSelect.on("change", function () { api.order(orderFor(parseSort(this.value))).draw(); });
    return sortSelect[0];
  }
  function showSort() {
    var key = sortKey();
    sortSelect.find('option[value=""]').text(inLibrary ? "Folder order" : "Playlist order");
    sortSelect.find(".songSortOther").remove();
    // Sorted by a column that isn't in the menu (a click on its header)
    if (!SORTS.some(function (s) { return s[0] === key; })) {
      var sort = parseSort(key);
      var title = $(api.column(position(sort.field)).header()).text().trim();
      $('<option class="songSortOther">').val(key)
        .text(title + (sort.dir === "desc" ? " ↓" : " ↑")).appendTo(sortSelect);
    }
    sortSelect.val(key);
  }
  function sortDrawn() {
    var key = sortKey();
    if (key !== currentSort && inLibrary) saveSort(key);
    currentSort = key;
    showSort();
  }
  function replaceRows(rows, order) {
    api.clear();
    api.rows.add(rows);
    api.order(order);
    currentSort = sortKey(); // not the user's choice, so don't save it
    api.draw();
  }

  function byId(id) {
    return function (idx, row) { return String(row.id).trim() === String(id); };
  }

  // Rows filtered out by a search keep their old marks, so clear them on every
  // draw; the listeners mark the playing and selected song again.
  function drawn() {
    $(table).find("> tbody > tr").removeClass(MARKS).children().removeClass(MARKS);
    $(table).trigger("songs:draw");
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

    api = new DataTable(table, {
      columns: columns.map(columnDef),
      order: orderFor(librarySort()),
      paging: false,
      info: false,
      autoWidth: false,
      colReorder: { columns: function (i, data, th) { return th.getAttribute("data-field") !== "cover"; } },
      createdRow: function (tr, row) {
        $(tr).addClass("songrow hover-pointer").attr("data-uniqueid", String(row.id).trim());
      },
      language: {
        search: "",
        searchPlaceholder: "Search",
        emptyTable: "No matching records found",
        zeroRecords: "No matching records found"
      },
      layout: {
        topStart: null,
        bottomStart: null,
        bottomEnd: null,
        topEnd: [
          buildSortSelect,
          "search",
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
    applyGrid();
    if (!prefs.account) restoreBrowserLayout();
    drawn();
    currentSort = sortKey();
    showSort();
    api.on("draw", function () { sortDrawn(); drawn(); });
    api.on("column-visibility columns-reordered", function () { columnsChanged(); drawn(); });
    // beforeunload comes before a reload asks for the page again; phones may only fire pagehide
    ["beforeunload", "pagehide"].forEach(function (type) { window.addEventListener(type, sendLayout); });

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
      return api.rows({ search: "applied", order: "applied" }).data().toArray();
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
      if (inLibrary) api.order(order).draw();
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
      api.search(text).draw();
      $(api.table().container()).find(".dt-search input").val(text);
    },
    searchText: function () { return api.search(); },
    isGrid: function () { return grid; },
    setGrid: setGrid
  };
})();
