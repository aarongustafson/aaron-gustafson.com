import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { Parser } from "htmlparser2";

const config = fs.readFileSync("netlify.toml", "utf8");
const globalHeaders = config.match(
	/\[\[headers\]\]\s+for = "\/\*"\s+\[headers\.values\]([\s\S]*?)(?=\n\[\[|\n#|$)/,
)?.[1];
const policy = globalHeaders?.match(
	/^Content-Security-Policy = "([^"]+)"$/m,
)?.[1];
const directives = new Map(
	(policy || "").split(";").map((part) => {
		const [name, ...values] = part.trim().split(/\s+/);
		return [name, values];
	}),
);

test("security headers apply to all static paths", () => {
	assert.ok(globalHeaders);
	assert.ok(policy);
	assert.deepEqual(directives.get("default-src"), ["'self'"]);
	assert.deepEqual(directives.get("object-src"), ["'none'"]);
	assert.deepEqual(directives.get("base-uri"), ["'self'"]);
	assert.deepEqual(directives.get("frame-ancestors"), ["'self'"]);
	assert.ok(!directives.get("script-src").includes("'unsafe-inline'"));
	assert.match(globalHeaders, /Strict-Transport-Security = "max-age=31536000"/);
	assert.doesNotMatch(config, /X-XSS-Protection|Report-To|report-to/);
});

test("built HTML scripts and frames are covered by the policy", (t) => {
	if (!fs.existsSync("dist/index.html")) {
		assert.notEqual(
			process.env.REQUIRE_BUILT_SECURITY,
			"1",
			"Build output is required",
		);
		t.skip("Build output not present");
		return;
	}

	const scripts = new Set(directives.get("script-src"));
	const frames = new Set(directives.get("frame-src"));
	const problems = [];
	let count = 0;
	function scan(directory) {
		for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
			const file = path.join(directory, entry.name);
			if (entry.isDirectory()) {
				scan(file);
			} else if (entry.isFile() && file.endsWith(".html")) {
				count++;
				let inline;
				const parser = new Parser(
					{
						onopentag(name, attrs) {
							if (
								name === "script" &&
								!attrs.src &&
								!/^(application\/(ld\+)?json)$/i.test(attrs.type || "")
							) {
								inline = "";
							}
							if (
								name === "script" &&
								/^(https?:)?\/\//i.test(attrs.src || "")
							) {
								const origin = new URL(
									attrs.src,
									"https://example.com",
								).origin.replace(/^http:/, "https:");
								if (!scripts.has(origin))
									problems.push(`${file}: script ${origin}`);
							}
							if (
								name === "iframe" &&
								/^(https?:)?\/\//i.test(attrs.src || "")
							) {
								const origin = new URL(
									attrs.src,
									"https://example.com",
								).origin.replace(/^http:/, "https:");
								if (!frames.has(origin))
									problems.push(`${file}: frame ${origin}`);
							}
						},
						ontext(text) {
							if (inline !== undefined) inline += text;
						},
						onclosetag(name) {
							if (name === "script" && inline !== undefined) {
								const hash = createHash("sha256")
									.update(inline.replace(/\r\n?/g, "\n"))
									.digest("base64");
								if (!scripts.has(`'sha256-${hash}'`))
									problems.push(
										`${file}: unapproved inline script sha256-${hash}`,
									);
								inline = undefined;
							}
						},
					},
					{ decodeEntities: false },
				);
				parser.end(fs.readFileSync(file, "utf8"));
			}
		}
	}
	scan("dist");
	assert.ok(count > 0);
	assert.deepEqual(problems, []);
});
