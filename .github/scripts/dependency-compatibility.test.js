import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

test("AT Protocol OAuth reports schema validation errors without throwing", () => {
	const require = createRequire(import.meta.resolve("@atproto/oauth-client"));
	const { OAuthResolverError } = require("./oauth-resolver-error.js");
	const { z } = require("zod");
	const validation = z.string().safeParse(42);
	assert.equal(validation.success, false);
	const error = OAuthResolverError.from(validation.error);
	assert.match(error.message, /Unable to resolve identity/);
	assert.equal(error.cause, validation.error);
});
