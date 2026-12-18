// Netlify function to trigger GitHub workflow after successful deploy
const { jsonResponse } = require("../lib/security-headers.cjs");

exports.handler = async (event, context) => {
	// Only handle POST requests
	if (event.httpMethod !== "POST") {
		return jsonResponse(405, { error: "Method Not Allowed" });
	}

	// Verify it's from Netlify (basic security)
	const netlifySignature = event.headers["x-netlify-signature"];
	if (!netlifySignature) {
		return jsonResponse(401, { error: "Unauthorized" });
	}

	try {
		const { default: fetch } = await import("node-fetch");

		// Parse the webhook payload
		const payload = JSON.parse(event.body);

		// Only trigger on successful deploy
		if (payload.state !== "ready") {
			return jsonResponse(200, {
				message: "Deploy not ready yet, skipping syndication",
				state: payload.state,
			});
		}

		// Trigger GitHub Actions workflow
		const githubResponse = await fetch(
			"https://api.github.com/repos/aarongustafson/aaron-gustafson.com/dispatches",
			{
				method: "POST",
				headers: {
					Authorization: `token ${process.env.GITHUB_ACCESS_TOKEN}`,
					"Content-Type": "application/json",
					"User-Agent": "Netlify-Function/1.0",
				},
				body: JSON.stringify({
					event_type: "netlify-deploy-succeeded",
					client_payload: {
						deploy_id: payload.id,
						site_id: payload.site_id,
						deploy_url: payload.deploy_ssl_url,
						branch: payload.branch,
						timestamp: new Date().toISOString(),
					},
				}),
			},
		);

		if (githubResponse.ok) {
			console.log("✅ GitHub workflow triggered successfully");
			return jsonResponse(200, {
				success: true,
				message: "Syndication workflow triggered",
				deploy_id: payload.id,
			});
		} else {
			const errorText = await githubResponse.text();
			console.error("❌ Failed to trigger GitHub workflow:", errorText);
			return jsonResponse(500, {
				success: false,
				error: "Failed to trigger workflow",
				github_status: githubResponse.status,
			});
		}
	} catch (error) {
		console.error("❌ Error in webhook handler:", error);
		return jsonResponse(500, {
			success: false,
			error: error.message,
		});
	}
};
