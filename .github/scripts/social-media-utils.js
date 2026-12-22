import fs from "fs/promises";
import { htmlToText } from "html-to-text";
import fetch from "node-fetch";
import path from "path";
import {
	AtprotoClient,
	atprotoCredentials,
	blueskyLinkFacet,
	blueskyPostKey,
	buildBlueskyEmbed,
	fetchLinkMetadata,
} from "./atproto.js";

const BUFFER_API_ENDPOINT = "https://api.buffer.com";

const BUFFER_DUPLICATE_ERROR_PATTERNS = [
	/posted that one recently/i,
	/not able to post the same thing again so soon/i,
	/\balready (?:queued|scheduled|posted)\b/i,
	/\bduplicate (?:update|post)\b/i,
];

class ContentProcessor {
	static stripHtml(content) {
		return htmlToText(content, {
			wordwrap: false,
			selectors: [
				{ selector: "a", format: "inline", options: { ignoreHref: true } },
				{ selector: "img", format: "skip" },
			],
		});
	}

	/**
	 * Extract all text content from an HTML element tree, preserving newlines.
	 */
	static getElemText(elem) {
		if (elem.type === "text") return elem.data;
		if (elem.children) return elem.children.map((c) => this.getElemText(c)).join("");
		return "";
	}

	static stripHtmlForLinkedIn(content) {
		return htmlToText(content, {
			wordwrap: false,
			formatters: {
				headingTitleCase: (elem, walk, builder, formatOptions) => {
					builder.openBlock({
						leadingLineBreaks: formatOptions.leadingLineBreaks || 2,
					});
					builder.pushWordTransform(
						(str) => str.charAt(0).toUpperCase() + str.slice(1).toLowerCase(),
					);
					walk(elem.children, builder);
					builder.popWordTransform();
					builder.closeBlock({
						trailingLineBreaks: formatOptions.trailingLineBreaks || 2,
					});
				},
				preBlock: (elem, walk, builder) => {
					const rawText = ContentProcessor.getElemText(elem).trim();
					const lines = rawText.split("\n");
					builder.openBlock({ leadingLineBreaks: 2 });
					lines.forEach((line, i) => {
						builder.openBlock({ leadingLineBreaks: 0 });
						builder.addInline(line);
						builder.closeBlock({ trailingLineBreaks: i < lines.length - 1 ? 1 : 0 });
					});
					builder.closeBlock({ trailingLineBreaks: 2 });
				},
			},
			selectors: [
				{ selector: "a", format: "inline", options: { ignoreHref: true } },
				{ selector: "img", format: "skip" },
				{ selector: "h1", format: "headingTitleCase", options: { leadingLineBreaks: 2, trailingLineBreaks: 2 } },
				{ selector: "h2", format: "headingTitleCase", options: { leadingLineBreaks: 2, trailingLineBreaks: 2 } },
				{ selector: "h3", format: "headingTitleCase", options: { leadingLineBreaks: 2, trailingLineBreaks: 2 } },
				{ selector: "h4", format: "headingTitleCase", options: { leadingLineBreaks: 2, trailingLineBreaks: 2 } },
				{ selector: "h5", format: "headingTitleCase", options: { leadingLineBreaks: 2, trailingLineBreaks: 2 } },
				{ selector: "h6", format: "headingTitleCase", options: { leadingLineBreaks: 2, trailingLineBreaks: 2 } },
				{
					selector: "ul",
					format: "unorderedList",
					options: { itemPrefix: "• " },
				},
				{ selector: "pre", format: "preBlock" },
				{
					selector: "code",
					format: "inlineSurround",
					options: { prefix: "`", suffix: "`" },
				},
				{
					selector: "blockquote",
					format: "block",
					options: { leadingLineBreaks: 1, trailingLineBreaks: 1 },
				},
			],
		});
	}

	static removeBlockquotes(content) {
		// Remove opening blockquotes
		content = content.replace(/<blockquote[^>]*>/g, "");
		// Remove closing blockquotes and replace with newlines
		content = content.replace(/<\/blockquote>/g, "\n\n");
		return content;
	}

	static removeTrailingParagraphs(content) {
		// Remove closing paragraph tags and replace with newlines
		content = content.replace(/<\/p>/g, "\n\n");
		return content;
	}

	// LinkedIn shortens URLs to approximately this many characters
	// (e.g. https://lnkd.in/gqwacVKT)
	static LINKEDIN_SHORTENED_URL_LENGTH = 28;
	static LINKEDIN_MAX_LENGTH = 3000;

	static processContentForLinkedIn(
		rawContent,
		isPost = false,
		itemUrl = "",
		externalUrl = "",
	) {
		let processed = rawContent;
		processed = this.stripHtmlForLinkedIn(processed);

		// Clean up extra newlines
		processed = processed.replace(/\n\s*\n\s*\n/g, "\n\n");
		processed = processed.trim();

		if (isPost) {
			// For posts: the URL is already shown at the top by IFTTT via value2,
			// so don't repeat it at the bottom. Just truncate if needed.
			if (processed.length > this.LINKEDIN_MAX_LENGTH) {
				const budget = this.LINKEDIN_MAX_LENGTH - 1; // 1 for "…"
				processed = `${this.truncateByWord(processed, budget)}\u2026`;
			}
		} else if (externalUrl) {
			// For links: append "Check it out: {url}"
			processed = `${processed}\n\nCheck it out: ${externalUrl}`;
		}

		return processed;
	}

	/**
	 * Truncate text at a word boundary without adding any suffix.
	 */
	static truncateByWord(text, maxLength) {
		if (text.length <= maxLength) return text;

		const truncated = text.substring(0, maxLength);
		const lastBreak = Math.max(
			truncated.lastIndexOf(" "),
			truncated.lastIndexOf("\n"),
		);

		if (lastBreak > 0) {
			return truncated.substring(0, lastBreak);
		}

		return truncated;
	}

	static createScreenshotUrl(url) {
		const apiKey = process.env.SCREENSHOT_API_KEY;
		if (!apiKey) {
			console.log("No screenshot API key provided, skipping screenshots");
			return null;
		}

		const encodedUrl = encodeURIComponent(url);
		return `https://api.screenshotmachine.com?key=${apiKey}&url=${encodedUrl}&dimension=1024x768&format=png`;
	}

	static truncateText(text, maxLength) {
		if (text.length <= maxLength) return text;

		// Find the last space before the max length
		const truncated = text.substring(0, maxLength);
		const lastSpace = truncated.lastIndexOf(" ");

		if (lastSpace > 0) {
			return truncated.substring(0, lastSpace) + "...";
		}

		return truncated + "...";
	}

	static truncateTextPreservingUrl(text, url, maxLength) {
		const normalizedUrl = url?.trim();
		const normalizedText = text?.trim() || "";

		if (!normalizedUrl) {
			return this.truncateText(normalizedText, maxLength);
		}

		if (!normalizedText) {
			return normalizedUrl;
		}

		const combined = `${normalizedText} ${normalizedUrl}`;
		if (combined.length <= maxLength) {
			return combined;
		}

		const reservedLength = normalizedUrl.length + 1;
		if (reservedLength >= maxLength) {
			return normalizedUrl;
		}

		const ellipsis = "...";
		const textBudget = maxLength - reservedLength;
		const truncateBudget = Math.max(0, textBudget - ellipsis.length);
		const truncatedText = this.truncateByWord(normalizedText, truncateBudget);
		const shortenedText =
			truncatedText.length < normalizedText.length
				? `${truncatedText}${ellipsis}`
				: truncatedText;

		return shortenedText
			? `${shortenedText} ${normalizedUrl}`
			: normalizedUrl;
	}
}

class CacheManager {
	constructor(testMode = false) {
		this.cacheDir = ".github/cache";
		this.cacheFile = path.join(this.cacheDir, "syndication-status.json");
		this.cacheBootstrapDateId = "2026-04-21";
		this.cacheBootstrapDate = new Date(`${this.cacheBootstrapDateId}T00:00:00.000Z`);
		this.cacheBootstrapPlatform = `baseline_${this.cacheBootstrapDateId.replaceAll("-", "_")}`;
		this.testMode = testMode;
	}

	async ensureCacheDir() {
		try {
			await fs.mkdir(this.cacheDir, { recursive: true });
		} catch (error) {
			// Directory already exists or other error
		}
	}

	async getSyndicationStatus() {
		try {
			await this.ensureCacheDir();
			const data = await fs.readFile(this.cacheFile, "utf8");
			return JSON.parse(data);
		} catch (error) {
			// Treating an unreadable cache as empty would re-send published items
			if (error.code !== "ENOENT") throw error;
			return {
				posts: {},
				links: {},
				initialized: new Date().toISOString(),
			};
		}
	}

	async markPlatformSuccess(type, itemId, platform) {
		if (this.testMode) {
			console.log(
				`🧪 TEST: Skipping cache success write for ${type}:${itemId}:${platform}`,
			);
			return;
		}

		const cache = await this.getSyndicationStatus();

		if (!cache[type][itemId]) {
			cache[type][itemId] = {
				platforms: {},
				firstAttempt: new Date().toISOString(),
			};
		}

		cache[type][itemId].platforms[platform] = {
			success: true,
			timestamp: new Date().toISOString(),
		};

		cache[type][itemId].lastUpdated = new Date().toISOString();

		await fs.writeFile(this.cacheFile, JSON.stringify(cache, null, 2));
	}

	async markPlatformFailure(type, itemId, platform, error) {
		if (this.testMode) {
			console.log(
				`🧪 TEST: Skipping cache failure write for ${type}:${itemId}:${platform}`,
			);
			return;
		}

		const cache = await this.getSyndicationStatus();

		if (!cache[type][itemId]) {
			cache[type][itemId] = {
				platforms: {},
				firstAttempt: new Date().toISOString(),
			};
		}

		cache[type][itemId].platforms[platform] = {
			success: false,
			error: error,
			timestamp: new Date().toISOString(),
		};

		cache[type][itemId].lastUpdated = new Date().toISOString();

		await fs.writeFile(this.cacheFile, JSON.stringify(cache, null, 2));
	}

	async isPlatformSuccessful(type, itemId, platform) {
		const cache = await this.getSyndicationStatus();
		return cache[type][itemId]?.platforms[platform]?.success === true;
	}

	isItemProcessed(itemStatus) {
		if (!itemStatus) return false;

		const platforms = Object.values(itemStatus.platforms || {});
		return platforms.length > 0 && platforms.every((platform) => platform.success);
	}

	async getUnprocessedItems(items, type) {
		const cache = await this.getSyndicationStatus();
		const unprocessedItems = [];
		let cacheUpdated = false;
		const now = new Date().toISOString();

		for (const item of items) {
			const itemStatus = cache[type][item.id];
			if (this.isItemProcessed(itemStatus)) {
				continue;
			}

			const itemDate = item.date_published ? new Date(item.date_published) : null;
			const isBeforeBootstrapDate =
				itemDate && !Number.isNaN(itemDate.getTime())
					? itemDate < this.cacheBootstrapDate
					: false;

			if (!itemStatus && isBeforeBootstrapDate) {
				cache[type][item.id] = {
					platforms: {
						[this.cacheBootstrapPlatform]: {
							success: true,
							timestamp: now,
						},
					},
					firstAttempt: now,
					lastUpdated: now,
				};
				cacheUpdated = true;
				continue;
			}

			unprocessedItems.push(item);
		}

		if (cacheUpdated && !this.testMode) {
			await fs.writeFile(this.cacheFile, JSON.stringify(cache, null, 2));
		} else if (cacheUpdated) {
			console.log("🧪 TEST: Skipping cache bootstrap writes");
		}

		return unprocessedItems;
	}

	// Backwards-compatible alias
	async getItemsNewerThan(items, type) {
		return this.getUnprocessedItems(items, type);
	}

	// For backwards compatibility - this method is deprecated
	async updateLastSyndicatedTime(type) {
		// No-op: we now track per-post, per-platform
		console.log(
			"⚠️  updateLastSyndicatedTime is deprecated - using granular tracking",
		);
	}

	// Legacy method for backwards compatibility
	async isProcessed(type, item) {
		// Consider an item processed only if ALL platforms succeeded
		const cache = await this.getSyndicationStatus();
		const itemStatus = cache[type][item.id];
		return this.isItemProcessed(itemStatus);
	}
}

class SocialMediaAPI {
	constructor(testMode = false) {
		this.testMode = testMode || process.env.TEST_MODE === "true";
		this.cache = new CacheManager(this.testMode);

		if (this.testMode) {
			console.log("🧪 Running in TEST MODE - no actual posts will be made");
		}
	}

	isBufferDuplicateErrorMessage(message) {
		if (typeof message !== "string") {
			return false;
		}

		return BUFFER_DUPLICATE_ERROR_PATTERNS.some((pattern) =>
			pattern.test(message),
		);
	}

	isBufferDuplicateError(...messages) {
		return messages.some((message) =>
			this.isBufferDuplicateErrorMessage(message),
		);
	}

	getBufferAuthorizationHeader() {
		const accessToken = process.env.BUFFER_ACCESS_TOKEN;
		return {
			Authorization: "Bearer " + accessToken,
			"Content-Type": "application/json",
		};
	}

	buildBufferGraphQLRequest(text, channelId, link) {
		return {
			method: "POST",
			headers: this.getBufferAuthorizationHeader(),
			body: JSON.stringify({
				query: `mutation CreatePost($input: CreatePostInput!) {
					createPost(input: $input) {
						__typename
						... on PostActionSuccess {
							post {
								id
								status
							}
						}
						... on NotFoundError { message }
						... on UnauthorizedError { message }
						... on UnexpectedError { message }
						... on RestProxyError { message }
						... on LimitReachedError { message }
						... on InvalidInputError { message }
					}
				}`,
				variables: {
					input: {
						channelId,
						text,
						schedulingType: "automatic",
						mode: "addToQueue",
						...(link && channelId === process.env.BUFFER_BLUESKY_PROFILE_ID
							? {
								metadata: {
									bluesky: {
										linkAttachment: {
											url: link.url,
											...(link.title ? { title: link.title } : {}),
											...(link.description ? { description: link.description } : {}),
											...(link.image ? { thumbnail: { url: link.image } } : {}),
										},
									},
								},
							}
							: {}),
					},
				},
			}),
		};
	}

	// NOTE: LinkedIn and Pinterest now use IFTTT webhooks instead of direct API calls
	// The methods below are kept for reference but are not actively used
	// To use direct API integration, update syndicate-posts.js and syndicate-links.js

	async postToMastodon(status, mediaUrls = []) {
		const accessToken = process.env.MASTODON_ACCESS_TOKEN;
		const serverUrl = process.env.MASTODON_SERVER_URL;

		if ((!accessToken || !serverUrl) && !this.testMode) {
			throw new Error("Mastodon credentials not provided");
		}

		const postData = {
			status: status,
			visibility: "public",
		};

		// Upload media if provided
		if (mediaUrls.length > 0) {
			const mediaIds = [];
			for (const mediaUrl of mediaUrls) {
				if (this.testMode) {
					console.log("🧪 TEST: Would upload media to Mastodon:", mediaUrl);
					mediaIds.push("test-media-" + Date.now());
				} else {
					try {
						const mediaResponse = await fetch(`${serverUrl}/api/v1/media`, {
							method: "POST",
							headers: {
								Authorization: `Bearer ${accessToken}`,
								"Content-Type": "application/json",
							},
							body: JSON.stringify({ url: mediaUrl }),
						});
						const mediaData = await mediaResponse.json();
						mediaIds.push(mediaData.id);
					} catch (error) {
						console.log("Failed to upload media to Mastodon:", error.message);
					}
				}
			}
			if (mediaIds.length > 0) {
				postData.media_ids = mediaIds;
			}
		}

		if (this.testMode) {
			console.log(
				"🧪 TEST: Mastodon post data:",
				JSON.stringify(postData, null, 2),
			);
			return {
				id: "test-mastodon-post-" + Date.now(),
				url: "https://front-end.social/@test/123456789",
				testMode: true,
			};
		}

		const response = await fetch(`${serverUrl}/api/v1/statuses`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${accessToken}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(postData),
		});

		return await response.json();
	}

	// Buffer always responds 200: system errors arrive in the top-level `errors`
	// array, while mutation failures are typed members of the result union.
	// Returns the created post, or throws with the most specific message found.
	extractBufferPost(data, response = { ok: true, status: 200 }) {
		const result = data?.data?.createPost;
		const systemErrors = data?.errors?.map((error) => error.message) || [];

		if (!response.ok || systemErrors.length > 0 || !result?.post) {
			const error = new Error(
				result?.message ||
					systemErrors[0] ||
					data?.message ||
					data?.error ||
					`HTTP ${response.status}`,
			);
			error.bufferData = data;
			throw error;
		}

		return result.post;
	}

	async postToBluesky(text, link) {
		if (!link?.url || !link.id) throw new Error("Direct Bluesky posting requires a link URL and source item ID.");
		const length = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text)].length;
		if (length > 300) throw new Error("Bluesky post exceeds 300 graphemes.");
		if (this.testMode) return { uri: "at://test/app.bsky.feed.post/test", testMode: true };
		const client = await new AtprotoClient().login(atprotoCredentials());
		const rkey = blueskyPostKey(link.id, link.publishedAt);
		const ref = { repo: client.did, collection: "app.bsky.feed.post", rkey };
		try {
			const existing = await client.request("com.atproto.repo.getRecord", { params: ref });
			const links = existing.value.facets?.flatMap((facet) => facet.features) || [];
			if (!links.some((feature) => feature.$type === "app.bsky.richtext.facet#link" && feature.uri === link.url)) {
				throw new Error("Existing Bluesky syndication record points to a different URL.");
			}
			return existing;
		} catch (error) {
			if (error.code !== "RecordNotFound") throw error;
		}
		const metadata = await fetchLinkMetadata(link.url);
		const embed = await buildBlueskyEmbed(client, metadata);
		return client.request("com.atproto.repo.putRecord", {
			body: {
				...ref,
				swapRecord: null,
				record: {
					$type: "app.bsky.feed.post",
					text,
					createdAt: new Date().toISOString(),
					langs: ["en"],
					facets: [blueskyLinkFacet(text, link.url)],
					embed,
				},
			},
		});
	}

	async postToBuffer(text, profileIds, link = null) {
		const accessToken = process.env.BUFFER_ACCESS_TOKEN;
		const blueskyMode = process.env.BLUESKY_POSTING_MODE || "buffer";
		if (!["buffer", "direct"].includes(blueskyMode)) {
			throw new Error(`Unknown BLUESKY_POSTING_MODE: ${blueskyMode}`);
		}

		const results = [];

		for (const profileId of profileIds) {
			const direct = profileId === process.env.BUFFER_BLUESKY_PROFILE_ID && blueskyMode === "direct";
			if (this.testMode) {
				console.log(
					`🧪 TEST: Buffer post data for profile ${profileId}:`,
					text,
				);
				results.push({
					id: `test-buffer-${profileId}-${Date.now()}`,
					profileId,
					testMode: true,
				});
				continue;
			}

			try {
				if (direct) {
					const post = await this.postToBluesky(text, link);
					results.push({ ...post, id: post.uri, profileId });
					continue;
				}
				if (!accessToken) throw new Error("Buffer access token not provided");
				const response = await fetch(
					BUFFER_API_ENDPOINT,
					this.buildBufferGraphQLRequest(text, profileId, link),
				);
				const data = await response.json();
				const post = this.extractBufferPost(data, response);

				results.push({
					...post,
					profileId,
				});
			} catch (error) {
				let errorDetails = error.message;
				let responseData = error.bufferData || null;

				try {
					if (!responseData && error.response) {
						responseData = await error.response.json();
						error.bufferData = responseData;
					}
				} catch (e) {
					// Ignore JSON parse errors
				}

				if (responseData) {
					errorDetails = responseData;
				}

				const duplicateDetected = !direct && this.isBufferDuplicateError(
					error.message,
					responseData?.message,
					responseData?.error,
					responseData?.data?.createPost?.message,
					...(responseData?.errors?.map((responseError) => responseError.message) || []),
				);

				if (duplicateDetected) {
					console.log(
						`ℹ️ Buffer reports profile ${profileId} already has this update queued or posted; treating as success to avoid duplicate retries`,
					);
					results.push({
						profileId,
						duplicateDetected: true,
						success: true,
					});
					continue;
				}

				console.log(
					`Failed to post via ${direct ? "direct Bluesky" : "Buffer"} for profile ${profileId}:`,
					error.message,
				);
				if (responseData) {
					console.log(
						"Buffer API error details:",
						JSON.stringify(responseData, null, 2),
					);
				}

				results.push({
					error: error.message,
					profileId,
					details: errorDetails,
				});
			}
		}

		return results;
	}


	async sendToIFTTT(event, data) {
		const webhookKey = process.env.IFTTT_KEY;
		if (!webhookKey && !this.testMode) {
			console.log("IFTTT webhook key not provided, skipping IFTTT fallback");
			return null;
		}

		if (this.testMode) {
			console.log(
				`🧪 TEST: IFTTT webhook "${event}":`,
				JSON.stringify(data, null, 2),
			);
			return {
				event: event,
				status: "sent",
				testMode: true,
			};
		}

		const response = await fetch(
			`https://maker.ifttt.com/trigger/${event}/with/key/${webhookKey}`,
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
				},
				body: JSON.stringify(data),
			},
		);

		const responseText = await response.text();
		let parsedResponse;

		if (responseText) {
			try {
				parsedResponse = JSON.parse(responseText);
			} catch (error) {
				parsedResponse = { message: responseText };
			}
		}

		if (!response.ok) {
			const errorMessage =
				parsedResponse?.message || responseText || `HTTP ${response.status}`;
			throw new Error(errorMessage);
		}

		return (
			parsedResponse || {
				status: response.status,
				ok: response.ok,
			}
		);
	}
}

export {
	BUFFER_API_ENDPOINT,
	CacheManager,
	ContentProcessor,
	SocialMediaAPI,
};
