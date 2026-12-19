import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import yaml from "js-yaml";

test("the required build check runs on pull requests and merge queues without write access", () => {
	const workflow = yaml.load(fs.readFileSync(".github/workflows/build.yml", "utf8"));
	assert.ok(Object.hasOwn(workflow.on, "pull_request"));
	assert.ok(Object.hasOwn(workflow.on, "merge_group"));
	assert.deepEqual(workflow.permissions, { contents: "read" });
	const job = workflow.jobs.build;
	assert.equal(job.name, "Build and test");
	assert.equal(job.steps[0].with["persist-credentials"], false);
	const cacheCheckout = job.steps.find(
		(step) => step.name === "Checkout latest webmention cache",
	);
	assert.equal(cacheCheckout.with.ref, "main");
	assert.equal(cacheCheckout.with["persist-credentials"], false);
	assert.deepEqual(
		cacheCheckout.with["sparse-checkout"].trim().split("\n"),
		[
			"_cache/webmentions.json",
			"_cache/webmentions_processed.json",
			"_cache/webmentions_processed.gz",
		],
	);
	const cacheStep = job.steps.find(
		(step) => step.name === "Use latest webmention cache",
	);
	const buildStepIndex = job.steps.findIndex((step) =>
		step.run?.includes("npm run clean && npm run build"),
	);
	assert.ok(job.steps.indexOf(cacheStep) < buildStepIndex);
	assert.match(cacheStep.run, /cp main-cache\/_cache\/webmentions\.json _cache\//);
	assert.match(
		cacheStep.run,
		/cp main-cache\/_cache\/webmentions_processed\.json _cache\//,
	);
	assert.match(
		cacheStep.run,
		/cp main-cache\/_cache\/webmentions_processed\.gz _cache\//,
	);
	const commands = job.steps.map((step) => step.run).filter(Boolean);
	assert.ok(commands.includes("npm ci"));
	assert.ok(commands.includes("npm test"));
	assert.ok(commands.includes("npm run clean && npm run build"));
});

test("only production configures the dispatch plugin and targets main", () => {
	const config = fs.readFileSync("netlify.toml", "utf8");
	const sections = config.split(/(?=^\[)/m);
	const dispatch = sections.filter((section) =>
		section.includes('package = "netlify-plugin-github-dispatch"'),
	);
	assert.equal(dispatch.length, 1);
	assert.match(dispatch[0], /^\[\[context\.production\.plugins\]\]/);
	const inputs = sections.find((section) =>
		section.startsWith("[context.production.plugins.inputs]"),
	);
	assert.match(inputs, /^workflow = "syndicate-content\.yml"$/m);
	assert.match(inputs, /^branch = "main"$/m);
	for (const file of ["deploy-succeeded.cjs", "syndicate-trigger.cjs"]) {
		assert.equal(fs.existsSync(`.netlify/functions/${file}`), false);
	}
});
