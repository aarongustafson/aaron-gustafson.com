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
