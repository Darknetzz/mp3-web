import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const code = readFileSync(new URL("../timeago.js", import.meta.url), "utf8");
const NOW = new Date(2026, 11, 21, 12, 0, 0);
const window = {};
class FakeDate extends Date { constructor(...a) { a.length ? super(...a) : super(NOW); } }
new Function("window", "Date", "document", code.replaceAll("relTime.refresh", "window.relTime.refresh"))(window, FakeDate, undefined);
const text = (v) => window.relTime(v).replace(/<[^>]+>/g, "");
const ago = (secs) => NOW / 1000 - secs;

test("timestamps", () => {
  for (const [secs, want] of [
    [0, "just now"], [-20, "just now"], [60, "1 minute ago"], [3599, "59 minutes ago"], [3600, "1 hour ago"],
    [23 * 3600, "23 hours ago"], [25 * 3600, "yesterday"], [47 * 3600, "2 days ago"], [29 * 86400, "29 days ago"],
    [31 * 86400, "1 month ago"], [364 * 86400, "11 months ago"], [366 * 86400, "1 year ago"], [-7200, "in 2 hours"],
  ]) assert.equal(text(ago(secs)), want, String(secs));
  assert.equal(text(new Date(ago(7200) * 1000).toISOString()), "2 hours ago");
});

test("dates without a time", () => {
  for (const [date, want] of [
    ["2026-12-21", "today"], ["2026-12-20", "yesterday"], ["2026-12-22", "tomorrow"], ["2014-05-02", "12 years ago"],
    ["2026-12", "this month"], ["2026-10", "2 months ago"], ["2014-05", "12 years ago"],
  ]) assert.equal(text(date), want, date);
});

test("the full date is the tooltip, and no date gives nothing", () => {
  assert.match(window.relTime(ago(0)), /datetime="[^"]+Z" title="[^"]*2026[^"]*"/);
  for (const v of [0, null, undefined, "", "nonsense"]) assert.equal(window.relTime(v), "");
});
