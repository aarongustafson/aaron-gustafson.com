/* jshint node: true */
import fs from "fs";
import gulp from "gulp";
import concat from "gulp-concat";
import rename from "gulp-rename";
import composer from "gulp-uglify/composer.js";
import path from "path";
import uglify from "uglify-es";
import config from "./config.js";
const { dest, src } = gulp;

let minify = composer(uglify, console);
const keepConsole = process.env.KEEP_CONSOLE === "true";
const shouldMinify = !keepConsole;

const source_folder = `${config.source}/_javascript`;
const destination_folder = `${config.static}/j`;
const dist = `${config.destination}/j`;
const isWatch = process.argv.includes("watch");
const form_saver_source = "node_modules/@aarongustafson/form-saver";

export async function copyThemeModules({
	packages = "node_modules/@aarongustafson",
	source = path.join(source_folder, "theme"),
	outputs = [destination_folder, dist],
} = {}) {
	await copyModules([
		[path.join(packages, "theme-switcher"), "theme-switcher"],
		[path.join(packages, "form-multi-switch"), "form-multi-switch"],
		[source, "theme"],
	], outputs);
}

export async function copyPostModules({
	packages = "node_modules/@aarongustafson",
	source = path.join(source_folder, "post-components"),
	outputs = [destination_folder, dist],
} = {}) {
	await copyModules([
		[path.join(packages, "img-alt-overlay"), "img-alt-overlay"],
		[path.join(packages, "print-link-list"), "print-link-list"],
		[path.join(packages, "list-filter"), "list-filter"],
		[source, "post-components"],
	], outputs);
}

async function copyModules(directories, outputs) {
	for (const [directory, name] of directories) {
		const files = await fs.promises.readdir(directory, { withFileTypes: true });
		for (const output of outputs) {
			const target = path.join(output, name);
			await fs.promises.mkdir(target, { recursive: true });
			for (const file of files.filter((entry) => entry.isFile() && entry.name.endsWith(".js"))) {
				await fs.promises.copyFile(
					path.join(directory, file.name),
					path.join(target, file.name),
				);
			}
		}
	}
}

function getFolders(dir) {
	return fs.readdirSync(dir).filter(function (file) {
		return fs.statSync(path.join(dir, file)).isDirectory();
	});
}

const copyFormSaver = () =>
	new Promise((resolve, reject) => {
		src(
			[
				path.join(form_saver_source, "define.js"),
				path.join(form_saver_source, "form-saver.js"),
			],
			{ base: form_saver_source },
		)
			.pipe(dest(path.join(destination_folder, "form-saver")))
			.pipe(dest(path.join(dist, "form-saver")))
			.on("finish", resolve)
			.on("error", reject);
	});

const scripts = async () => {
	await copyFormSaver();
	await copyThemeModules();
	await copyPostModules();

	const folders = getFolders(source_folder);

	for (const folder of folders
		// Exclude serviceworker folder as it has its own dedicated task
		.filter((folder) => !["serviceworker", "theme", "post-components"].includes(folder))) {
		await new Promise((resolve, reject) => {
			const folderPath = path.join(source_folder, folder);
			const outputFile = folder + ".js";
			const outputMin = folder + ".min.js";
			const sourcePattern =
				folder === "web-components"
					? [
						path.join(folderPath, "banner.js"),
						path.join(folderPath, "fullscreen-control.js"),
					]
					: folder === "post"
					? ["node_modules/dompurify/dist/purify.js", path.join(folderPath, "*.js")]
					: path.join(folderPath, "*.js");

			let stream = src(sourcePattern)
				// Concatenate files
				.pipe(concat(outputFile))

				// Write expanded version
				.pipe(dest(destination_folder))
				.pipe(dest(dist))

				// Prepare .min filename (contents may stay expanded for debugging)
				.pipe(rename({ suffix: ".min" }));

			if (shouldMinify) {
				stream = stream.pipe(
					minify({
						compress: {
							drop_console: keepConsole ? false : !isWatch, // Allow opting-in to console output for debugging
						},
					}),
				);
			}

			stream
				.pipe(dest(destination_folder))
				.pipe(dest(dist))
				.on("finish", resolve)
				.on("error", reject);
		});
	}
};

export default scripts;
