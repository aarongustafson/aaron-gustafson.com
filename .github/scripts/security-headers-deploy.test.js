import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

test("Netlify post-build validation rejects scripts modified after the build", () => {
	const root = path.resolve(
		path.dirname(fileURLToPath(import.meta.url)),
		"../..",
	);
	const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "security-headers-"));
	try {
		fs.symlinkSync(
			path.join(root, ".github"),
			path.join(temporary, ".github"),
			"dir",
		);
		fs.copyFileSync(
			path.join(root, "netlify.toml"),
			path.join(temporary, "netlify.toml"),
		);
		fs.mkdirSync(path.join(temporary, "dist"));
		const html = path.join(temporary, "dist/index.html");
		const plugin = pathToFileURL(
			path.join(root, "plugins/security-headers/index.js"),
		).href;
		const env = { ...process.env };
		delete env.NODE_TEST_CONTEXT;
		const run = () =>
			spawnSync(
				process.execPath,
				[
					"--input-type=module",
					"-e",
					"await (await import(process.argv[1])).default.onPostBuild()",
					plugin,
				],
				{ cwd: temporary, encoding: "utf8", env },
			);

		fs.writeFileSync(html, "<!doctype html><p>Safe</p>");
		assert.equal(run().status, 0);

		fs.writeFileSync(html, "<!doctype html><script>unexpected()</script>");
		const result = run();
		assert.notEqual(result.status, 0, result.stdout + result.stderr);
		assert.match(result.stdout + result.stderr, /unapproved inline script/);
	} finally {
		fs.rmSync(temporary, { recursive: true, force: true });
	}
});
