import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import GetSVGContents from "eleventy-plugin-svg-contents/src/getSvgContents.js";
import svgContents from "../../_11ty/svg-contents.js";

function setup() {
	let filter;
	let beforeBuild;
	svgContents({
		on: (_event, callback) => (beforeBuild = callback),
		addFilter: (_name, callback) => (filter = callback),
	});
	return { filter, beforeBuild };
}

test("svgContents matches the upstream plugin output", () => {
	const { filter } = setup();
	const file = "/src/static/i/icons/book.svg";
	for (const className of [undefined, "", "icon"]) {
		const expected = new GetSVGContents(file, className).getSvg();
		assert.equal(filter(file, className), expected);
		assert.equal(filter(file, className), expected);
	}
});

test("svgContents caches until the next build", (t) => {
	const { filter, beforeBuild } = setup();
	const directory = fs.mkdtempSync("svg-contents-test-");
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const file = path.join(directory, "icon.svg");
	const url = `/${file}`;

	fs.writeFileSync(file, '<svg><path d="M0"/></svg>');
	const first = filter(url);
	fs.writeFileSync(file, '<svg><path d="M1"/></svg>');
	assert.equal(filter(url), first);

	beforeBuild();
	assert.match(filter(url), /M1/);
});
