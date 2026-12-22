#!/usr/bin/env bash
set -euo pipefail

target="$RUNNER_TEMP/webmention-pr.json"
cache_files=(
  _cache/webmentions.json
  _cache/webmentions_processed.json
  _cache/webmentions_processed.gz
)

fail() {
  echo "Webmention refresh: $*" >&2
  exit 1
}

prepare() {
  local matches count branch head base file
  matches=$(gh pr list --repo "$GITHUB_REPOSITORY" --state open --base main \
    --limit 1000 --json number,title,headRefName,headRefOid,author,isCrossRepository \
    --jq '[.[] | select((.author.login == "app/github-actions" or .author.login == "github-actions[bot]") and (.headRefName | startswith("automation/webmentions-")))]')
  count=$(jq length <<< "$matches")
  (( count <= 1 )) || fail "multiple open automation PRs; resolve them before retrying"
  if (( count == 0 )); then
    [[ "$GITHUB_RUN_ID" =~ ^[0-9]+$ && "$GITHUB_RUN_ATTEMPT" =~ ^[0-9]+$ ]] ||
      fail "invalid run identifier"
    branch="automation/webmentions-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
    jq -n --arg branch "$branch" '{branch: $branch, head: null, number: null}' > "$target"
    return
  fi

  [[ "$(jq -r '.[0].isCrossRepository' <<< "$matches")" == false ]] ||
    fail "automation PR must originate in this repository"
  jq -e '.[0].title | contains("[skip netlify]")' <<< "$matches" >/dev/null ||
    fail "automation PR title is missing [skip netlify]"
  branch=$(jq -r '.[0].headRefName' <<< "$matches")
  head=$(jq -r '.[0].headRefOid' <<< "$matches")
  [[ "$head" =~ ^[0-9a-f]{40}$ ]] || fail "invalid PR head"
  git check-ref-format "refs/heads/$branch"
  git fetch --no-tags origin "refs/heads/$branch"
  [[ "$(git rev-parse FETCH_HEAD)" == "$head" ]] || fail "PR branch changed during lookup"
  base=$(git merge-base HEAD "$head")
  git diff --quiet "$base" "$head" -- . \
    ':(exclude)_cache/webmentions.json' \
    ':(exclude)_cache/webmentions_processed.json' \
    ':(exclude)_cache/webmentions_processed.gz' ||
    fail "automation PR contains non-cache changes; resolve them manually"
  git diff --quiet "$base" HEAD -- "${cache_files[@]}" ||
    fail "main changed the webmention cache since this PR began; resolve it manually"
  for file in "${cache_files[@]}"; do
    if [[ "$(git ls-tree --name-only "$head" -- "$file")" == "$file" ]]; then
      git show "$head:$file" > "$file"
    else
      rm -f -- "$file"
    fi
  done
  jq '.[0] | {branch: .headRefName, head: .headRefOid, number: .number}' <<< "$matches" > "$target"
}

publish() {
  local branch head number main remote_main remote_head live file blob tree commit auth
  [[ -f "$target" ]] || fail "missing prepared PR metadata"
  branch=$(jq -r .branch "$target")
  head=$(jq -r '.head // empty' "$target")
  number=$(jq -r '.number // empty' "$target")
  git check-ref-format "refs/heads/$branch"
  main=$(git rev-parse HEAD)
  remote_main=$(git ls-remote origin refs/heads/main)
  [[ "$remote_main" == "$main"$'\t'refs/heads/main ]] ||
    fail "main changed during refresh; retry with the latest main"
  git read-tree "$main"
  for file in "${cache_files[@]}"; do
    if [[ -f "$file" ]]; then
      blob=$(git hash-object -w -- "$file")
      git update-index --add --cacheinfo "100644,$blob,$file"
    else
      git update-index --force-remove -- "$file"
    fi
  done
  if [[ -n "$head" ]]; then
    [[ "$head" =~ ^[0-9a-f]{40}$ && "$number" =~ ^[0-9]+$ ]] ||
      fail "invalid prepared PR metadata"
    live=$(gh pr view "$number" --repo "$GITHUB_REPOSITORY" \
      --json state,title,headRefName,headRefOid,isCrossRepository)
    jq -e --arg branch "$branch" --arg head "$head" \
      '.state == "OPEN" and .headRefName == $branch and .headRefOid == $head and
       .isCrossRepository == false and (.title | contains("[skip netlify]"))' \
      <<< "$live" >/dev/null || fail "PR was closed or changed during refresh; retry"
    remote_head=$(git ls-remote origin "refs/heads/$branch")
    [[ "$remote_head" == "$head"$'\t'"refs/heads/$branch" ]] ||
      fail "PR branch changed during refresh; retry"
    if git diff --cached --quiet "$head" --; then
      echo "Webmention cache PR is already current."
      return
    fi
  elif git diff --cached --quiet "$main" --; then
    echo "No webmention cache changes."
    return
  fi
  tree=$(git write-tree)
  if [[ -n "$head" ]]; then
    if git merge-base --is-ancestor "$main" "$head"; then
      commit=$(printf '%s\n' 'Refresh webmention cache [skip netlify]' | git commit-tree "$tree" -p "$head")
    else
      commit=$(printf '%s\n' 'Refresh webmention cache [skip netlify]' | git commit-tree "$tree" -p "$head" -p "$main")
    fi
  else
    [[ -z "$(git ls-remote origin "refs/heads/$branch")" ]] ||
      fail "new automation branch already exists"
    commit=$(printf '%s\n' 'Refresh webmention cache [skip netlify]' | git commit-tree "$tree" -p "$main")
  fi
  auth=$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')
  git -c "http.extraheader=AUTHORIZATION: basic $auth" push origin "$commit:refs/heads/$branch"
  if [[ -z "$number" ]]; then
    gh pr create --repo "$GITHUB_REPOSITORY" --base main --head "$branch" \
      --title 'Refresh webmentions [skip netlify]' \
      --body 'Daily webmention cache refresh. Review and merge when ready. Netlify will deploy these changes with the next non-skipped production build.'
  fi
}

case "${1:-}" in
  prepare) prepare ;;
  publish) publish ;;
  *) fail "expected prepare or publish" ;;
esac
