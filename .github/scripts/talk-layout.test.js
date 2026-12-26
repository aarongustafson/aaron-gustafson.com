import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import nunjucks from "nunjucks";

const stubs = {
	"layouts/base.njk": "{% block content %}{% endblock %}",
	"macros.njk": [
		"{% macro post_date() %}{% endmacro %}",
		"{% macro tag_list() %}{% endmacro %}",
		"{% macro datetime(date) %}{{ date }}{% endmacro %}",
		"{% macro youtube() %}{% endmacro %}",
	].join(""),
};

test("talk audio link and caption use the audio data", () => {
	const source = fs
		.readFileSync("src/_includes/layouts/talk.njk", "utf8")
		.replace(/^---[\s\S]*?---\n/, "");
	const env = new nunjucks.Environment({
		getSource: (name) => ({ src: stubs[name] ?? "", path: name }),
	});
	for (const name of [
		"markdownify",
		"capitalize",
		"isArray",
		"gather",
		"toSentenceList",
		"absoluteUrl",
		"related",
		"limit",
	]) {
		env.addFilter(name, (value) => value);
	}
	env.addFilter("pluck", (list, key, value) =>
		list.find((item) => item[key] === value),
	);

	const html = env.renderString(source, {
		site: { url: "https://example.com" },
		page: { url: "/talk/" },
		events: [1],
		speaking_engagements: [
			{ id: 1, title: "Event", url: "https://example.com/event", date: "d" },
		],
		audio: {
			file: "/m/15-aaron-gustafson-responsiveconf2015.mp3",
			interview: "/m/16-chat-with-rosie-lyza-and-aaron-responsiveconf2015.mp3",
		},
		text: "/notebook/talk/",
	});

	assert.match(
		html,
		/<a href="\/m\/15-aaron-gustafson-responsiveconf2015\.mp3" download>/,
	);
	assert.match(
		html,
		/<a href="\/m\/16-chat-with-rosie-lyza-and-aaron-responsiveconf2015\.mp3" download>/,
	);
	assert.match(
		html,
		/<audio class="talk__audio__embed audio-embed__audio" src="\/m\/16-chat-with-rosie-lyza-and-aaron-responsiveconf2015\.mp3" controls><\/audio>/,
	);
	assert.match(
		html,
		/Audio recorded at <a href="https:\/\/example\.com\/event">Event on d<\/a>/,
	);
});
