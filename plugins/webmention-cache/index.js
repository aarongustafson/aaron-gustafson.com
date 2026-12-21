import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const files = [
	"webmentions.json",
	"webmentions_processed.json",
	"webmentions_processed.gz",
];

export async function restoreCache(utils, directory = "./_cache/") {
	const backup = await fs.mkdtemp(path.join(os.tmpdir(), "webmention-cache-"));
	const present = new Set();
	try {
		for (const file of files) {
			try {
				await fs.copyFile(path.join(directory, file), path.join(backup, file));
				present.add(file);
			} catch (error) {
				if (error.code !== "ENOENT") throw error;
			}
		}
		try {
			await utils.cache.restore(directory);
		} finally {
			await fs.mkdir(directory, { recursive: true });
			for (const file of files) {
				const target = path.join(directory, file);
				if (present.has(file)) {
					await fs.copyFile(path.join(backup, file), target);
				} else {
					await fs.rm(target, { force: true });
				}
			}
		}
	} finally {
		await fs.rm(backup, { recursive: true, force: true });
	}
}

export default {
	async onPreBuild({ utils }) {
		await restoreCache(utils);
	},
	async onPostBuild({ utils }) {
		await utils.cache.save("./_cache/");
	},
};
