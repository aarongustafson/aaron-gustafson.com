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
