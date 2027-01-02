import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import nodePlop from "node-plop";
import { helpers } from "../../plopfile.js";

const root = new URL("../../", import.meta.url);
const plop = await nodePlop(fileURLToPath(new URL("plopfile.js", root)));

test("press generator writes a press item to the press folder", () => {
	const [add, open] = plop.getGenerator("press").actions;

	assert.equal(add.templateFile, "_templates/press.md.hbs");
	assert.equal(
		add.path,
		`src/${open.directory}/{{getFilename title false}}.md`,
	);
});

test("talk generator produces valid front matter at the opened path", () => {
	const [add] = plop.getGenerator("talk").actions;
	const data = {
		title: "My Talk",
		date: "2026-01-02",
		tags: [],
		events: [],
		has_video: true,
		video: {
			link: "https://example.com/video",
			file: "https://example.com/video.mp4",
		},
	};
	const template = readFileSync(new URL(add.templateFile, root), "utf8");
	const frontMatter = yaml.load(
		plop.renderString(template, data).split(/^---$/m)[1],
	);

	assert.equal(plop.renderString(add.path, data), "src/talks/my-talk.md");
	assert.equal(frontMatter.video.link, data.video.link);
	assert.equal(frontMatter.video.file, data.video.file);
});

test("getEventDate falls back to now when no event is selected", () => {
	assert.equal(helpers.getEventDate([]), helpers.getTimestamp());
});

test("slugs transliterate non-ASCII letters and have no edge hyphens", () => {
	assert.equal(
		helpers.getFilename("Straße, Æsir & Łódź: Þórr's ø", false),
		"strasse-aesir-lodz-thorrs-o",
	);
	assert.equal(helpers.getFilename("İstanbul · Año/Ça", false), "istanbul-ano-ca");
	assert.equal(helpers.getFilename("- Draft: ", false), "draft");
});
