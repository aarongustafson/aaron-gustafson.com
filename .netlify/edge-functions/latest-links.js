const INTERVAL_MINUTES = 60 * 60 * 1000;
import JSONFeedStream from "./JSONFeedStream.js";
import { headers as securityHeaders } from "../lib/security-headers.js";

export default async function latestLinks() {
	const body = JSONFeedStream(
		"https://www.aaron-gustafson.com/feeds/latest-links.json",
		INTERVAL_MINUTES,
	);
	return new Response(body, {
		headers: {
			...securityHeaders,
			"Content-Type": "text/event-stream",
		},
	});
}
