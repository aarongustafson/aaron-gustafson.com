import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(
	new URL("./validate-markdown.js", import.meta.url),
);

function validate(t, files) {
	const directory = mkdtempSync(path.join(tmpdir(), "validate-markdown-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));

	for (const [name, contents] of Object.entries(files)) {
		const filePath = path.join(directory, name);
		mkdirSync(path.dirname(filePath), { recursive: true });
		writeFileSync(filePath, contents);
	}

	return spawnSync(process.execPath, [script, directory], { encoding: "utf8" });
}

test("accepts valid Markdown in nested folders and skips other files", (t) => {
	const result = validate(t, {
		"post.md": "---\ntitle: Hello\n---\n\nBody\n",
		"nested/plain.md": "# No front matter\n",
		"notes.txt": "---\nnot: [closed\n",
		".hidden/broken.md": "---\nnever closed\n",
	});

	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /Validated 2 Markdown files\./);
});

test("fails and names each file with broken front matter", (t) => {
	const result = validate(t, {
		"unclosed.md": "---\ntitle: Hello\n",
		"bad-yaml.md": "---\ntitle: [oops\n---\n",
		"fine.md": "Body\n",
	});

	assert.equal(result.status, 1);
	assert.match(result.stderr, /failed for 2 files/);
	assert.match(result.stderr, /unclosed\.md\n\s+Unclosed front matter/);
	assert.match(result.stderr, /bad-yaml\.md/);
	assert.doesNotMatch(result.stderr, /fine\.md/);
});
