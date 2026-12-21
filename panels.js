/* ──────────────────────────────────────────────────────────────────────────
 * Layout of the side panels on the right: queue, lyrics and song info.
 *
 * Two open panels share one column, split in half. On wide windows a third one
 * fits too: the panel picked in the "side_column" setting (data-side-column on
 * <body>) then moves to a full-height column of its own. When there is no room,
 * the panel that was opened longest ago closes.
 *
 * Each panel registers itself and reports when it opens or closes. The result
 * is data-slot on the panels and data-panel-cols on <body>, see style.css.
 * ────────────────────────────────────────────────────────────────────────── */
(function () {
  "use strict";

  var STACK_ORDER = ["songinfo", "lyrics", "queue"]; // top to bottom
  var twoFit = window.matchMedia("(min-width: 577px) and (min-height: 600px)");
  var threeFit = window.matchMedia("(min-width: 1600px) and (min-height: 600px)");
  var panels = {}; // name → { el, close }
  var open = [];   // names, in the order they were opened

  function limit() {
    return threeFit.matches ? 3 : twoFit.matches ? 2 : 1;
  }
  function layout() {
    var column = STACK_ORDER.filter(function (name) { return open.indexOf(name) !== -1; });
    var side = null;
    if (column.length > 2) {
      side = document.body.dataset.sideColumn;
      if (column.indexOf(side) === -1) side = "queue";
      column.splice(column.indexOf(side), 1);
      panels[side].el.dataset.slot = "side";
    }
    column.forEach(function (name, i) {
      panels[name].el.dataset.slot = column.length === 1 ? "full" : i === 0 ? "top" : "bottom";
    });
    document.body.dataset.panelCols = side ? 2 : column.length ? 1 : 0;
  }
  // Close the oldest ones until the rest fits. opts go to their close().
  function makeRoom(opts) {
    while (open.length > limit()) panels[open.shift()].close(opts);
    layout();
  }
  // Not saved: they are open again after a reload in a larger window.
  function onResize() {
    makeRoom({ save: false });
  }
  twoFit.addEventListener("change", onResize);
  threeFit.addEventListener("change", onResize);

  window.sidePanels = {
    // close(opts) must hide the panel; opts.save === false: don't remember it
    register: function (name, el, close) {
      panels[name] = { el: el, close: close };
    },
    opened: function (name, opts) {
      open = open.filter(function (other) { return other !== name; });
      open.push(name);
      makeRoom(opts);
    },
    closed: function (name) {
      open = open.filter(function (other) { return other !== name; });
      layout();
    },
    layout: layout,
  };
})();
