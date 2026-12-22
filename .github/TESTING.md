# Testing & Development Guide

## Development server smoke test

Run `npm run test:dev` to start the real development command in an isolated
temporary copy, check that Eleventy serves a page, and verify that Gulp
rebuilds JavaScript after a source edit. CI runs this separately from `npm test`.

## 🧪 Test Modes Available

### 1. **Local Testing** (Recommended for Development)

```bash
# Install dependencies first
npm ci

# Run local test (no API calls made)
./.github/scripts/test-syndication.sh
```

### 2. **GitHub Actions Test Mode**

1. Go to your repository → Actions tab
2. Select "Syndicate Content to Social Media"
3. Click "Run workflow"
4. ✅ **Enable "Run in test mode"**
5. Choose content type and run

### 3. **Environment Variable Testing**

```bash
# Set test mode in environment
export TEST_MODE=true

# Run individual scripts
node .github/scripts/syndicate-posts.js
node .github/scripts/syndicate-links.js
```

## 🔍 What Test Mode Does

### ✅ **Safe Operations** (Always Performed):

- ✅ Fetches RSS feeds from your live site
- ✅ Processes content (HTML stripping, formatting)
- ✅ Checks cache for new items since last run
- ✅ Generates screenshot URLs
- ✅ Validates all content processing logic
- ✅ Shows exactly what **would** be posted

### ❌ **Disabled in Test Mode** (No Real Posts):

- ❌ No actual API calls to social platforms
- ❌ No posts to LinkedIn, Mastodon, Buffer, Pinterest
- ❌ No IFTTT webhook triggers
- ❌ The syndication cache is **not** updated (so you can re-test)

**Exception:** On a manual GitHub Actions run, setting **Bootstrap cache before**
seeds the cache before test mode runs. That cache is saved even if **Run in test
mode** is enabled. Use this option only when you intend to mark older items as
already syndicated; enable **Bootstrap cache only** to seed without posting.

## 🚀 Production Deployment Steps

### Phase 1: Test Everything

```bash
# 1. Test locally first
./.github/scripts/test-syndication.sh

# 2. Test in GitHub Actions (with test mode enabled)
# Go to Actions → Manual trigger → Enable test mode

# 3. Verify all content processing works correctly
```

### Phase 2: Set Up API Credentials

```bash
# Add these secrets in GitHub repo settings:
IFTTT_KEY
MASTODON_ACCESS_TOKEN
MASTODON_SERVER_URL
BUFFER_ACCESS_TOKEN
BUFFER_ORGANIZATION_ID
BUFFER_TWITTER_PROFILE_ID
BUFFER_BLUESKY_PROFILE_ID
SCREENSHOT_API_KEY (optional)
```

### Phase 3: Live Testing

```bash
# 1. Run workflow WITHOUT test mode on existing content
# 2. Check that cache properly prevents re-posting
# 3. Verify one new post/link gets syndicated correctly
```

### Phase 4: Deployment Trigger

A production Netlify deploy triggers the workflow. Follow the
[deployment security runbook](DEPLOYMENT_SECURITY.md) to configure it.

## 🐛 Debugging & Monitoring

### Local Debugging

```bash
export TEST_MODE=true
node .github/scripts/syndicate-posts.js
```

### GitHub Actions Logs

- All API calls and responses are logged
- Test mode shows exact payload data
- Errors include full context and fallback attempts

### Cache Management

```bash
# View current cache
cat .github/cache/syndication-status.json

# Reset the local cache. A live run afterwards can re-post items
# published on or after 2026-04-21
rm -f .github/cache/syndication-status.json
```

## 🔧 Development Tips

### Testing New Features

1. Always start in test mode
2. Test with various post types (regular posts vs links)
3. Test content with different formatting (blockquotes, HTML, etc.)
4. Verify screenshot URL generation
5. Test error handling by removing API credentials

### Content Processing Testing

```bash
# Test specific content processing functions
node -e "
const { ContentProcessor } = require('./.github/scripts/social-media-utils.js');
const html = '<blockquote><p>Test content</p></blockquote>';
console.log(ContentProcessor.processContentForLinkedIn(html));
"
```

### Platform-Specific Testing

```bash
# Test only specific platforms by commenting out others in the scripts
# Or add platform filtering to test individual integrations
```

## ⚠️ Important Notes

1. **Test mode preserves cache state** - the cache won't change, so you can run tests multiple times
2. **Live mode updates cache** - once you run without test mode, items are recorded as syndicated
3. **Screenshot API** - May still make calls in test mode if you want to verify URLs work
4. **Rate limiting** - Test mode helps avoid hitting API rate limits during development
