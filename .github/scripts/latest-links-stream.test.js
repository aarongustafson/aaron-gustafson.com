import assert from "node:assert/strict";
import { test } from "node:test";
import JSONFeedStream from "../../.netlify/edge-functions/JSONFeedStream.js";

const flush = () => new Promise(setImmediate);

test("latest links stream recovers from a failed poll and emits each update once", async (t) => {
	t.mock.timers.enable({ apis: ["setInterval"] });
	t.mock.method(console, "warn", () => {});
	const date = "2026-01-01T00:00:00Z";
	let calls = 0;
	t.mock.method(globalThis, "fetch", async () => {
		if (++calls === 1) throw new Error("offline");
		return Response.json({ items: [{ date_published: date }] });
	});

	const reader = JSONFeedStream(
		"https://example.com/feed.json",
		10,
	).getReader();
	for (let poll = 0; poll < 3; poll++) {
		t.mock.timers.tick(10);
		await flush();
	}

	const { value } = await reader.read();
	assert.equal(
		new TextDecoder().decode(value),
		`data: ${JSON.stringify({ date, event: "deployed" })}\r\n\r\n`,
	);
	assert.equal(console.warn.mock.callCount(), 1);

	let extra = false;
	const pending = reader.read().then(({ done }) => (extra = !done));
	await flush();
	assert.equal(extra, false);
	await reader.cancel();
	await pending;
});
