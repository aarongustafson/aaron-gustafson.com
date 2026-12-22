# Agent instructions

## Netlify builds

Always include `[skip netlify]` in both the commit subject and the pull request
title when the changes do not alter generated HTML. This applies even when other
generated assets, such as CSS or JavaScript, change.

Assess the entire change, including templates, data, build configuration, and
dependencies. If generated HTML may change and you cannot determine otherwise,
do not add the marker without confirmation.

The marker can also skip the production deploy after merging. Any changed
assets will not be published until a subsequent non-skipped deploy.
