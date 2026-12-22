# Install Additional Dependencies for Syndication

The syndication scripts need no extra packages. Install the project's locked dependencies:

```bash
npm ci
```

## Testing Locally

Create a `.env` file in your project root for testing (DO NOT commit this file):

```bash
# .env file for local testing
SITE_URL=https://www.aaron-gustafson.com
POSTS_FEED_URL=https://www.aaron-gustafson.com/feeds/latest-posts.json
LINKS_FEED_URL=https://www.aaron-gustafson.com/feeds/latest-links.json

# API Keys (use your actual keys for testing)
MASTODON_ACCESS_TOKEN=your_test_token
MASTODON_SERVER_URL=https://front-end.social
BUFFER_ACCESS_TOKEN=your_test_token
BUFFER_ORGANIZATION_ID=your_organization_id
BUFFER_TWITTER_PROFILE_ID=your_profile_id
BUFFER_BLUESKY_PROFILE_ID=your_profile_id
SCREENSHOT_API_KEY=your_api_key
IFTTT_KEY=your_webhook_key
```

Then test locally:

```bash
# Load environment variables and test
node -r dotenv/config .github/scripts/syndicate-posts.js --test
node -r dotenv/config .github/scripts/syndicate-links.js --test
```
