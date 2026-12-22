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

test("daily refresh uses trusted main and a serialized, narrowly scoped workflow", () => {
	const workflow = yaml.load(
		fs.readFileSync(".github/workflows/refresh-webmentions.yml", "utf8"),
	);
	assert.deepEqual(workflow.on, {
		schedule: [{ cron: "17 7 * * *" }],
		workflow_dispatch: null,
	});
	assert.deepEqual(workflow.permissions, { contents: "write", "pull-requests": "write" });
	assert.equal(workflow.concurrency.group, "webmention-refresh");
	assert.equal(workflow.concurrency["cancel-in-progress"], false);
	const job = workflow.jobs.refresh;
	assert.equal(job.if, "github.ref == 'refs/heads/main'");
	const checkout = job.steps.find((step) => step.name === "Checkout trusted main");
	assert.equal(checkout.with["fetch-depth"], 0);
	assert.equal(checkout.with["persist-credentials"], false);
	assert.equal(job.steps.filter((step) => step.uses?.includes("actions/checkout@")).length, 1);
	assert.ok(job.steps.findIndex((step) => step.name === "Restore pending cache") <
		job.steps.findIndex((step) => step.name === "Fetch and process webmentions"));
	assert.ok(job.steps.some((step) => step.run === "npm ci --ignore-scripts"));
	assert.ok(job.steps.some((step) => step.run === "bash .github/scripts/webmention-pr.sh publish"));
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

function dailyPrFixture(t) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "webmention-git-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const repo = path.join(root, "repo");
	const remote = path.join(root, "remote.git");
	const bin = path.join(root, "bin");
	const prs = path.join(root, "prs.json");
	const created = path.join(root, "created");
	const script = path.resolve(".github/scripts/webmention-pr.sh");
	fs.mkdirSync(repo);
	fs.mkdirSync(bin);
	fs.writeFileSync(prs, "[]");
	fs.writeFileSync(path.join(bin, "gh"), `#!/bin/sh
if [ "$1 $2" = "pr list" ]; then cat "$GH_PRS_FIXTURE"; exit 0; fi
if [ "$1 $2" = "pr view" ]; then jq '.[0] + {state: (.[0].state // "OPEN")}' "$GH_PRS_FIXTURE"; exit 0; fi
if [ "$1 $2" = "pr create" ]; then printf '%s\\n' "$@" > "$GH_CREATE_LOG"; exit 0; fi
exit 1
`, { mode: 0o755 });
	const git = (args, cwd = repo) =>
		execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
	git(["init", "--bare", remote], root);
	git(["init", "-b", "main", repo], root);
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
	git(["push", "origin", "main"]);
	const env = {
		...process.env,
		PATH: `${bin}${path.delimiter}${process.env.PATH}`,
		RUNNER_TEMP: root,
		GITHUB_REPOSITORY: "owner/repo",
		GITHUB_RUN_ID: "123",
		GITHUB_RUN_ATTEMPT: "1",
		GH_TOKEN: "test",
		GH_PRS_FIXTURE: prs,
		GH_CREATE_LOG: created,
		GIT_INDEX_FILE: path.join(root, "index"),
		GIT_AUTHOR_NAME: "Test",
		GIT_AUTHOR_EMAIL: "test@example.test",
		GIT_COMMITTER_NAME: "Test",
		GIT_COMMITTER_EMAIL: "test@example.test",
	};
	const run = (phase) => execFileSync("bash", [script, phase], { cwd: repo, env, stdio: "pipe" });
	const branch = "automation/webmentions-123-1";
	const setPr = (head, overrides = {}) => fs.writeFileSync(prs, JSON.stringify([{
		number: 42, headRefName: branch, headRefOid: head,
		title: "Refresh webmentions [skip netlify]",
		author: { login: "github-actions[bot]" }, isCrossRepository: false,
		...overrides,
	}]));
	return { root, repo, remote, git, run, branch, setPr, prs, created };
}

test("daily refresh creates one skip-Netlify PR and updates its cache branch", (t) => {
	const { repo, remote, git, run, branch, setPr, created } = dailyPrFixture(t);
	run("prepare");
	run("publish");
	assert.equal(fs.existsSync(created), false);
	fs.writeFileSync(path.join(repo, "_cache/webmentions.json"), "first");
	fs.unlinkSync(path.join(repo, "_cache/webmentions_processed.gz"));
	run("publish");
	const first = git(["--git-dir", remote, "rev-parse", branch]);
	assert.equal(git(["--git-dir", remote, "show", `${branch}:_cache/webmentions.json`]), "first");
	assert.match(git(["--git-dir", remote, "log", "-1", "--format=%s", branch]), /\[skip netlify\]/);
	assert.match(fs.readFileSync(created, "utf8"), /Refresh webmentions \[skip netlify\]/);
	fs.unlinkSync(created);

	setPr(first);
	fs.writeFileSync(path.join(repo, "content"), "new main content");
	git(["add", "content"]);
	git(["commit", "-m", "new main"]);
	git(["push", "origin", "main"]);
	run("prepare");
	assert.equal(fs.readFileSync(path.join(repo, "_cache/webmentions.json"), "utf8"), "first");
	assert.equal(fs.existsSync(path.join(repo, "_cache/webmentions_processed.gz")), false);
	fs.writeFileSync(path.join(repo, "_cache/webmentions.json"), "second");
	run("publish");
	assert.equal(git(["--git-dir", remote, "show", `${branch}:_cache/webmentions.json`]), "second");
	assert.equal(git(["--git-dir", remote, "show", `${branch}:content`]), "new main content");
	assert.equal(git(["--git-dir", remote, "rev-parse", `${branch}^1`]), first);
	assert.equal(fs.existsSync(created), false);
});

test("daily refresh refuses stale heads, closed PRs and conflicting main cache", (t) => {
	const { repo, remote, git, run, branch, setPr, prs } = dailyPrFixture(t);
	run("prepare");
	fs.writeFileSync(path.join(repo, "_cache/webmentions.json"), "first");
	run("publish");
	const first = git(["--git-dir", remote, "rev-parse", branch]);
	setPr(first);
	run("prepare");
	git(["--git-dir", remote, "update-ref", `refs/heads/${branch}`, git(["rev-parse", "HEAD"])]);
	assert.throws(() => run("publish"), /PR branch changed during refresh/);
	git(["--git-dir", remote, "update-ref", `refs/heads/${branch}`, first]);
	setPr(first, { state: "CLOSED" });
	assert.throws(() => run("publish"), /PR was closed or changed/);
	setPr(first);

	fs.writeFileSync(path.join(repo, "_cache/webmentions.json"), "changed on main");
	git(["add", "_cache/webmentions.json"]);
	git(["commit", "-m", "change main cache"]);
	git(["push", "origin", "main"]);
	assert.throws(() => run("prepare"), /main changed the webmention cache/);

	setPr(first, { isCrossRepository: true });
	assert.throws(() => run("prepare"), /must originate in this repository/);
	setPr(first, { title: "Refresh webmentions" });
	assert.throws(() => run("prepare"), /title is missing/);
	fs.writeFileSync(prs, JSON.stringify([{ number: 42 }, { number: 43 }]));
	assert.throws(() => run("prepare"), /multiple open automation PRs/);
});

test("daily refresh refuses an automation branch with unrelated changes", (t) => {
	const { root, repo, remote, git, run, branch, setPr } = dailyPrFixture(t);
	run("prepare");
	fs.writeFileSync(path.join(repo, "_cache/webmentions.json"), "first");
	run("publish");
	const other = path.join(root, "contributor");
	git(["clone", remote, other], root);
	git(["checkout", "-b", branch, `origin/${branch}`], other);
	git(["config", "user.name", "Test"], other);
	git(["config", "user.email", "test@example.test"], other);
	fs.writeFileSync(path.join(other, "content"), "unrelated");
	git(["add", "content"], other);
	git(["commit", "-m", "unrelated"], other);
	git(["push", "origin", branch], other);
	setPr(git(["rev-parse", "HEAD"], other));
	assert.throws(() => run("prepare"), /contains non-cache changes/);
});
