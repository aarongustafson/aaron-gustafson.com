import assert from "node:assert/strict";
import { test } from "node:test";
import filters from "../../_11ty/filters.js";

test("toSentenceList joins one, two, and several names", () => {
	const names = (...list) => list.map((name) => ({ name }));
	assert.equal(filters.toSentenceList(names("A")), "A");
	assert.equal(filters.toSentenceList(names("A", "B")), "A and B");
	assert.equal(filters.toSentenceList(names("A", "B", "C")), "A, B, and C");
	const three = names("A", "B", "C");
	filters.toSentenceList(three);
	assert.deepEqual(three, names("A", "B", "C"));
});

test("toSentenceList links entries that have a URL", () => {
	assert.equal(
		filters.toSentenceList({ name: "A", url: "https://example.com/" }),
		'<a href="https://example.com/">A</a>',
	);
});

test("demote_headings shifts levels, keeps attributes, and stops at h6", () => {
	assert.equal(
		filters.demote_headings('<h2 id="a">A</h2><h6>B</h6>', 2),
		'<h4 id="a">A</h4><h6>B</h6>',
	);
	assert.equal(filters.demote_headings("<h2>A</h2>", 0), "<h2>A</h2>");
});

test("past and future split entries by date and sort nearest first", () => {
	const events = ["2000-01-01", "2999-02-01", "2001-01-01", "2999-01-01"].map(
		(date) => ({ date }),
	);
	const dates = (list) => list.map(({ date }) => date);
	assert.deepEqual(dates(filters.past(events)), ["2001-01-01", "2000-01-01"]);
	assert.deepEqual(dates(filters.future(events)), ["2999-01-01", "2999-02-01"]);
});

test("required supports all-of and any-of field lists", () => {
	const items = [
		{ name: "A", content: { text: "x" } },
		{ name: " ", content: { html: "<p>x</p>" } },
		{ name: "C", content: {} },
	];
	assert.deepEqual(filters.required(items, "name && content"), [items[0]]);
	assert.deepEqual(
		filters.required([...items, { name: " ", content: {} }], "name || content"),
		items,
	);
});

test("gather matches both scalar and list properties", () => {
	const items = [{ tag: "a" }, { tag: ["b", "a"] }, { tag: "ab" }, {}];
	assert.deepEqual(filters.gather(items, "tag", "a"), items.slice(0, 2));
});

test("filterTo checks item and data properties against one or many values", () => {
	const items = [
		{ kind: "talk", data: {} },
		{ data: { kind: "book" } },
		{ data: {} },
	];
	assert.deepEqual(filters.filterTo(items, "kind", "book"), [items[1]]);
	assert.deepEqual(
		filters.filterTo(items, "kind", ["talk", "book"]),
		items.slice(0, 2),
	);
});

test("webmentionsByType accepts one type or a list", () => {
	const mentions = ["like-of", "repost-of", "in-reply-to"].map((type) => ({
		"wm-property": type,
	}));
	assert.deepEqual(filters.webmentionsByType(mentions, "like-of"), [
		mentions[0],
	]);
	assert.deepEqual(
		filters.webmentionsByType(mentions, ["like-of", "in-reply-to"]),
		[mentions[0], mentions[2]],
	);
});

test("related returns other items that share the tag", () => {
	const item = (fileSlug, tags) => ({
		fileSlug,
		data: tags ? { tags } : {},
	});
	const items = [
		item("current", ["css"]),
		item("other", ["css"]),
		item("unrelated", ["html"]),
		item("untagged"),
	];
	assert.deepEqual(filters.related(items, "/notebook/current/", "css"), [
		items[1],
	]);
});

test("date filters accept Date objects, ISO strings, and SQL strings", () => {
	for (const input of [
		new Date(2026, 2, 5, 12),
		"2026-03-05T12:00:00",
		"2026-03-05 12:00:00",
	]) {
		assert.equal(filters.readable_date(input), "05 Mar 2026");
		assert.equal(filters.ymd_date(input), "2026-03-05");
		assert.equal(filters.year(input), "2026");
		assert.match(filters.machine_date(input), /^2026-03-05T12:00:00/);
	}
});
