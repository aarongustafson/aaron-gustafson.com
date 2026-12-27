import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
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

test("a deployed message updates every matching widget", async () => {
	const updated = [];
	let onMessage;
	const widgets = {
		async matchAll({ tag }) {
			return ["one", "two"].map((data) => ({
				definition: { tag, data, msAcTemplate: "template" },
			}));
		},
		async updateByTag(tag, payload) {
			updated.push(`${tag}:${payload.data}`);
		},
	};
	const context = vm.createContext({
		self: { registration: {}, widgets, addEventListener() {} },
		console: { log() {} },
		fetch: async (url) => new Response(url),
		EventSource: class {
			addEventListener(type, listener) {
				onMessage = listener;
			}
		},
	});
	for (const file of ["widgets", "serverEvents"]) {
		vm.runInContext(
			fs.readFileSync(
				new URL(
					`../../src/_javascript/serviceworker/${file}.js`,
					import.meta.url,
				),
				"utf8",
			),
			context,
		);
	}

	onMessage({ data: JSON.stringify({ event: "deployed" }) });
	await flush();
	assert.deepEqual(updated.sort(), ["feed-links:one", "feed-links:two"]);
});

test("a failed widget refresh is logged and a later deployment can retry", async (t) => {
	for (const failure of ["matchAll", "template", "data"]) {
		await t.test(failure, async () => {
			const error = new Error(`failed ${failure}`);
			const warnings = [];
			const updated = [];
			let failing = true;
			let onMessage;
			const widgets = {
				async matchAll({ tag }) {
					if (failing && failure === "matchAll") throw error;
					return [
						{ definition: { tag, data: "data", msAcTemplate: "template" } },
					];
				},
				async updateByTag(tag, payload) {
					updated.push({ tag, ...payload });
				},
			};
			const context = vm.createContext({
				self: { registration: {}, widgets, addEventListener() {} },
				console: { log() {}, warn: (...args) => warnings.push(args) },
				fetch: async (url) => {
					if (failing && failure === url) throw error;
					return new Response(url);
				},
				EventSource: class {
					addEventListener(type, listener) {
						onMessage = listener;
					}
				},
			});
			for (const file of ["widgets", "serverEvents"]) {
				vm.runInContext(
					fs.readFileSync(
						new URL(
							`../../src/_javascript/serviceworker/${file}.js`,
							import.meta.url,
						),
						"utf8",
					),
					context,
				);
			}

			const message = { data: JSON.stringify({ event: "deployed" }) };
			onMessage(message);
			await flush();
			assert.deepEqual(warnings, [
				["Couldn’t refresh the widget feed-links", error],
			]);
			assert.equal(updated.length, 0);

			failing = false;
			onMessage(message);
			await flush();
			assert.deepEqual(updated, [
				{ tag: "feed-links", template: "template", data: "data" },
			]);
			assert.equal(warnings.length, 1);
		});
	}
});
