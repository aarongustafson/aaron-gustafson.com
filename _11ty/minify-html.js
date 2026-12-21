import htmlmin from "html-minifier-terser";

export default function minifyHtml(content) {
	if (!(this.page.outputPath || "").endsWith(".html")) return content;

	return htmlmin.minify(content, {
		collapseWhitespace: true,
		conservativeCollapse: true,
		continueOnParseError: true,
		removeComments: true,
		ignoreCustomFragments: [
			/<script\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/script\b[^>]*>/gi,
		],
	});
}
