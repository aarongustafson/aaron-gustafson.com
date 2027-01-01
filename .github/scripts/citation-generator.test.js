import assert from "node:assert/strict";
import test from "node:test";
import configure from "../../plopfile.js";

const generators = {};
configure({
	setHelper() {},
	setActionType() {},
	setGenerator: (name, generator) => (generators[name] = generator),
});

const addCitation = (answers) => {
	const [action] = generators.citation.actions;
	const result = action.transform('{"talks":[]}', {
		type: "talks",
		title: "Title",
		author: "Author",
		url: "https://example.com",
		...answers,
	});
	return JSON.parse(result).talks[0];
};

test("citation generator saves language and right-to-left direction", () => {
	const citation = addCitation({ lang: "fa", dir: "rtl" });

	assert.equal(citation.lang, "fa");
	assert.equal(citation.dir, "rtl");
});

test("citation generator omits default language and direction", () => {
	const citation = addCitation({ lang: "", dir: "" });

	assert.deepEqual(Object.keys(citation), ["title", "author", "url"]);
});
