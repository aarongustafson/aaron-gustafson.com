import GetSVGContents from "eleventy-plugin-svg-contents/src/getSvgContents.js";

// eleventy-plugin-svg-contents re-reads and re-parses the file on every call
export default function svgContents(config) {
	const cache = new Map();

	// Pick up edited SVGs between watch/serve rebuilds
	config.on("eleventy.before", () => cache.clear());

	config.addFilter("svgContents", (file, className, extractTag = "svg") => {
		const key = JSON.stringify([file, className, extractTag]);
		if (!cache.has(key)) {
			cache.set(key, new GetSVGContents(file, className, extractTag).getSvg());
		}
		return cache.get(key);
	});
}
