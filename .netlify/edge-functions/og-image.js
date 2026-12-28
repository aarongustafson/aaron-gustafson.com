// Simple Open Graph scraper implementation for Deno/Edge Functions
import { headers as securityHeaders } from "../lib/security-headers.js";

function findMetaContent(html, key, value) {
	// Quoted values may contain ">"
	for (const [tag] of html.matchAll(/<meta\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)) {
		const attributes = {};
		let index = 5;

		while (index < tag.length) {
			while (/\s/.test(tag[index] || "")) index++;
			if (tag[index] === ">" || index >= tag.length) break;
			if (tag[index] === "/") {
				index++;
				continue;
			}

			const nameStart = index;
			while (index < tag.length && !/[\s=/>]/.test(tag[index])) index++;
			if (index === nameStart) {
				index++;
				continue;
			}

			const name = tag.slice(nameStart, index).toLowerCase();
			while (/\s/.test(tag[index] || "")) index++;

			let attributeValue = "";
			if (tag[index] === "=") {
				index++;
				while (/\s/.test(tag[index] || "")) index++;

				const quote = tag[index];
				if (quote === '"' || quote === "'") {
					const valueStart = ++index;
					while (index < tag.length && tag[index] !== quote) index++;
					attributeValue = tag.slice(valueStart, index);
					if (tag[index] === quote) index++;
				} else {
					const valueStart = index;
					while (index < tag.length && !/[\s>]/.test(tag[index])) index++;
					attributeValue = tag.slice(valueStart, index);
				}
			}

			attributes[name] ??= attributeValue; // HTML keeps the first duplicate
		}

		if (attributes[key]?.toLowerCase() === value && attributes.content) {
			return attributes.content;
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
