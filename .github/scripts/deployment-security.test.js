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
	const commands = job.steps.map((step) => step.run).filter(Boolean);
	assert.deepEqual(commands, [
		"npm ci",
		"npm test",
		"npm run clean && npm run build",
		"npm run test:dev",
	]);
	const build = job.steps.find(
		(step) => step.run === "npm run clean && npm run build",
	);
	assert.equal(build.env.WEBMENTION_DISABLE_FETCH, "true");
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
