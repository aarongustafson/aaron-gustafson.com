// #@ts-check
if (!("WebmentionIO" in window)) window.WebmentionIO = {};
WebmentionIO.types = Object.freeze({
	bookmarks: "bookmark",
	likes: "like",
	links: "link",
	mentions: "mention",
	posts: "post",
	replies: "reply",
	reposts: "repost",
	rsvps: "rsvp",
});

(function (window, document, WebmentionIO) {
	"use strict";
	if (
		!("querySelectorAll" in document) ||
		!("content" in document.createElement("template"))
	)
		return;
	var CLOUDINARY_AVATAR =
		"https://res.cloudinary.com/aarongustafson/image/fetch/c_fill,f_auto,q_auto,w_48,h_48/";
	var FALLBACK_AVATAR = "/i/fallbacks/avatar.svg";
	var TYPE_ALIASES = Object.freeze({
		bookmark: "bookmark",
		"bookmark-of": "bookmark",
		like: "like",
		"like-of": "like",
		link: "link",
		mention: "mention",
		"mention-of": "mention",
		post: "post",
		reply: "reply",
		"in-reply-to": "reply",
		repost: "repost",
		"repost-of": "repost",
		rsvp: "rsvp",
	});
	var CONTENT_POLICY = Object.freeze({
		ALLOWED_TAGS: [
			"a",
			"abbr",
			"b",
			"blockquote",
			"br",
			"cite",
			"code",
			"del",
			"em",
			"h1",
			"h2",
			"h3",
			"h4",
			"h5",
			"h6",
			"i",
			"img",
			"li",
			"ol",
			"p",
			"pre",
			"q",
			"s",
			"small",
			"span",
			"strong",
			"sub",
			"sup",
			"time",
			"ul",
		],
		ALLOWED_ATTR: [
			"alt",
			"class",
			"datetime",
			"height",
			"href",
			"src",
			"title",
			"width",
		],
		ALLOW_DATA_ATTR: false,
		ALLOW_ARIA_ATTR: false,
		RETURN_DOM_FRAGMENT: true,
	});
	var own = function (object, key) {
		return object &&
			typeof object === "object" &&
			Object.prototype.hasOwnProperty.call(object, key)
			? object[key]
			: undefined;
	};
	var text = function (value, maxLength) {
		return typeof value === "string" ? value.slice(0, maxLength || 10000) : "";
	};
	var receivers = Object.create(null);
	WebmentionIO.existing_webmentions = [];

	function safeUrl(value) {
		if (typeof value !== "string" || !value.trim()) return null;
		try {
			var parsed = new URL(value, document.baseURI);
			return parsed.protocol === "http:" || parsed.protocol === "https:"
				? parsed
				: null;
		} catch (_error) {
			return null;
		}
	}
	function serviceFor(value) {
		var parsed = safeUrl(value);
		if (!parsed) return "";
		var hostname = parsed.hostname.toLowerCase();
		if (
			hostname === "twitter.com" ||
			hostname === "www.twitter.com" ||
			hostname === "x.com" ||
			hostname === "www.x.com"
		)
			return "twitter";
		if (hostname === "bsky.app" || hostname === "www.bsky.app")
			return "bluesky";
		if (
			(hostname === "brid.gy" || hostname === "www.brid.gy") &&
			parsed.pathname.indexOf("/mastodon/") === 0
		)
			return "mastodon";
		return "";
	}
	function normalizeAuthor(value) {
		if (!value || typeof value !== "object") return null;
		var name = text(own(value, "name"), 500),
			url = safeUrl(own(value, "url")),
			photo = safeUrl(own(value, "photo"));
		if (!name && !url && !photo) return null;
		return Object.freeze({
			name: name,
			url: url ? url.href : "",
			photo: photo ? photo.href : "",
		});
	}
	function normalizeMention(value) {
		if (!value || typeof value !== "object") return null;
		var data = own(value, "data");
		data = data && typeof data === "object" ? data : null;
		var activity = own(value, "activity");
		activity = activity && typeof activity === "object" ? activity : null;
		var mentionUrl =
			safeUrl(own(data, "url")) ||
			safeUrl(own(value, "url")) ||
			safeUrl(own(value, "source"));
		var sourceUrl = safeUrl(own(value, "source"));
		var service = serviceFor(
			sourceUrl ? sourceUrl.href : mentionUrl ? mentionUrl.href : "",
		);
		var rawType = text(
			own(activity, "type") || own(value, "wm-property"),
			100,
		).toLowerCase();
		var type = own(TYPE_ALIASES, rawType);
		if (!type) type = service === "mastodon" ? "reply" : "post";
		var idValue = own(value, "id");
		if (idValue === undefined || idValue === null)
			idValue = own(value, "wm-id");
		var id = text(
			String(idValue === undefined || idValue === null ? "" : idValue),
			200,
		);
		if (!id) return null;
		if (
			service === "twitter" &&
			mentionUrl &&
			mentionUrl.hash.indexOf("#favorited-by") !== 0
		) {
			var status = mentionUrl.pathname.match(/\/status\/(\d+)\/?$/);
			if (status) id = status[1];
		}
		var published =
			own(data, "published_ts") ||
			own(value, "published") ||
			own(value, "verified_date");
		var date = published ? new Date(published) : null;
		if (date && isNaN(date.getTime())) date = null;
		var content = text(own(data, "content"), 100000);
		if (!content) {
			var modern = own(value, "content");
			if (modern && typeof modern === "object")
				content = text(
					own(modern, "html") || own(modern, "text") || own(modern, "value"),
					100000,
				);
		}
		var sentence = text(own(activity, "sentence_html"), 100000);
		if (
			sentence &&
			["bookmark", "link", "mention", "post", "reply"].indexOf(type) === -1
		)
			content = sentence;
		return Object.freeze({
			id: id,
			url: mentionUrl ? mentionUrl.href : "",
			type: type,
			service: service,
			published: date ? date.toISOString() : "",
			author: normalizeAuthor(own(data, "author") || own(value, "author")),
			content: content,
		});
	}
	function sanitizedContent(content) {
		var sanitized = DOMPurify.sanitize(content, CONTENT_POLICY);
		var container = document.createElement("div");
		container.appendChild(sanitized);
		var links = container.querySelectorAll("a");
		for (var i = 0; i < links.length; i++) {
			var href = safeUrl(links[i].getAttribute("href"));
			if (href) links[i].setAttribute("href", href.href);
			else links[i].removeAttribute("href");
			links[i].setAttribute("rel", "nofollow");
		}
		var images = container.querySelectorAll("img");
		for (var j = 0; j < images.length; j++) {
			var src = safeUrl(images[j].getAttribute("src"));
			if (src) images[j].setAttribute("src", src.href);
			else images[j].remove();
		}
		for (var level = 6; level >= 1; level--) {
			var headings = Array.prototype.slice.call(
				container.querySelectorAll("h" + level),
			);
			for (var h = 0; h < headings.length; h++) {
				var replacement = document.createElement("h" + Math.min(6, level + 2));
				while (headings[h].firstChild)
					replacement.appendChild(headings[h].firstChild);
				headings[h].replaceWith(replacement);
			}
		}
		var fragment = document.createDocumentFragment();
		while (container.firstChild) fragment.appendChild(container.firstChild);
		return fragment;
	}
	function authorElement(author, showName) {
		if (!author) return null;
		var wrapper = document.createElement("div");
		wrapper.className = "webmention__author p-author h-card";
		var link = document.createElement("a");
		link.className = "u-url";
		link.rel = "nofollow";
		if (author.url) link.href = author.url;
		var image = document.createElement("img");
		image.className = "webmention__author__photo u-photo";
		image.width = 48;
		image.height = 48;
		image.loading = "lazy";
		image.alt = showName ? "" : author.name;
		image.title = author.name;
		image.dataset.responsiver = "ignore";
		image.src = author.photo
			? CLOUDINARY_AVATAR + encodeURIComponent(author.photo)
			: FALLBACK_AVATAR;
		link.appendChild(image);
		if (showName && author.name) {
			var name = document.createElement("b");
			name.className = "p-name";
			name.textContent = author.name;
			link.appendChild(name);
		}
		wrapper.appendChild(link);
		return wrapper;
	}
	function replyElement(mention) {
		var item = document.createElement("li");
		item.id = "webmention-" + mention.id;
		item.className = "webmentions__item";
		var cite = document.createElement("div");
		cite.className =
			"h-cite webmention webmention--reply" +
			(mention.author ? "" : " webmention--no-author") +
			(mention.author && mention.author.photo ? "" : " webmention--no-photo");
		var author = authorElement(mention.author, true);
		if (author) cite.appendChild(author);
		if (mention.content) {
			var content = document.createElement("div");
			content.className = "webmention__content p-content";
			content.appendChild(sanitizedContent(mention.content));
			cite.appendChild(content);
		}
		var meta = document.createElement("div");
		meta.className = "webmention__meta";
		if (mention.published) {
			var time = document.createElement("time");
			time.className = "webmention__pubdate dt-published";
			time.dateTime = mention.published;
			time.textContent = new Date(mention.published).toLocaleDateString(
				undefined,
				{ year: "numeric", month: "long", day: "numeric" },
			);
			meta.appendChild(time);
		}
		if (mention.url) {
			if (meta.childNodes.length)
				meta.appendChild(document.createTextNode(" | "));
			var permalink = document.createElement("a");
			permalink.rel = "nofollow";
			permalink.className = "webmention__source u-url";
			permalink.href = mention.url;
			permalink.appendChild(document.createTextNode("Permalink"));
			var hidden = document.createElement("b");
			hidden.className = "hidden";
			hidden.textContent = ": " + mention.url;
			permalink.appendChild(hidden);
			meta.appendChild(permalink);
		}
		cite.appendChild(meta);
		item.appendChild(cite);
		return item;
	}
	function faceElement(mention, className) {
		var item = document.createElement("li");
		item.id = "webmention-" + mention.id;
		item.className =
			"webmentions__item webmention" + (className ? " " + className : "");
		var author = authorElement(mention.author, false);
		if (author) item.appendChild(author);
		return item;
	}
	function addToCollection(mentions, collection) {
		var list = collection.querySelector(".webmentions__list");
		if (!list) return;
		var fragment = document.createDocumentFragment();
		for (var i = 0; i < mentions.length; i++)
			fragment.appendChild(
				collection.webmentionCollection === "replies"
					? replyElement(mentions[i])
					: faceElement(mentions[i], collection.webmentionClass),
			);
		list.appendChild(fragment);
		collection.hidden = false;
		if (collection.parentNode) collection.parentNode.hidden = false;
	}
	function identifyCollections() {
		var collections = document.querySelectorAll(".webmentions");
		for (var i = 0; i < collections.length; i++) {
			var list = collections[i].querySelector(".webmentions__list");
			if (!list) continue;
			collections[i].webmentionCollection =
				list.dataset.webmentionCollection || "";
			collections[i].webmentionClass =
				list.dataset.webmentionTemplateClass || "";
			var types = (list.dataset.webmentionTypes || "").split(",");
			for (var j = 0; j < types.length; j++) {
				var type = types[j].trim();
				if (!type) continue;
				if (!own(receivers, type)) receivers[type] = [];
				receivers[type].push(collections[i]);
			}
		}
	}
	function collectExisting() {
		var existing = document.querySelectorAll("[id^=webmention-]");
		for (var i = 0; i < existing.length; i++)
			WebmentionIO.existing_webmentions.push(
				existing[i].id.replace("webmention-", ""),
			);
	}
	WebmentionIO.processWebmentions = function (payload) {
		var links = own(payload, "links");
		if (!Array.isArray(links)) return;
		var queues = Object.create(null),
			keys = Object.keys(receivers);
		for (var q = 0; q < keys.length; q++) queues[keys[q]] = [];
		for (var i = links.length - 1; i >= 0; i--) {
			var mention = normalizeMention(links[i]);
			if (
				!mention ||
				WebmentionIO.existing_webmentions.indexOf(mention.id) !== -1
			)
				continue;
			WebmentionIO.existing_webmentions.push(mention.id);
			var plural = Object.keys(WebmentionIO.types).find(function (key) {
				return WebmentionIO.types[key] === mention.type;
			});
			if (plural && own(queues, plural)) queues[plural].push(mention);
			if (own(queues, "webmentions")) queues.webmentions.push(mention);
		}
		for (var k = 0; k < keys.length; k++)
			for (var r = 0; r < receivers[keys[k]].length; r++)
				if (queues[keys[k]].length)
					addToCollection(queues[keys[k]], receivers[keys[k]][r]);
		if (WebmentionIO.counter_update_event)
			document.dispatchEvent(WebmentionIO.counter_update_event);
	};
	WebmentionIO._test = Object.freeze({
		normalizeMention: normalizeMention,
		safeUrl: safeUrl,
		sanitizedContent: sanitizedContent,
	});
	collectExisting();
	identifyCollections();
})(window, document, window.WebmentionIO);

(function (window, document) {
	"use strict";
	if (!("querySelectorAll" in document)) return;
	var section = document.getElementById("webmentions"),
		target = section ? section.getAttribute("data-webmention-target") : "";
	if (!target)
		target = "https://www.aaron-gustafson.com" + window.location.pathname;
	var targets = [target],
		redirects = document.querySelector(
			'meta[property="webmention:redirected_from"]',
		),
		base;
	try {
		base = new URL(target).origin;
	} catch (_error) {
		base = "https://www.aaron-gustafson.com";
	}
	if (redirects)
		redirects
			.getAttribute("content")
			.split(",")
			.forEach(function (value) {
				try {
					var redirect = new URL(value.trim(), base);
					if (redirect.protocol === "http:" || redirect.protocol === "https:")
						targets.push(redirect.href);
				} catch (_error) {}
			});
	var endpoint = new URL("https://webmention.io/api/mentions");
	endpoint.searchParams.set("per-page", "10000");
	endpoint.searchParams.set("jsonp", "window.WebmentionIO.processWebmentions");
	targets.forEach(function (value) {
		endpoint.searchParams.append("target[]", value);
	});
	var script = document.createElement("script");
	script.async = true;
	script.src = endpoint.href;
	document.head.appendChild(script);
})(window, document);

(function (document, WebmentionIO) {
	"use strict";
	if (!("querySelector" in document)) return;
	var webmentions = document.getElementById("webmentions"),
		link = document.querySelector('a[href$="#webmentions"]'),
		linkSection = link && link.closest ? link.closest("dd") : null;
	function updateCounts() {
		var count = webmentions.querySelectorAll(".webmention").length;
		link.textContent = count + " Webmentions";
		if (count > 0 && link.parentNode.hidden) {
			link.parentNode.hidden = false;
			if (linkSection) {
				linkSection.hidden = false;
				if (linkSection.previousElementSibling)
					linkSection.previousElementSibling.hidden = false;
			}
		}
	}
	if (webmentions && link) {
		WebmentionIO.counter_update_event = new Event(
			"WebmentionIO:update_counters",
		);
		document.addEventListener(
			"WebmentionIO:update_counters",
			updateCounts,
			false,
		);
	}
})(document, window.WebmentionIO);
