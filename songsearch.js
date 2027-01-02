/* ────────────────────────────────────────────────────────────────────────── */
/*                                 Song search                                */
/* ────────────────────────────────────────────────────────────────────────── */
// Which songs a search matches, and how well. Used by the song table and by the
// picker for a playlist's missing songs. Rows are those of songtable.js.
//
//   word word            every word must be somewhere in the song's text
//   "a phrase"           these words together
//   -word, !word         songs without it
//   artist: album: title: folder:     only in that field: artist:"daft punk"
//   year:1990-1999       also year:1994, year:1990- and year:-1999
//   lyrics:yes           also lyrics:no, synced, text, instrumental and unknown
//
// Case and accents don't matter: royksopp finds Röyksopp and Røyksopp, and the
// other way around.
window.songSearch = (function () {
  "use strict";

  // Where plain words are looked for, and how much a match there counts
  var WEIGHTS = { title: 10, artist: 9, album: 6, name: 5, year: 3, folder: 2, filename: 1 };
  var FIELDS  = Object.keys(WEIGHTS);
  var LETTERS = { "ø": "o", "æ": "ae", "œ": "oe", "ß": "ss", "ð": "d", "þ": "th", "đ": "d", "ł": "l", "ı": "i", "’": "'", "‘": "'", "–": "-", "—": "-" };
  var ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#039;": "'" };
  // What lyrics: finds, by the song's lyrics (lyricsState() in lyrics.php)
  var LYRICS = { synced: ["yes", "synced"], plain: ["yes", "text", "plain"], instrumental: ["instrumental"], none: ["no", "none"], "": ["no", "unknown"] };
  var TERM = /([-!]?)(?:(artist|album|title|year|folder|lyrics):\s*)?(?:["“”]([^"“”]*)["“”]|(\S+))/gi;

  var index = new WeakMap(); // row → { raw, text }: its text, ready to compare

  // The same text for letters that count as equal
  function fold(text) {
    return String(text).toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC")
      .replace(/[øæœßðþđłı’‘–—]/g, function (c) { return LETTERS[c]; });
  }
  // Rows have text as HTML, and the file name as in a URL
  function plain(row, field) {
    var value = row[field] == null ? "" : String(row[field]);
    if (field === "filename") {
      try { return decodeURIComponent(value.replace(/\+/g, " ")).split("/").pop(); } catch (e) { return value; }
    }
    return value.replace(/&(?:amp|lt|gt|quot|#039);/g, function (e) { return ENTITIES[e]; });
  }
  function textOf(row) {
    var known = index.get(row);
    // Rows are changed in place when a song is edited
    if (known && FIELDS.every(function (f) { return known.raw[f] === row[f]; })) return known.text;
    known = { raw: {}, text: {} };
    FIELDS.forEach(function (f) {
      known.raw[f] = row[f];
      known.text[f] = fold(plain(row, f)).trim();
    });
    index.set(row, known);
    return known.text;
  }

  // "1990-1999" as [1990, 1999]. A year that isn't complete is a range: 199 is the 1990s.
  function years(text) {
    var m = /^(\d{0,4})(-?)(\d{0,4})$/.exec(text);
    if (!m || !(m[1] || m[3])) return null;
    var from = m[1] ? +m[1].padEnd(4, "0") : 0;
    var last = m[2] ? m[3] : m[1];
    return [from, last ? +last.padEnd(4, "9") : 9999];
  }

  /** The search as { terms: [{ not, field, text, years }], whole }. */
  function parse(query) {
    var terms = [], words = [], m;
    TERM.lastIndex = 0;
    while ((m = TERM.exec(String(query)))) {
      var field = (m[2] || "").toLowerCase();
      var text = fold(m[3] !== undefined ? m[3] : m[4].replace(/["“”]/g, "")).trim();
      // Not finished typing ("artist:"), or the dash of "Artist - Title"
      if (!text || (m[3] === undefined && (/^[-!]$/.test(text) || (!field && /^(artist|album|title|year|folder|lyrics):$/.test(text))))) continue;
      terms.push({ not: !!m[1], field: field, text: text, years: field === "year" ? years(text) : null });
      if (!m[1] && !field) words.push(text);
    }
    return { terms: terms, whole: words.length > 1 ? words.join(" ") : "" };
  }

  // 0: not there. 1: inside a word, 2: a word starts with it, 3: so does the text, 4: it is the text
  function quality(text, part) {
    var at = text.indexOf(part);
    if (at === -1) return 0;
    if (at === 0) return text.length === part.length ? 4 : 3;
    for (; at !== -1; at = text.indexOf(part, at + 1)) {
      if (!/[\p{L}\p{N}]/u.test(text[at - 1])) return 2;
    }
    return 1;
  }
  function best(text, part) {
    return FIELDS.reduce(function (max, f) { return Math.max(max, quality(text[f], part) * WEIGHTS[f]); }, 0);
  }
  function termScore(text, term, row) {
    if (term.field === "lyrics") {
      return (LYRICS[row.lyrics || ""] || []).some(function (word) { return word.startsWith(term.text); }) ? 1 : 0;
    }
    if (term.field === "year") {
      var year = parseInt(text.year, 10);
      return term.years && year >= term.years[0] && year <= term.years[1] ? 1 : 0;
    }
    return term.field ? quality(text[term.field], term.text) * WEIGHTS[term.field] : best(text, term.text);
  }

  /** How well a row matches a parsed search, or -1 when it doesn't. */
  function score(row, search) {
    var text = textOf(row), sum = 0;
    for (var i = 0; i < search.terms.length; i++) {
      var points = termScore(text, search.terms[i], row);
      if (search.terms[i].not ? points : !points) return -1;
      sum += points;
    }
    // The words next to each other, as in a title, count most
    return search.whole ? sum + 5 * best(text, search.whole) : sum;
  }

  /** The matching rows, best first; equally good ones stay in order. */
  function find(rows, query) {
    var search = parse(query);
    if (!search.terms.length) return [];
    return rows.map(function (row) { return { row: row, score: score(row, search) }; })
      .filter(function (r) { return r.score >= 0; })
      .sort(function (a, b) { return b.score - a.score; })
      .map(function (r) { return r.row; });
  }

  /** A name (of an artist, say) as a search for its words, whatever is in it. */
  function literal(name) {
    return String(name).replace(/["“”]/g, " ").trim().split(/\s+/).map(function (word) {
      return /^[-!]./.test(word) || /^(artist|album|title|year|folder|lyrics):/i.test(word) ? '"' + word + '"' : word;
    }).join(" ");
  }

  return { parse: parse, score: score, find: find, literal: literal };
})();
