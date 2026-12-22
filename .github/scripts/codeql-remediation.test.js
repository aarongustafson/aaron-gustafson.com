import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import yaml from "js-yaml";
import semver from "semver";
import {
	escapeYamlDoubleQuotedScalar,
	getPresentationEmbedUrl,
} from "../../plopfile.js";

const linkySource = readFileSync(
	new URL("../../src/linky/poo.html", import.meta.url),
	"utf8",
);
const contactSource = readFileSync(
	new URL("../../src/contact.html", import.meta.url),
	"utf8",
);
const packageJson = JSON.parse(
	readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

function isValidVersionRange(value) {
	return (
		typeof value === "string" &&
		value.trim() !== "" &&
		semver.validRange(value) !== null
	);
}

test("escapeYamlDoubleQuotedScalar preserves plain generated values", () => {
	assert.equal(escapeYamlDoubleQuotedScalar("A plain title"), "A plain title");
});

test("escapeYamlDoubleQuotedScalar escapes all JSON-sensitive characters", () => {
	const value = 'First "quote", second "quote", slash \\\nand a\ttab';
	const escaped = escapeYamlDoubleQuotedScalar(value);

	assert.equal(
		JSON.parse(`"${escaped}"`),
		value,
		"the escaped value remains a valid JSON-compatible double-quoted scalar",
	);
	assert.equal(yaml.load(`value: "${escaped}"`).value, value);
	assert.equal(
		escaped,
		'First \\"quote\\", second \\"quote\\", slash \\\\\\nand a\\ttab',
	);
});

test("getPresentationEmbedUrl derives embeds for the exact presentation host", () => {
	assert.equal(
		getPresentationEmbedUrl(
			"https://presentations.aaron-gustafson.com/inclusive-design/speaker-view",
		),
		"https://presentations.aaron-gustafson.com/inclusive-design/embed",
	);
});

test("getPresentationEmbedUrl rejects lookalike and malformed URLs", () => {
	for (const value of [
		"https://presentationsXaaron-gustafson.com/talk/slides",
		"https://presentations.aaron-gustafson.com.evil.example/talk/slides",
		"not a URL",
	]) {
		assert.equal(getPresentationEmbedUrl(value), value);
	}
});

test("validates semantic version ranges", () => {
	for (const value of [
		"1.2.3",
		"^1.4.0",
		"~2.0.0",
		"1.2.3-beta.1+build.2",
		">=1.0.0 <3.0.0",
	]) {
		assert.ok(isValidVersionRange(value), value);
	}
	for (const value of [undefined, "", "not-a-version", "1.02.3"]) {
		assert.equal(isValidVersionRange(value), false);
	}
});

test("forms load the packaged Form Saver web component", () => {
	assert.ok(
		isValidVersionRange(packageJson.dependencies["@aarongustafson/form-saver"]),
	);

	for (const source of [contactSource, linkySource]) {
		assert.match(
			source,
			/<form-saver>[\s\S]*?<form[\s\S]*?<\/form>\s*<\/form-saver>/,
		);
		assert.match(
			source,
			/<script type="module" src="\/j\/form-saver\/define\.js"><\/script>/,
		);
		assert.doesNotMatch(source, /\/j\/form-saver(?:\.min)?\.js/);
	}
});

test("contact fields expose autofill metadata", () => {
	assert.match(contactSource, /name="Field12"[\s\S]*?autocomplete="name"/);
	assert.match(contactSource, /name="Field13"[\s\S]*?autocomplete="email"/);
});

test("Linky exposes password-manager fields and clears accepted drafts", () => {
	const usernamePosition = linkySource.indexOf('autocomplete="username"');
	const tokenPosition = linkySource.indexOf('autocomplete="current-password"');
	const submitPosition = linkySource.indexOf('id="go"');
	const setupPosition = linkySource.indexOf('id="setup"');

	assert.ok(usernamePosition > -1);
	assert.ok(tokenPosition > usernamePosition);
	assert.ok(submitPosition > tokenPosition);
	assert.ok(setupPosition > submitPosition);
	assert.match(linkySource, /type="password"[\s\S]*?name="token"/);
	assert.match(
		linkySource,
		/function linkComplete\(\) \{[\s\S]*?clearSavedData\(\)/,
	);
	assert.doesNotMatch(linkySource, /localStorage|sessionStorage/);
});

test("Linky closes only after GitHub accepts the request", () => {
	assert.match(linkySource, /XHR\.status >= 200 && XHR\.status < 300/);
	assert.match(linkySource, /else \{\s*linkFailed\(/);
	assert.match(linkySource, /setTimeout\(function \(\) \{\s*window\.close\(\)/);
});
