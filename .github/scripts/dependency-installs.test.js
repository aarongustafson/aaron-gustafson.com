import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import yaml from "js-yaml";

const read = (path) =>
	readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const workflow = (name) => yaml.load(read(`.github/workflows/${name}.yml`));
const steps = (name, job) => workflow(name).jobs[job].steps;

test("the locked webmentions plugin discovers HTML endpoints", () => {
	const require = createRequire(import.meta.resolve("@remy/webmention"));
	const { findEndpoints } = require("./endpoint.js");
	assert.deepEqual(
		findEndpoints(
			'<link rel="webmention" href="/webmention">',
			"https://example.test/article",
		),
		{ url: "https://example.test/webmention", type: "webmention" },
	);
});

test("the locked webmentions plugin extracts outgoing links from feeds", async () => {
	const require = createRequire(import.meta.resolve("@remy/webmention"));
	const Webmention = require("./webmention.js");
	const mention = new Webmention({ limit: 1 });
	const entries = await mention.getLinksFromFeed({
		xml: `<rss version="2.0"><channel>
			<title>Feed</title><link>https://example.test/</link><description>Feed</description>
			<item><title>Post</title><link>https://example.test/post</link>
			<description><![CDATA[<a href="https://target.test/article">Link</a>]]></description></item>
		</channel></rss>`,
	});
	assert.deepEqual(entries, [{
		permalink: "https://example.test/post",
		links: ["https://target.test/article"],
	}]);
});

test("syndication jobs install the locked production dependencies", () => {
	for (const [name, job] of [
		["syndicate-content", "syndicate"],
		["mark-all-sent", "mark-all-sent"],
	]) {
		const install = steps(name, job).find(
			(step) => step.name === "Install dependencies",
		);
		assert.equal(install.run, "npm ci --omit=dev --ignore-scripts");
	}
});

test("Netlify builds install from the lockfile and declare the webmentions plugin", () => {
	const manifest = JSON.parse(read("package.json"));
	const lock = JSON.parse(read("package-lock.json"));
	assert.match(
		read("netlify.toml"),
		/command = "npm ci && npm run clean && npm run build"/,
	);
	assert.match(read("netlify.toml"), /package = "netlify-plugin-webmentions"/);
	assert.match(read("netlify.toml"), /NPM_FLAGS = "--no-save --ignore-scripts"/);
	assert.equal(
		manifest.dependencies["netlify-plugin-webmentions"],
		lock.packages["node_modules/netlify-plugin-webmentions"].version,
	);
	assert.equal(
		lock.packages[""].dependencies["netlify-plugin-webmentions"],
		manifest.dependencies["netlify-plugin-webmentions"],
	);
});

test("concurrently 10 runs multiple commands with the upgraded CLI", () => {
	const manifest = JSON.parse(read("package.json"));
	const lock = JSON.parse(read("package-lock.json"));
	const concurrently = lock.packages["node_modules/concurrently"];
	const major = Number(concurrently.version.split(".")[0]);

	assert.ok(major >= 10, `expected concurrently 10 or newer, got ${concurrently.version}`);
	assert.equal(
		manifest.dependencies.concurrently,
		lock.packages[""].dependencies.concurrently,
	);

	const bin = path.resolve(
		import.meta.dirname,
		"../../node_modules/concurrently/dist/bin/index.js",
	);
	const result = spawnSync(
		process.execPath,
		[
			bin,
			"--kill-others-on-fail",
			`${JSON.stringify(process.execPath)} -e "process.stdout.write('first')"`,
			`${JSON.stringify(process.execPath)} -e "process.stdout.write('second')"`,
		],
		{ encoding: "utf8" },
	);

	assert.equal(result.status, 0, result.stderr || result.stdout);
	assert.match(result.stdout, /first/);
	assert.match(result.stdout, /second/);
});

test("dependency updates and CI cover the lockfile and Actions", () => {
	const updates = yaml.load(read(".github/dependabot.yml")).updates;
	for (const ecosystem of ["npm", "github-actions"]) {
		assert.ok(
			updates.some(
				(entry) =>
					entry["package-ecosystem"] === ecosystem &&
					entry.directory === "/" &&
					entry.schedule.interval === "weekly",
			),
		);
	}
	const auditSteps = steps("dependency-audit", "audit");
	assert.ok(auditSteps.some((step) => step.run === "npm ci"));
	assert.ok(auditSteps.some((step) => step.run === "npm ls --all"));
	assert.ok(auditSteps.some((step) => step.run?.includes("npm audit --json")));
});
