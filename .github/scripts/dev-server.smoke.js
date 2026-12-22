import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "../..");

async function waitFor(description, check, child, output, timeout = 180_000) {
	const deadline = Date.now() + timeout;
	while (Date.now() < deadline) {
		if (child.exitCode !== null || child.signalCode !== null) {
			throw new Error(
				`Development command exited while waiting for ${description}:\n${output()}`,
			);
		}
		if (/exited with (?:code [1-9]\d*|signal )/.test(output())) {
			throw new Error(
				`Development process failed while waiting for ${description}:\n${output()}`,
			);
		}
		const result = await check();
		if (result) return result;
		await delay(500);
	}
	throw new Error(`Timed out waiting for ${description}:\n${output()}`);
}

function processGroupMembers(group) {
	const processes = execFileSync("ps", ["-ax", "-o", "pid=,pgid="], {
		encoding: "utf8",
	});
	return processes
		.trim()
		.split("\n")
		.map((line) => line.trim().split(/\s+/).map(Number))
		.filter(([, pgid]) => pgid === group)
		.map(([pid]) => pid);
}

async function stopProcessGroup(child) {
	for (const signal of ["SIGTERM", "SIGKILL"]) {
		const pids = processGroupMembers(child.pid);
		for (const pid of pids) {
			try {
				process.kill(pid, signal);
			} catch (error) {
				if (error.code !== "ESRCH") throw error;
			}
		}
		for (let attempt = 0; attempt < 20; attempt++) {
			if (processGroupMembers(child.pid).length === 0) return;
			await delay(100);
		}
	}
	assert.fail(`Could not stop development processes in group ${child.pid}`);
}

test(
	"development server starts and Gulp rebuilds JavaScript changes",
	{ timeout: 300_000 },
	async (t) => {
		const temporary = await fs.mkdtemp(
			path.join(os.tmpdir(), "site-dev-smoke-"),
		);
		let child;
		t.after(async () => {
			if (child?.pid) await stopProcessGroup(child);
			await fs.rm(temporary, { recursive: true, force: true });
		});

		const excluded = new Set([".git", ".env", "node_modules", "dist"]);
		await fs.cp(root, temporary, {
			recursive: true,
			mode: constants.COPYFILE_FICLONE,
			filter: (source) => {
				const relative = path.relative(root, source);
				const first = relative.split(path.sep)[0];
				return !excluded.has(first) && !first.startsWith(".env.");
			},
		});
		await fs.symlink(
			path.join(root, "node_modules"),
			path.join(temporary, "node_modules"),
			"dir",
		);

		const probe = `dev-smoke-${process.pid}-${Date.now()}`;
		await fs.writeFile(
			path.join(temporary, "src", "dev-smoke.md"),
			`---\npermalink: /dev-smoke/index.html\n---\n${probe}\n`,
		);
		const script = path.join(
			temporary,
			"src",
			"_javascript",
			"main",
			"dev-smoke.js",
		);
		await fs.writeFile(script, `window.devSmoke = "${probe}-before";\n`);

		child = spawn("npm", ["start"], {
			cwd: temporary,
			detached: true,
			env: {
				...process.env,
				DISABLE_IMAGE_OPTIMIZATION: "1",
				WEBMENTION_DISABLE_FETCH: "true",
			},
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		for (const stream of [child.stdout, child.stderr]) {
			stream.setEncoding("utf8");
			stream.on("data", (chunk) => {
				output = (output + chunk).slice(-100_000);
			});
		}
		const port = await waitFor(
			"the Gulp watcher and Eleventy server",
			() => {
				const match = output.match(/Server at http:\/\/localhost:(\d+)\//);
				return output.includes("Watching for changes...") && match?.[1];
			},
			child,
			() => output,
		);
		const base = `http://localhost:${port}`;
		const page = await fetch(`${base}/dev-smoke/`, {
			signal: AbortSignal.timeout(10_000),
		});
		assert.equal(page.status, 200);
		assert.match(await page.text(), new RegExp(probe));

		const readBundle = async () => {
			const response = await fetch(`${base}/j/main.js`, {
				signal: AbortSignal.timeout(10_000),
			});
			assert.equal(response.status, 200);
			return response.text();
		};
		assert.match(await readBundle(), new RegExp(`${probe}-before`));
		await fs.writeFile(script, `window.devSmoke = "${probe}-after";\n`);
		await waitFor(
			"the updated JavaScript bundle",
			async () => (await readBundle()).includes(`${probe}-after`),
			child,
			() => output,
			60_000,
		);
	},
);
