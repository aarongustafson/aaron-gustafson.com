# Production deployment security runbook

The repository configuration is only part of this control. GitHub branch rules
and Netlify settings must be configured by administrators; this file does not
enable or verify them. Until the checks below are completed, production is not
protected. Do not record secret values or screenshots in the repository.

## GitHub: protect the production source

1. Confirm the production branch in Netlify. The configuration below assumes
   `main`; if it differs, update the workflow and dispatch target and protect
   the actual production branch before enabling deploys.
2. In GitHub Settings → Rules → Rulesets, create an **active** branch ruleset
   targeting `main`. Require pull requests, block force pushes and deletion,
   and require status checks to pass before merging. Require branches to be
   up to date before merging (or use a merge queue).
3. After the new workflow has run, select **Build and test** from
   **GitHub Actions** as the required check, not “any source.” The `Build`
   workflow runs on pull requests and merge queues with read-only permissions;
   it installs the lockfile, runs tests, and performs a clean site build using
   the PR's committed webmention cache. Do not use a path filter or permit
   skipped checks for this required job.
4. Require at least one independent approval, dismiss stale approvals, and
   require approval of the most recent reviewable push where staffing permits.
   Pay particular attention to deployment configuration, workflows, plugins,
   dependencies, and the required check itself. If no independent reviewer is
   available, record that gap rather than claiming review is enforced.
5. Apply the rules to administrators and integrations. Do not grant routine
   bypass access. Restrict repository write, Actions dispatch, ruleset editing,
   and app installation permissions to accounts that need them. Protect
   credentials with MFA and review access periodically.

If GitHub's plan or repository settings cannot enforce a control, treat it as
an open risk and do not call the deployment protected.

### Emergency procedure

Only a repository administrator may temporarily grant an emergency bypass.
Record the reason, approver, actor, change, and start time in the incident
record; use a pull request and checks if at all possible. Remove the bypass
immediately afterward, verify the ruleset is active, review the resulting
commit and deployment independently, and record the end time and follow-up.
Do not use a standing bypass for automation or routine publishing.

## Netlify: isolate deploy contexts

1. In the production site's build settings, confirm the linked repository,
   production branch (`main`), build command, publish directory, automatic
   publishing, and Deploy Preview and branch-deploy settings. Review who can
   change these settings, publish, manually deploy, create build hooks, or
   install integrations. Disable unused alternate publishing paths or apply
   equivalent review and authorization to them.
2. Review **all** site and team environment variables, including inherited
   values and branch-specific overrides. Netlify defaults can expose the same
   value to every context. Set production credentials to production only,
   with no shared/default or preview fallback containing a production value.
   Limit scopes to the services that need them. The dispatch plugin needs
   `GITHUB_TOKEN` in **production Builds** only, not Functions or previews;
   use a dedicated token with only the required repository Actions permissions.
   Keep social credentials in GitHub Actions, not Netlify previews. Rotate any
   credential that may have been exposed, including retired
   `GITHUB_ACCESS_TOKEN` credentials.
3. The dispatch plugin in `netlify.toml` is production-only and explicitly
   targets `main`. Do not install a second global copy in the Netlify UI.
   Review UI-installed plugins, notifications, build hooks, Functions, Edge
   Functions, caches, and external integrations for preview access to
   production credentials or side effects. Disable unsafe paths; use isolated
   non-production services and caches for previews where needed. The removed
   legacy functions no longer update repository caches or dispatch syndication;
   do not restore them as public endpoints or give them a bypass to `main`.
4. A pull request can change its own build configuration. Context-scoping in
   the checked-in file is therefore defense in depth, not a secret boundary:
   enforce isolation in Netlify settings independently of repository code. If
   the site or plan cannot prevent untrusted builds from accessing production
   secrets or causing production effects, disable those preview builds until
   isolation is in place.

## Webmention cache refresh

The **Refresh webmentions** workflow runs daily at 07:17 UTC and can also be
started manually on `main`. Configure `WEBMENTION_IO_TOKEN` as a GitHub Actions
secret; the separate Netlify variable is not available to GitHub Actions.
Allow GitHub Actions to create pull requests in repository Actions settings.

The workflow executes only trusted `main` code. It creates a cache-only PR or
updates the existing open automation PR, without force-pushing. It imports
only the three webmention cache files from that branch, never its executable
code. If multiple automation PRs exist, the branch contains unrelated changes,
the branch moves, or `main` changes the same cache, the workflow fails rather
than guessing; resolve the PR and retry.

The PR title and commits include `[skip netlify]`. Preserve the marker in the
merge commit if the production deploy should also be skipped; refreshed
mentions will appear on the next non-skipped production deploy. GitHub may
require an administrator to approve checks on PRs created or updated with
`GITHUB_TOKEN`. Merge only after the required check for the latest commit
succeeds. The workflow does not modify other PRs; update their branches after
the cache PR is merged if they need the newest mentions.

Netlify preserves the checked-out webmention files when restoring `_cache`
and does not fetch new webmentions during builds. Verify the first scheduled
or manually requested refresh, the resulting PR and checks, and a subsequent
production deploy before relying on this flow.

## Verification

After configuration, record the date, administrator, settings reviewed, and
pass/fail results in a private operational record; never record secret values.
Repeat after changes to the site, integrations, permissions, or rules.

- Use a disposable branch and a non-bypass account: direct and force pushes
  to `main` and branch deletion must be rejected. A PR must not merge with a
  missing, failing, or pending **Build and test** check or without the
  configured approval. Confirm the check is attributed to GitHub Actions.
- Use a harmless fork PR and a branch deploy to check each preview context.
  Confirm production credential keys are absent (report only present/absent,
  never values), including in Functions, and inspect build and integration
  logs to confirm neither dispatches syndication nor causes production side
  effects. Check UI-configured hooks and plugins as well as repository code.
- Confirm a reviewed production deploy runs the dispatch plugin against
  `main`; verify the resulting workflow run without causing duplicate social
  posts. Review the scheduled and manual syndication triggers separately:
  they can also publish and must remain restricted to authorized users.
- Verify no other Netlify site, manual publish path, credential, or GitHub
  integration can update production outside the protected path.
