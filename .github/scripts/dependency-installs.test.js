import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import yaml from "js-yaml";

const read = (path) =>
	readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const workflow = (name) => yaml.load(read(`.github/workflows/${name}.yml`));
const steps = (name, job) => workflow(name).jobs[job].steps;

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
