import { execFileSync } from "node:child_process";

export default {
	onPostBuild() {
		execFileSync(
			process.execPath,
			["--test", ".github/scripts/security-headers.test.js"],
			{
				env: { ...process.env, REQUIRE_BUILT_SECURITY: "1" },
				stdio: "inherit",
			},
		);
	},
};
