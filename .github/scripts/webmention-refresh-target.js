import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

export function getPullRequestNumber(run, repository) {
	if (
		run.event !== "pull_request" ||
		run.conclusion !== "success" ||
		run.path !== ".github/workflows/request-webmention-refresh.yml" ||
		run.head_repository?.full_name !== repository ||
		!Array.isArray(run.pull_requests) ||
		run.pull_requests.length !== 1 ||
		!Number.isSafeInteger(run.pull_requests[0].number) ||
		run.pull_requests[0].number < 1
	) {
		throw new Error("Untrusted or ambiguous webmention refresh request");
	}
	return run.pull_requests[0].number;
}

export function validatePullRequest(run, pull, repository) {
	const number = getPullRequestNumber(run, repository);
	const head = pull.head;
	if (
		pull.number !== number ||
		pull.state !== "open" ||
		pull.base?.ref !== "main" ||
		pull.base?.repo?.full_name !== repository ||
		head?.repo?.full_name !== repository ||
		typeof head.ref !== "string" ||
		head.ref === "main" ||
		head.ref !== run.head_branch ||
		!/^[0-9a-f]{40}$/.test(head.sha) ||
		head.sha !== run.head_sha
	) {
		throw new Error("Pull request is no longer an eligible refresh target");
	}
	execFileSync("git", ["check-ref-format", `refs/heads/${head.ref}`]);
	return { number, headRef: head.ref, headSha: head.sha };
}

async function main() {
	const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
	const repository = process.env.GITHUB_REPOSITORY;
	const number = getPullRequestNumber(event.workflow_run, repository);
	const response = await fetch(
		`${process.env.GITHUB_API_URL}/repos/${repository}/pulls/${number}`,
		{
			headers: {
				Authorization: `Bearer ${process.env.GH_TOKEN}`,
				Accept: "application/vnd.github+json",
			},
		},
	);
	if (!response.ok) {
		throw new Error(`Could not read pull request #${number}: HTTP ${response.status}`);
	}
	const target = validatePullRequest(event.workflow_run, await response.json(), repository);
	fs.appendFileSync(
		process.env.GITHUB_OUTPUT,
		`pr_number=${target.number}\nhead_ref=${target.headRef}\nhead_sha=${target.headSha}\n`,
	);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await main();
}
