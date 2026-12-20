import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { Parser } from "htmlparser2";
import minifyHtml from "../../_11ty/minify-html.js";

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

test("production HTML minification preserves inline scripts and preformatted text", async () => {
	const script =
		"\n  const message = 'hello world';\n  console.log(message);\n";
	const source = `<!doctype html>\n<!-- comment -->\n<!\u2013 legacy \u2013>\n<p>  hello   world  </p>\n<pre>  keep   spaces\n  here</pre>\n<script>${script}</script>\n<script type="importmap">{ "imports": {} }</script>\n<script data-test=">">${script}</script extra>`;
	const output = await minifyHtml.call(
		{ page: { outputPath: "dist/test.html" } },
		source,
	);
	assert.ok(!output.includes("<!-- comment -->"));
	assert.ok(output.includes("<!\u2013 legacy \u2013>"));
	assert.ok(output.includes("<p> hello world </p>"));
	assert.ok(output.includes("<pre>  keep   spaces\n  here</pre>"));
	assert.ok(output.includes(`<script>${script}</script>`));
	assert.ok(
		output.includes('<script type="importmap">{ "imports": {} }</script>'),
	);
	assert.ok(output.includes(`<script data-test=">">${script}</script extra>`));
	assert.equal(
		await minifyHtml.call({ page: { outputPath: "dist/feed.xml" } }, source),
		source,
	);
});

test("security headers apply to all static paths", () => {
	assert.ok(globalHeaders);
	assert.ok(policy);
	assert.deepEqual(directives.get("default-src"), ["'self'"]);
	assert.deepEqual(directives.get("object-src"), ["'none'"]);
	assert.deepEqual(directives.get("base-uri"), ["'self'"]);
	assert.deepEqual(directives.get("frame-ancestors"), ["'self'"]);
	assert.ok(!directives.get("script-src").includes("'unsafe-inline'"));
	assert.ok(!directives.has("upgrade-insecure-requests"));
	for (const origin of [
		"https://api.github.com",
		"https://res.cloudinary.com",
	]) {
		assert.ok(directives.get("connect-src").includes(origin));
	}
	for (const origin of [
		"https://learn.microsoft.com",
		"https://web.archive.org",
	]) {
		assert.ok(directives.get("media-src").includes(origin));
	}
	assert.match(config, /Content-Security-Policy = "default-src \*/);
	assert.match(globalHeaders, /Strict-Transport-Security = "max-age=31536000"/);
	assert.doesNotMatch(config, /X-XSS-Protection|Report-To|report-to/);
});

test("dynamic handlers apply strict security headers to their responses", async () => {
	assert.equal(
		edgeHeaders["Content-Security-Policy"],
		"default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'none'",
	);
	assert.equal(edgeHeaders["Strict-Transport-Security"], "max-age=31536000");

	const latestLinks = await (
		await import("../../.netlify/edge-functions/latest-links.js")
	).default();
	assert.equal(
		latestLinks.headers.get("content-security-policy"),
		edgeHeaders["Content-Security-Policy"],
	);
	assert.equal(
		latestLinks.headers.get("strict-transport-security"),
		edgeHeaders["Strict-Transport-Security"],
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
			edgeHeaders["Content-Security-Policy"],
		);
		assert.equal(
			response.headers.get("strict-transport-security"),
			edgeHeaders["Strict-Transport-Security"],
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
			return (
				url.origin === allowed.origin &&
				(allowed.pathname === "/" ||
					(allowed.pathname.endsWith("/")
						? url.pathname.startsWith(allowed.pathname)
						: url.pathname === allowed.pathname))
			);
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
