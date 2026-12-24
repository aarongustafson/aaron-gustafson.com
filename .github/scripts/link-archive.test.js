import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import yaml from "js-yaml";
import linkData from "../../src/links/links.11tydata.js";

test("Wayback links use the link's calendar date", () => {
	const [ref_url] = Object.keys(yaml.load(fs.readFileSync("_cache/404s.yml")));
	const archived = (date) =>
		linkData.eleventyComputed.archived({ ref_url, date: new Date(date) });

	assert.equal(
		archived("2026-01-15"),
		`https://web.archive.org/web/20260115/${ref_url}`,
	);
	assert.equal(
		archived("2026-11-02"),
		`https://web.archive.org/web/20261102/${ref_url}`,
	);
});
