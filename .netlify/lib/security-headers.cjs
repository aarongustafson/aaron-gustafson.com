const headers = Object.freeze({
	"Content-Security-Policy":
		"default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'none'",
	"Strict-Transport-Security": "max-age=31536000",
	"X-Content-Type-Options": "nosniff",
	"X-Frame-Options": "DENY",
	"Referrer-Policy": "no-referrer",
});

exports.headers = headers;
exports.jsonResponse = (statusCode, body) => ({
	statusCode,
	headers: {
		...headers,
		"Content-Type": "application/json; charset=utf-8",
	},
	body: JSON.stringify(body),
});
