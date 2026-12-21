import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

test("AT Protocol OAuth preserves cross-package validation details", () => {
	const require = createRequire(import.meta.resolve("@atproto/oauth-client"));
	const { OAuthResolverError } = require("./oauth-resolver-error.js");
	const { oauthAuthorizationServerMetadataValidator } = require("@atproto/oauth-types");
	const validation = oauthAuthorizationServerMetadataValidator.safeParse({
		issuer: 42,
	});
	assert.equal(validation.success, false);
	const error = OAuthResolverError.from(validation.error);
	assert.match(error.message, /issuer Expected string, received number/);
	assert.equal(error.cause, validation.error);
});

test("AT Protocol DID resolver classifies cross-package validation errors", async () => {
	const require = createRequire(import.meta.resolve("@atproto-labs/did-resolver"));
	const { DidResolverBase } = require("./did-resolver-base.js");
	const { didDocumentSchema } = require("@atproto/did");
	const resolver = new DidResolverBase({
		web: { resolve: async () => didDocumentSchema.parse({ id: 42 }) },
	});
	await assert.rejects(resolver.resolve("did:web:example.com"), {
		code: "did-document-format-error",
		status: 503,
	});
});
