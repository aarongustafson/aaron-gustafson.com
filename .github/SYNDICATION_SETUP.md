# Social Media Syndication Setup Guide

This guide explains how to set up the GitHub Actions workflow to replace your Zapier automation for syndicating blog posts and links to social media platforms.

## GitHub Repository Secrets

Add these secrets to your GitHub repository settings (Settings → Secrets and variables → Actions):

### Required Secrets

#### IFTTT (Required for LinkedIn & Pinterest)

```
IFTTT_KEY=your_ifttt_webhook_key
```

**Note**: LinkedIn and Pinterest use IFTTT webhooks due to API limitations.

#### Mastodon API

```
MASTODON_ACCESS_TOKEN=your_mastodon_access_token
MASTODON_SERVER_URL=https://front-end.social  # Your Mastodon instance
```

#### Buffer API (for Twitter & Bluesky)

```
BUFFER_ACCESS_TOKEN=your_buffer_access_token
BUFFER_ORGANIZATION_ID=your_buffer_organization_id
BUFFER_TWITTER_PROFILE_ID=your_twitter_profile_id
BUFFER_BLUESKY_PROFILE_ID=your_bluesky_profile_id
```

### Optional Secrets

#### Screenshot Service

Only used by local script runs: the GitHub Actions workflow does not pass this variable to the scripts. The Pinterest applet takes its key directly in the IFTTT image URL (see below).

```
SCREENSHOT_API_KEY=your_screenshotmachine_api_key
```

## Syndication Platform Summary

The workflow syndicates content to the following platforms:

**Blog Posts:**

- ✅ LinkedIn (via IFTTT)
- ✅ Mastodon (via Mastodon API)
- ✅ Twitter (via Buffer API)
- ✅ Bluesky (via Buffer API)

**Link Shares:**

- ✅ LinkedIn (via IFTTT)
- ✅ Pinterest (via IFTTT)
- ✅ Mastodon (via Mastodon API)
- ✅ Twitter (via Buffer API)
- ✅ Bluesky (via Buffer API)

**Important**: The workflow syndicates items that are not yet fully processed in the syndication cache (not just items published today). During cache bootstrap, items published before `2026-04-21` (UTC) are automatically marked as completed baseline entries so syndication proceeds forward from that date.

## API Setup Instructions

### 1. Mastodon API Setup

1. Go to your Mastodon instance settings (e.g., https://front-end.social/settings/applications)
2. Create new application with these scopes:
   - `read` - Read account data
   - `write:statuses` - Post statuses
   - `write:media` - Upload media
3. Copy the access token

### 2. Buffer API Setup

1. Go to [Buffer Developers](https://buffer.com/developers/api)
2. Create an application and get access token
3. Get your channel IDs by running:
   ```bash
   node .github/scripts/check-buffer-profiles.js
   ```
   The legacy `https://api.bufferapp.com/1/profiles.json` REST endpoint is
   retired; channel IDs now come from the GraphQL `channels` query, which that
   script wraps.
4. Find the IDs for your Twitter and Bluesky channels

### 3. Screenshot Service (Optional)

1. Sign up at [Screenshot Machine](https://www.screenshotmachine.com/)
2. Get your API key from the dashboard
3. Or use alternative services like:
   - [URLBox](https://urlbox.io/)
   - [Bannerbear](https://www.bannerbear.com/)
   - [Htmlcsstoimage](https://htmlcsstoimage.com/)

### 4. IFTTT Setup (Required for LinkedIn & Pinterest)

1. Create IFTTT account and go to [Webhooks service](https://ifttt.com/maker_webhooks)
2. Get your webhook key
3. Create applets for each social platform:
   - **`linkedin_post`** → LinkedIn post (blog articles)
   - **`linkedin_link`** → LinkedIn link post (shared links)
   - **`pinterest_pin`** → Pinterest pin (link shares)
   - `mastodon_post` / `mastodon_link` → Mastodon post (optional fallback; receives `status` and `guid`)
   - `twitter_post` / `twitter_link` → Twitter/X post (optional fallback; receives `text`)
   - `bluesky_post` / `bluesky_link` → Bluesky post (optional fallback; receives `text`)
   - `syndication_error` → Notification when a syndication run fails (optional)

**Note**: The Twitter/X and Bluesky fallbacks only fire if an error occurs before Buffer is called, to avoid duplicate posts. The Bluesky fallback is also disabled when `BLUESKY_POSTING_MODE` is `direct`.

**LinkedIn IFTTT Webhook Payload Examples:**

For **Posts** (`linkedin_post`):
```json
{
  "value1": "Article Title",
  "value2": "https://www.aaron-gustafson.com/notebook/article-slug/",
  "value3": "Excerpt text..."
}
```

If a post does not have an excerpt, the workflow falls back to the post summary or full content.

For **Links** (`linkedin_link`):
```json
{
  "value1": "Link Title",
  "value2": "https://www.aaron-gustafson.com/links/saved-link/",
  "value3": "Full content in markdown...\n\nhttps://external-url.com/article"
}
```

In the IFTTT LinkedIn action (Share a link/post):

- **Link URL**: `{{Value2}}`
- **Comment**: `{{Value3}}`

**Note**: For posts, `value3` includes the excerpt when available; otherwise, it falls back to the post summary or full content. For links, `value3` includes the full content with the external URL appended. The URL in `value2` uses the original domain (not LinkedIn’s shortener).

**Pinterest IFTTT Webhook Payload Example:**

```json
{
  "value1": "Link Title",
  "value2": "https://external-url.com/article",
  "value3": "Your commentary or description"
}
```

In the IFTTT Pinterest action (Create a pin):

- **Image URL**: `https://api.screenshotmachine.com?key=YOUR_KEY&dimension=1000x1500&url={{Value2}}`
- **Link**: `{{Value2}}`
- **Description**: `{{Value1}}\n\n{{Value3}}`
- **Board**: Select your Reading List board

## Netlify deployment trigger

The production-only plugin in `netlify.toml` dispatches the workflow on `main`
using the Netlify build environment's `GITHUB_TOKEN`. Do not add a public
dispatch function or an unrestricted deployment webhook. Follow the
[deployment security runbook](DEPLOYMENT_SECURITY.md) to scope the token,
review other triggers, and verify preview isolation.

## Testing

### Manual Testing

```bash
# Run from the repository root. Without --test, these post for real
node .github/scripts/syndicate-posts.js --test
node .github/scripts/syndicate-links.js --test
```

### GitHub Actions Manual Trigger

1. Go to Actions tab in your repository
2. Select “Syndicate Content to Social Media” workflow
3. Click “Run workflow”
4. Choose content type (posts/links/both)
5. Enable “Run in test mode” unless you intend to publish

## Monitoring

The workflow will:

- ✅ Log detailed progress and results
- ❌ Report errors to GitHub Actions logs
- 🔄 Use IFTTT as fallback for some failed API calls (see [IFTTT Setup](#4-ifttt-setup-required-for-linkedin--pinterest))
- 💾 Cache processed items to prevent duplicates
- ⏰ Run a scheduled check on weekdays at 18:30 UTC
- 📅 Syndicate items not yet fully processed in cache (prevents duplicate re-posting while still catching missed items)
- 🧱 Bootstrap pre-`2026-04-21` items as completed baseline entries

## Migration from Zapier

1. ✅ Set up all API credentials as GitHub secrets
2. ✅ Set up the [Netlify deployment trigger](#netlify-deployment-trigger)
3. ✅ Test the workflow manually
4. ✅ Monitor first few automated runs
5. ✅ Disable Zapier workflows once confident

## Troubleshooting

### Common Issues

1. **Rate Limiting**: APIs have rate limits. The workflow spaces out requests.
2. **Token Expiry**: Some tokens expire. Monitor and refresh as needed.
3. **Content Formatting**: Test with various post types to ensure formatting works.

### Logs and Debugging

- Check GitHub Actions logs for detailed error messages
- Each platform logs success/failure separately
- IFTTT fallbacks are logged when triggered

### Platform-Specific Notes

- **LinkedIn**: Requires IFTTT (API limitations for most developers)
- **Pinterest**: Requires IFTTT (simpler integration with screenshot generation)
- **Mastodon**: Direct API with IFTTT fallback option
- **Bluesky**: Via Buffer API by default, with a limited IFTTT fallback option
- **Twitter/X**: Via Buffer API with a limited IFTTT fallback option
- **Buffer**: Profile IDs change if you reconnect accounts
