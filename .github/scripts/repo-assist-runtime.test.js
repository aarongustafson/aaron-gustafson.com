import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Repo Assist installs a compatible Copilot CLI and SDK pair", () => {
	const source = readFileSync(new URL("../workflows/repo-assist.md", import.meta.url), "utf8");
	const lock = readFileSync(new URL("../workflows/repo-assist.lock.yml", import.meta.url), "utf8");
	const metadata = JSON.parse(lock.split("\n")[0].replace("# gh-aw-metadata: ", ""));

	assert.match(source, /engine:\s*\n\s+id: copilot\s*\n\s+version: "1\.0\.103"/);
	assert.match(source, /copilot-sdk: true/);
	assert.equal(metadata.engine_versions.copilot, "1.0.103");
	assert.equal(metadata.engine_versions["copilot-sdk"], "1.0.16");
	assert.equal((lock.match(/install_copilot_cli\.sh" 1\.0\.103/g) || []).length, 2);
	assert.match(lock, /npm install --ignore-scripts --no-save @github\/copilot-sdk@1\.0\.16/);
});

test("Repo Assist threat detection uses a setup action that installs its scripts", () => {
	const lock = readFileSync(new URL("../workflows/repo-assist.lock.yml", import.meta.url), "utf8");

	assert.doesNotMatch(lock, /github\/gh-aw-actions\/setup@6d77ef24e7a61c131f257a3ce1b03d7cca24e34b/);
	assert.doesNotMatch(lock, /github\/gh-aw-actions\/setup@458b269006dcf88e3b5496b6fbecabe4b9a0f954/g);
	assert.equal(
		(lock.match(/github\/gh-aw-actions\/setup@29b01478ccbdb65ea27177feaa565e847ff2c698/g) || []).length,
		8,
	);
	assert.match(lock, /setup_threat_detection\.cjs/);
	assert.match(lock, /install_threat_detect_binary\.sh/);
	assert.match(lock, /render_detection_log\.cjs/);
});
