// Simple Open Graph scraper implementation for Deno/Edge Functions
import { headers as securityHeaders } from "../lib/security-headers.js";

function findMetaContent(html, key, value) {
	// Quoted values may contain ">"
	for (const [tag] of html.matchAll(/<meta\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
		const attributes = {};
		for (const [, name, double, single] of tag.matchAll(
			/\s([^\s=<>"'/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
		)) {
			attributes[name.toLowerCase()] = double ?? single;
		}

		if (attributes[key]?.toLowerCase() === value && attributes.content) {
			return attributes.content.replaceAll("&amp;", "&");
		}
	}
	return false;
}

async function extractOgImage(url) {
	try {
		const response = await fetch(url, {
			redirect: "follow",
			headers: {
				Accept: "text/html",
				"user-agent":
					"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/112.0.0.0 Safari/537.36",
			},
		});

		if (!response.ok) {
			return false;
		}

		const html = await response.text();

		return (
			findMetaContent(html, "property", "og:image") ||
			// Fallback to other image meta tags
			findMetaContent(html, "name", "twitter:image")
		);
	} catch (error) {
		console.error("Error extracting OG image:", error);
		return false;
	}
}

export default async function ogImage(req) {
	let url = new URL(req.url);

	const api_key = url.searchParams.get("key");
	if (api_key != Deno.env.get("WEBMENTION_APP_TOKEN")) {
		return new Response("", {
			status: 511,
			headers: {
				...securityHeaders,
				"Content-Type": "text/plain; charset=utf-8",
			},
		});
	}

	const targetUrl = url.searchParams.get("url");

	const image = await extractOgImage(targetUrl);
	console.log("Extracted image:", image);

	return new Response(JSON.stringify({ image }), {
		headers: {
			...securityHeaders,
			"Content-Type": "application/json; charset=utf-8",
		},
	});
}
