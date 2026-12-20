import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import yaml from "js-yaml";
import { restoreCache } from "../../plugins/webmention-cache/index.js";

process.env.WEBMENTION_IO_TOKEN = "test-token";
const { refreshWebmentions: refresh, fetchWebmentions, mergeWebmentions } = await import(
	"../../_11ty/webmentions-cache.js"
);

test("refresh workflow uses trusted base code only and runs once when a PR opens", () => {
	const workflow = yaml.load(
		fs.readFileSync(".github/workflows/refresh-webmentions.yml", "utf8"),
	);
	assert.deepEqual(workflow.on, {
		pull_request_target: { types: ["opened"], branches: ["main"] },
	});
	assert.deepEqual(workflow.permissions, { contents: "read" });
	const job = workflow.jobs.refresh;
	assert.match(job.if, /head\.repo\.full_name == github\.repository/);
	assert.match(job.if, /head\.ref != 'main'/);
	const checkout = job.steps.find((step) => step.name === "Checkout trusted base");
	assert.equal(checkout.with.ref, "${{ github.event.pull_request.base.sha }}");
	assert.equal(checkout.with["persist-credentials"], false);
	assert.equal(job.steps.filter((step) => step.uses?.includes("actions/checkout@")).length, 1);
	assert.ok(job.steps.some((step) => step.run === "npm ci --ignore-scripts"));
	const commit = job.steps.find((step) => step.name === "Commit only cache files");
	assert.match(commit.run, /git read-tree "\$HEAD_SHA"/);
	assert.match(commit.run, /git rev-parse FETCH_HEAD/);
	assert.match(commit.run, /git commit-tree "\$tree" -p "\$HEAD_SHA"/);
	assert.doesNotMatch(commit.run, /git .*push.*--force/);
	assert.match(commit.run, /_cache\/webmentions\.json _cache\/webmentions_processed\.json _cache\/webmentions_processed\.gz/);
});

test("refresh merges updated IDs and saves a consistent cache", async (t) => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "webmention-refresh-"));
	const cwd = process.cwd();
	const oldEnv = { ...process.env };
	t.after(() => {
		process.chdir(cwd);
		process.env = oldEnv;
		fs.rmSync(root, { recursive: true, force: true });
	});
	process.chdir(root);
	process.env.NODE_ENV = "production";
	process.env.WEBMENTION_REFRESH_REQUIRED = "true";
	delete process.env.WEBMENTION_DISABLE_FETCH;
	fs.mkdirSync("_cache");
	const oldMention = { "wm-id": 1, "wm-target": "https://example.test/", "wm-property": "mention-of", url: "https://example.test/old" };
	const raw = { lastFetched: "2020-01-01T00:00:00.000Z", children: [oldMention] };
	fs.writeFileSync("_cache/webmentions.json", JSON.stringify(raw));
	fs.writeFileSync("_cache/webmentions_processed.gz", gzipSync(JSON.stringify({ lastProcessed: "2021-01-01", totalCount: 1 })));
	const updated = { ...oldMention, url: "https://example.test/new" };
	assert.equal(mergeWebmentions(raw, { children: [updated] })[0].url, updated.url);
	await refresh(async (since) => {
		assert.equal(since, raw.lastFetched);
		return { children: [updated] };
	});
	const result = JSON.parse(fs.readFileSync("_cache/webmentions.json"));
	const processed = JSON.parse(fs.readFileSync("_cache/webmentions_processed.json"));
	assert.equal(result.children[0].url, updated.url);
	assert.equal(processed.compactData["1"].url, updated.url);
	assert.equal(processed.lastFetched, result.lastFetched);
	assert.equal(fs.existsSync("_cache/webmentions_processed.gz"), false);
	process.env.WEBMENTION_DISABLE_FETCH = "true";
	await refresh(() => assert.fail("Netlify must not fetch webmentions"));
	await assert.rejects(fetchWebmentions(null, 100, async () => ({ ok: false, status: 403 })), /HTTP 403/);
});

test("disabled fetching regenerates an explicitly empty raw cache", async (t) => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "webmention-empty-cache-"));
	const cwd = process.cwd();
	const oldEnv = { ...process.env };
	t.after(() => {
		process.chdir(cwd);
		process.env = oldEnv;
		fs.rmSync(root, { recursive: true, force: true });
	});
	process.chdir(root);
	process.env.NODE_ENV = "production";
	process.env.WEBMENTION_DISABLE_FETCH = "true";
	fs.mkdirSync("_cache");
	fs.writeFileSync(
		"_cache/webmentions.json",
		JSON.stringify({ lastFetched: "2020-01-01T00:00:00.000Z", children: [] }),
	);
	fs.writeFileSync(
		"_cache/webmentions_processed.gz",
		gzipSync(
			JSON.stringify({
				lastProcessed: "2021-01-01",
				lastFetched: "2020-01-01T00:00:00.000Z",
				totalCount: 1,
				urlIndex: { "https://example.test/": [1] },
				compactData: { 1: { "wm-id": 1 } },
			}),
		),
	);

	await refresh(() => assert.fail("Netlify must not fetch webmentions"));

	const processed = JSON.parse(
		fs.readFileSync("_cache/webmentions_processed.json", "utf8"),
	);
	assert.equal(processed.totalCount, 0);
	assert.deepEqual(processed.urlIndex, {});
	assert.deepEqual(processed.compactData, {});
	assert.equal(fs.existsSync("_cache/webmentions_processed.gz"), false);
});

test("disabled fetching keeps processed data when the raw cache is absent", async (t) => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "webmention-missing-cache-"));
	const cwd = process.cwd();
	const oldEnv = { ...process.env };
	t.after(() => {
		process.chdir(cwd);
		process.env = oldEnv;
		fs.rmSync(root, { recursive: true, force: true });
	});
	process.chdir(root);
	process.env.NODE_ENV = "production";
	process.env.WEBMENTION_DISABLE_FETCH = "true";
	fs.mkdirSync("_cache");
	const processed = {
		lastProcessed: "2021-01-01",
		totalCount: 1,
		urlIndex: { "https://example.test/": [1] },
		compactData: { 1: { "wm-id": 1 } },
	};
	fs.writeFileSync(
		"_cache/webmentions_processed.gz",
		gzipSync(JSON.stringify(processed)),
	);

	await refresh(() => assert.fail("Netlify must not fetch webmentions"));

	assert.equal(fs.existsSync("_cache/webmentions.json"), false);
	assert.equal(fs.existsSync("_cache/webmentions_processed.json"), false);
	assert.deepEqual(
		JSON.parse(
			gunzipSync(fs.readFileSync("_cache/webmentions_processed.gz")).toString(),
		),
		processed,
	);
});

test("Netlify restore keeps checked-out webmention files and removes stale compressed cache", async (t) => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "netlify-webmentions-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	fs.writeFileSync(path.join(root, "webmentions.json"), "committed raw");
	fs.writeFileSync(path.join(root, "webmentions_processed.json"), "committed processed");
	await restoreCache({
		cache: {
			async restore(directory) {
				fs.rmSync(directory, { recursive: true, force: true });
				fs.mkdirSync(directory);
				fs.writeFileSync(path.join(directory, "webmentions.json"), "old raw");
				fs.writeFileSync(path.join(directory, "webmentions_processed.gz"), "old gzip");
				fs.writeFileSync(path.join(directory, "other-cache"), "cached data");
			},
		},
	}, root);
	assert.equal(fs.readFileSync(path.join(root, "webmentions.json"), "utf8"), "committed raw");
	assert.equal(fs.readFileSync(path.join(root, "webmentions_processed.json"), "utf8"), "committed processed");
	assert.equal(fs.existsSync(path.join(root, "webmentions_processed.gz")), false);
	assert.equal(fs.readFileSync(path.join(root, "other-cache"), "utf8"), "cached data");
});

test("cache commit preserves PR changes and rejects a moved branch", (t) => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "webmention-git-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const repo = path.join(root, "repo");
	const remote = path.join(root, "remote.git");
	fs.mkdirSync(repo);
	const git = (args, cwd = repo) =>
		execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
	git(["init", "--bare", remote], root);
	git(["init", repo], root);
	git(["config", "user.name", "Test"]);
	git(["config", "user.email", "test@example.test"]);
	git(["remote", "add", "origin", remote]);
	fs.mkdirSync(path.join(repo, "_cache"));
	for (const file of ["webmentions.json", "webmentions_processed.json", "webmentions_processed.gz"]) {
		fs.writeFileSync(path.join(repo, "_cache", file), "old");
	}
	fs.writeFileSync(path.join(repo, "content"), "base");
	git(["add", "."]);
	git(["commit", "-m", "base"]);
	const base = git(["rev-parse", "HEAD"]);
	fs.writeFileSync(path.join(repo, "content"), "PR change");
	git(["add", "content"]);
	git(["commit", "-m", "PR"]);
	const head = git(["rev-parse", "HEAD"]);
	git(["push", "origin", `${head}:refs/heads/feature`]);
	git(["--git-dir", remote, "update-ref", "refs/pull/42/head", head], root);
	git(["reset", "--hard", base]);
	for (const file of ["webmentions.json", "webmentions_processed.json", "webmentions_processed.gz"]) {
		fs.writeFileSync(path.join(repo, "_cache", file), "fresh");
	}
	const workflow = yaml.load(fs.readFileSync(".github/workflows/refresh-webmentions.yml", "utf8"));
	const command = workflow.jobs.refresh.steps.find((step) => step.name === "Commit only cache files").run;
	const env = {
		...process.env,
		APP_TOKEN: "test",
		HEAD_SHA: head,
		HEAD_REF: "feature",
		PR_NUMBER: "42",
		GIT_INDEX_FILE: path.join(root, "index"),
		GIT_AUTHOR_NAME: "Test",
		GIT_AUTHOR_EMAIL: "test@example.test",
		GIT_COMMITTER_NAME: "Test",
		GIT_COMMITTER_EMAIL: "test@example.test",
	};
	execFileSync("bash", ["-c", command], { cwd: repo, env, stdio: "pipe" });
	assert.equal(git(["--git-dir", remote, "show", "feature:content"], root), "PR change");
	assert.equal(git(["--git-dir", remote, "show", "feature:_cache/webmentions.json"], root), "fresh");
	fs.writeFileSync(path.join(repo, "_cache", "webmentions.json"), "newer");
	assert.throws(() => execFileSync("bash", ["-c", command], { cwd: repo, env, stdio: "pipe" }));
});
