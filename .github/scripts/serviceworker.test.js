import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import {
	getAssetVersion,
	getPreinstallAssets,
} from "../../_tasks/serviceworker.js";

const source = (file) =>
	fs.readFileSync(
		new URL(`../../src/_javascript/serviceworker/${file}.js`, import.meta.url),
		"utf8",
	);

function worker(version = "test", sharedCaches) {
	const listeners = {};
	const stores = new Map();
	const requests = [];
	let network = async () => new Response("fresh");
	const key = (request) =>
		new URL(
			typeof request === "string" ? request : request.url,
			"https://www.aaron-gustafson.com",
		).href;
	const caches = sharedCaches || {
		async open(name) {
			if (!stores.has(name)) stores.set(name, new Map());
			const store = stores.get(name);
			return {
				async match(request) {
					return store.get(key(request))?.clone();
				},
				async put(request, response) {
					store.set(key(request), response.clone());
				},
				async add(request) {
					await this.put(request, await context.fetch(request));
				},
				async keys() {
					return [...store.keys()].map((url) => ({ url }));
				},
				async delete(request) {
					return store.delete(key(request));
				},
				async addAll(assets) {
					const responses = await Promise.all(
						assets.map(async (request) => {
							const response = await context.fetch(request);
							if (!response.ok) throw new Error("Precache failed");
							return response;
						}),
					);
					await Promise.all(
						assets.map((request, i) => this.put(request, responses[i])),
					);
				},
			};
		},
		async match(request) {
			for (const name of stores.keys()) {
				const response = await (await this.open(name)).match(request);
				if (response) return response;
			}
		},
		async keys() {
			return [...stores.keys()];
		},
		async delete(name) {
			return stores.delete(name);
		},
	};
	const context = vm.createContext({
		URL,
		Response,
		Request: class extends Request {
			constructor(input, options) {
				super(key(input), options);
			}
		},
		navigator: {},
		console,
		caches,
		clients: { async claim() {} },
		addEventListener(name, callback) {
			listeners[name] = callback;
		},
		self: {
			addEventListener(name, callback) {
				listeners[name] = callback;
			},
		},
		async fetch(request, options) {
			requests.push({ request, options });
			return network(request, options);
		},
	});
	const header = source("_header")
		.replace("{{ VERSION }}", version)
		.replace(
			'"{{ ASSETS }}"',
			JSON.stringify([
				"/c/advanced.min.css",
				"/j/main.min.js",
				"/j/theme/init.js",
				"/j/theme-switcher/define.js",
				"/j/form-multi-switch/index.js",
			]),
		);
	vm.runInContext(
		[
			header,
			source("utils"),
			source("install"),
			source("activate"),
			source("fetch"),
			source("cleanup"),
		].join("\n"),
		context,
	);
	async function dispatch(name, request, data) {
		const pending = [];
		let response;
		listeners[name]({
			request,
			data,
			waitUntil(promise) {
				assert.equal(
					typeof promise?.then,
					"function",
					"waitUntil needs a promise",
				);
				pending.push(promise);
			},
			respondWith(promise) {
				response = promise;
			},
		});
		const result = await response;
		await Promise.all(pending);
		return result;
	}
	return {
		caches,
		requests,
		dispatch,
		setNetwork(callback) {
			network = callback;
		},
		request(url, accept = "*/*") {
			return new Request(`https://www.aaron-gustafson.com${url}`, {
				headers: { Accept: accept },
			});
		},
	};
}

test("asset version is stable across content-only builds and checkout paths", (t) => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "sw-assets-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const worker = path.join(root, "worker");
	const assets = path.join(root, "static");
	for (const directory of [worker, `${assets}/c`, `${assets}/j/theme`]) {
		fs.mkdirSync(directory, { recursive: true });
	}
	fs.writeFileSync(`${worker}/install.js`, "install");
	fs.writeFileSync(`${assets}/c/advanced.min.css`, "css");
	fs.writeFileSync(`${assets}/j/theme/init.js`, "js");
	const version = () => getAssetVersion({ worker, assets });
	const original = version();
	fs.writeFileSync(`${assets}/index.html`, "new post");
	fs.writeFileSync(`${assets}/j/theme/init.js.map`, "map");
	fs.utimesSync(`${assets}/j/theme/init.js`, new Date(0), new Date(0));
	assert.equal(version(), original);
	const copy = `${root}/copy`;
	fs.cpSync(assets, copy, { recursive: true });
	assert.equal(getAssetVersion({ worker, assets: copy }), original);
	assert.deepEqual(getPreinstallAssets(assets), [
		"/c/advanced.min.css",
		"/j/theme/init.js",
	]);
	for (const file of [
		`${assets}/c/advanced.min.css`,
		`${assets}/j/theme/init.js`,
		`${worker}/install.js`,
	]) {
		const before = version();
		fs.appendFileSync(file, " changed");
		assert.notEqual(version(), before);
	}
});

test("install bypasses HTTP cache for all assets and rejects incomplete updates", async () => {
	const sw = worker();
	await sw.dispatch("install");
	assert.ok(
		sw.requests.some(({ request }) => request.url.endsWith("/j/theme/init.js")),
	);
	assert.ok(
		sw.requests.some(({ request }) =>
			request.url.endsWith("/j/form-multi-switch/index.js"),
		),
	);
	assert.ok(sw.requests.every(({ request }) => request.cache === "reload"));
	sw.setNetwork(async () => new Response("missing", { status: 404 }));
	await assert.rejects(sw.dispatch("install"), /Precache failed/);
});

for (const asset of [
	"/c/advanced.min.css",
	"/j/main.min.js",
	"/j/theme/init.js",
]) {
	test(`refresh serves installed ${asset}, not a legacy or HTTP-cached copy`, async () => {
		const sw = worker();
		const request = sw.request(asset);
		await (
			await sw.caches.open("v5:static")
		).put(request, new Response("legacy"));
		await sw.dispatch("install");
		await sw.dispatch("activate");
		assert.deepEqual(await sw.caches.keys(), ["vtest:static"]);
		sw.requests.length = 0;
		sw.setNetwork(async () => new Response("next deployment"));
		assert.equal(await (await sw.dispatch("fetch", request)).text(), "fresh");
		assert.equal(
			sw.requests.length,
			0,
			"installed assets must not update behind the banner",
		);
	});
}

test("asset cache misses ignore legacy caches and bypass the HTTP cache", async () => {
	const sw = worker();
	const request = sw.request("/j/extra.js?test=1");
	await (
		await sw.caches.open("v5:static")
	).put(request, new Response("legacy"));
	assert.equal(await (await sw.dispatch("fetch", request)).text(), "fresh");
	assert.equal(sw.requests[0].options.cache, "reload");
	assert.equal(
		await (await (await sw.caches.open("vtest:static")).match(request)).text(),
		"fresh",
	);
});

for (const [url, cacheName] of [
	["/", "vtest:pages"],
	["/notebook/example/", "saved-posts"],
]) {
	test(`${cacheName} refresh silently in the background for the next load`, async () => {
		const sw = worker();
		const request = sw.request(url, "text/html");
		const cache = await sw.caches.open(cacheName);
		await cache.put(request, new Response("old HTML"));
		assert.equal(
			await (await sw.dispatch("fetch", request)).text(),
			"old HTML",
		);
		assert.equal(await (await cache.match(request)).text(), "fresh");
		assert.equal(sw.requests[0].options.cache, "no-cache");
		assert.equal(await (await sw.dispatch("fetch", request)).text(), "fresh");
		for (const fail of [
			async () => {
				throw new Error("offline");
			},
			async () => new Response("error", { status: 503 }),
		]) {
			sw.setNetwork(fail);
			assert.equal(await (await sw.dispatch("fetch", request)).text(), "fresh");
			assert.equal(await (await cache.match(request)).text(), "fresh");
		}
	});
}

test("uncached pages fall back to the installed offline page", async () => {
	const sw = worker();
	await sw.dispatch("install");
	sw.setNetwork(async () => {
		throw new Error("offline");
	});
	assert.equal(
		await (
			await sw.dispatch("fetch", sw.request("/missing/", "text/html"))
		).text(),
		"fresh",
	);
});

test("clean up trims the oldest entries before the message event settles", async () => {
	const sw = worker();
	const cache = await sw.caches.open("vtest:pages");
	for (let i = 0; i < 8; i++) {
		await cache.put(`/page-${i}/`, new Response("page"));
	}
	await sw.dispatch("message", undefined, "clean up");
	assert.deepEqual(
		(await cache.keys()).map(({ url }) => new URL(url).pathname),
		[3, 4, 5, 6, 7].map((i) => `/page-${i}/`),
	);
});

async function offlinePage(caches, storage = new Map()) {
	const page = fs.readFileSync(
		new URL("../../src/offline.html", import.meta.url),
		"utf8",
	);
	const dom = new JSDOM(
		`<main><div class="layout-container">${page}</div></main>`,
		{
			url: "https://www.aaron-gustafson.com/offline/",
			runScripts: "outside-only",
		},
	);
	dom.window.caches = caches;
	for (const [key, value] of storage)
		dom.window.localStorage.setItem(key, value);
	dom.window.eval(dom.window.document.querySelector("script").textContent);
	await new Promise((resolve) => setImmediate(resolve));
	return dom;
}

test("saved posts survive worker updates and are listed offline", async () => {
	const sw = worker();
	const url = "https://www.aaron-gustafson.com/notebook/example/";
	const storage = new Map();
	const localStorage = {
		getItem: (key) => storage.get(key) ?? null,
		setItem: (key, value) => storage.set(key, value),
	};
	const added = [];
	const element = () => ({
		classList: { add() {}, contains: () => false },
		listeners: {},
		appendChild: (child) => added.push(child),
		addEventListener(name, callback) {
			this.listeners[name] = callback;
		},
		cloneNode: element,
		getAttribute: () => "Example",
	});
	const settle = () => new Promise((resolve) => setImmediate(resolve));

	const button = element();
	const created = [button];
	vm.runInNewContext(
		fs.readFileSync(
			new URL("../../src/_javascript/post/save-offline.js", import.meta.url),
			"utf8",
		),
		{
			location: { href: url },
			caches: sw.caches,
			navigator: { serviceWorker: {} },
			localStorage,
			document: {
				body: element(),
				createElement: () => created.shift() ?? element(),
				createDocumentFragment: element,
				querySelector: element,
			},
		},
	);
	button.listeners.click({ preventDefault() {} });
	await settle();
	assert.equal(button.innerText, "Saved!");

	await sw.caches.open("vtest:pages");
	await sw.caches.open("vnext:pages");
	const next = worker("next", sw.caches);
	await next.dispatch("activate");
	assert.deepEqual(await sw.caches.keys(), ["saved-posts", "vnext:pages"]);
	assert.ok(await (await sw.caches.open("saved-posts")).match(url));

	const dom = await offlinePage(sw.caches, storage);
	assert.equal(dom.window.document.querySelector("article a").href, url);
	assert.match(
		dom.window.document.getElementById("message").innerHTML,
		/found in your cache/,
	);
	dom.window.close();
});

test("cached pages without usable metadata are listed by URL", async () => {
	const sw = worker();
	const pages = await sw.caches.open("vtest:pages");
	const url = "https://www.aaron-gustafson.com/notebook/pg-2/";
	await pages.put(url, new Response("page"));
	for (const storage of [new Map(), new Map([[url, "{"]])]) {
		const dom = await offlinePage(sw.caches, storage);
		const link = dom.window.document.querySelector("article a");
		assert.equal(link.href, url);
		assert.equal(link.textContent, "/notebook/pg-2/");
		assert.match(
			dom.window.document.getElementById("message").innerHTML,
			/found in your cache/,
		);
		dom.window.close();
	}
});

test("offline page reports when both caches are empty", async () => {
	const dom = await offlinePage(worker().caches);
	assert.match(
		dom.window.document.getElementById("message").textContent,
		/don’t have any cached files/,
	);
	assert.equal(dom.window.document.querySelector("article a"), null);
	dom.window.close();
});
