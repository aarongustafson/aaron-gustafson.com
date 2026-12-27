import assert from "node:assert/strict";
import test from "node:test";

import ogImage from "../../.netlify/edge-functions/og-image.js";

async function extract(t, html) {
	const previousDeno = globalThis.Deno;
	globalThis.Deno = { env: { get: () => "test-key" } };
	t.after(() => {
		if (previousDeno === undefined) delete globalThis.Deno;
		else globalThis.Deno = previousDeno;
	});
	t.mock.method(globalThis, "fetch", async () => new Response(html));
	t.mock.method(console, "log", () => {});

	const response = await ogImage(
		new Request(
			"https://example.com/api/og-image?key=test-key&url=https://example.org/",
		),
	);
	return (await response.json()).image;
}

test("reads og:image regardless of attribute order", async (t) => {
	const image = await extract(
		t,
		`<meta data-x="a>b" content="https://example.org/a.png" property="og:image" />`,
	);
	assert.equal(image, "https://example.org/a.png");
});

test("does not scan attribute-like text inside a long attribute value", async (t) => {
	const padding = `x ${"padding ".repeat(4000)}property='og:image' content='https://example.org/decoy.png'`;
	const image = await extract(
		t,
		`<meta data-padding="${padding}" property="og:image" content="https://example.org/a.png">`,
	);
	assert.equal(image, "https://example.org/a.png");
});

test("leaves HTML entities for the caller to decode", async (t) => {
	const image = await extract(
		t,
		`<meta property='og:image' content='https://example.org/a.png?w=1&amp;h=2'>`,
	);
	assert.equal(image, "https://example.org/a.png?w=1&amp;h=2");
});

test("preserves literal entity text for a single caller decode", async (t) => {
	const image = await extract(
		t,
		`<meta property="og:image" content="https://example.org/a.png?label=&amp;amp;quot;">`,
	);
	assert.equal(image, "https://example.org/a.png?label=&amp;amp;quot;");
});

test("prefers og:image over an earlier twitter:image", async (t) => {
	const image = await extract(
		t,
		`<meta name="twitter:image" content="https://example.org/t.png">
		<meta property="og:image" content="https://example.org/o.png">`,
	);
	assert.equal(image, "https://example.org/o.png");
});

test("falls back to twitter:image", async (t) => {
	const image = await extract(
		t,
		`<meta content="https://example.org/t.png" name="twitter:image">`,
	);
	assert.equal(image, "https://example.org/t.png");
});

test("returns false without an image tag", async (t) => {
	assert.equal(await extract(t, "<meta charset=utf-8>"), false);
});

test("keeps the first of duplicate attributes", async (t) => {
	const image = await extract(
		t,
		`<meta property="og:image" content="https://example.org/a.png" CONTENT="https://example.org/b.png" property="other">`,
	);
	assert.equal(image, "https://example.org/a.png");
});
