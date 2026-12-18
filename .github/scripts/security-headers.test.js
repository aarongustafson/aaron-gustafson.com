import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { Parser } from "htmlparser2";

const require = createRequire(import.meta.url);
const {
	headers: functionHeaders,
} = require("../../.netlify/lib/security-headers.cjs");
const {
	handler: syndicateHandler,
} = require("../../.netlify/functions/syndicate-trigger.cjs");
const { headers: edgeHeaders } =
	await import("../../.netlify/lib/security-headers.js");

const config = fs.readFileSync("netlify.toml", "utf8");
const globalHeaders = config.match(
	/\[\[headers\]\]\s+for = "\/\*"\s+\[headers\.values\]([\s\S]*?)(?=\n\[\[|\n#|$)/,
)?.[1];
const policy = globalHeaders?.match(
	/^Content-Security-Policy-Report-Only = "([^"]+)"$/m,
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
	for (const origin of ["https://api.github.com", "https://res.cloudinary.com"]) {
		assert.ok(directives.get("connect-src").includes(origin));
	}
	for (const origin of ["https://learn.microsoft.com", "https://web.archive.org"]) {
		assert.ok(directives.get("media-src").includes(origin));
	}
	assert.match(config, /Content-Security-Policy = "default-src \*/);
	assert.match(globalHeaders, /Strict-Transport-Security = "max-age=31536000"/);
	assert.doesNotMatch(config, /X-XSS-Protection|Report-To|report-to/);
});

test("dynamic handlers apply strict security headers to their responses", async () => {
	assert.deepEqual(edgeHeaders, functionHeaders);
	assert.equal(
		functionHeaders["Content-Security-Policy"],
		"default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'none'",
	);
	assert.equal(
		functionHeaders["Strict-Transport-Security"],
		"max-age=31536000",
	);

	for (const [event, expectedStatus] of [
		[{ httpMethod: "GET", headers: {} }, 405],
		[{ httpMethod: "POST", headers: {} }, 401],
		[
			{
				httpMethod: "POST",
				headers: { "x-netlify-signature": "present" },
				body: JSON.stringify({ state: "building" }),
			},
			200,
		],
	]) {
		const response = await syndicateHandler(event, {});
		assert.equal(response.statusCode, expectedStatus);
		assert.deepEqual(
			Object.fromEntries(
				Object.entries(functionHeaders).map(([name, value]) => [
					name.toLowerCase(),
					value,
				]),
			),
			Object.fromEntries(
				Object.entries(response.headers)
					.filter(([name]) => name !== "Content-Type")
					.map(([name, value]) => [name.toLowerCase(), value]),
			),
		);
		assert.equal(
			response.headers["Content-Type"],
			"application/json; charset=utf-8",
		);
	}

	const latestLinks = await (
		await import("../../.netlify/edge-functions/latest-links.js")
	).default();
	assert.equal(
		latestLinks.headers.get("content-security-policy"),
		functionHeaders["Content-Security-Policy"],
	);
	assert.equal(
		latestLinks.headers.get("strict-transport-security"),
		functionHeaders["Strict-Transport-Security"],
	);
	await latestLinks.body.cancel();

	const previousDeno = globalThis.Deno;
	globalThis.Deno = { env: { get: () => "expected-secret" } };
	try {
		const response = await (
			await import("../../.netlify/edge-functions/og-image.js")
		).default(new Request("https://example.com/api/og-image"));
		assert.equal(response.status, 511);
		assert.equal(
			response.headers.get("content-security-policy"),
			functionHeaders["Content-Security-Policy"],
		);
		assert.equal(
			response.headers.get("strict-transport-security"),
			functionHeaders["Strict-Transport-Security"],
		);
	} finally {
		if (previousDeno === undefined) delete globalThis.Deno;
		else globalThis.Deno = previousDeno;
	}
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
	const allows = (sources, value) => {
		const url = new URL(value, "https://example.com");
		if (url.protocol === "http:") url.protocol = "https:";
		return [...sources].some((source) => {
			if (!source.startsWith("https://")) return false;
			const allowed = new URL(source);
			return url.origin === allowed.origin &&
				(allowed.pathname === "/" ||
					(allowed.pathname.endsWith("/")
						? url.pathname.startsWith(allowed.pathname)
						: url.pathname === allowed.pathname));
		});
	};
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
								if (!allows(scripts, attrs.src))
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
								if (!allows(frames, attrs.src))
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
