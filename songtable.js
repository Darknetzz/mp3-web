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
  var MARKS    = "table-active text-success songSelected plDropBefore plDropAfter";
  var api = null, table = null, columns = [], grid = false;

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

  function indexOf(field) {
    return columns.findIndex(function (c) { return c.field === field; });
  }
  function orderFor(sort) {
    var i = sort ? indexOf(sort.field) : -1;
    return i === -1 ? [] : [[i, sort.dir === "desc" ? "desc" : "asc"]];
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
    try { grid = localStorage.getItem(VIEW_KEY) === "grid"; } catch (e) {}

    var switchable = [];
    columns.forEach(function (c, i) { if (c.switchable) switchable.push(i); });
    var showAll = function (on) {
      return function (e, dt) { dt.columns(switchable).visible(on); };
    };

    api = new DataTable(table, {
      columns: columns.map(columnDef),
      order: orderFor({ field: $(table).attr("data-sort-name"), dir: $(table).attr("data-sort-order") }),
      paging: false,
      info: false,
      autoWidth: false,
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
                    { extend: "columnsToggle", columns: switchable }
                  ]
                }
              ]
            }
          }
        ]
      }
    });
    applyGrid();
    drawn();
    api.on("draw", drawn);
    api.on("column-visibility", drawn);

    ["click", "dblclick"].forEach(function (type) {
      $(table).on(type, "> tbody > tr[data-uniqueid] > td", function () {
        var row = api.row(this.parentNode).data();
        if (row) $(table).trigger("songs:" + type, [$(this).attr("data-field"), row, $(this)]);
      });
    });
  }
  $(init);

  /* ─────────────────────────────── Public API ─────────────────────────────── */
  return {
    // The rows as shown: filtered by the search, in sort order.
    rows: function () {
      return api.rows({ search: "applied", order: "applied" }).data().toArray();
    },
    // Show other rows; without `sort` ({field, dir}) they keep the given order.
    load: function (rows, sort) {
      api.clear();
      api.rows.add(rows);
      api.order(orderFor(sort)).draw();
    },
    remove: function (id) { api.rows(byId(id)).remove().draw(false); },
    // Redraw a song after its row object changed.
    update: function (id) { api.rows(byId(id)).invalidate("data").draw(false); },
    sortBy: function (field, dir) { api.order(orderFor({ field: field, dir: dir })).draw(); },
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
