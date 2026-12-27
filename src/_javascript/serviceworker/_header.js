const version = "v{{ VERSION }}:",
	// Stuff to load on install
	fallback_avatar = "/i/fallbacks/avatar.svg",
	fallback_image = "/i/fallbacks/image.svg",
	offline_image = "/i/fallbacks/offline.svg",
	offline_page = "/offline/",
	preinstall = [
		// images
		"/favicon.png",
		fallback_avatar,
		fallback_image,
		offline_image,
		// Built CSS and JavaScript, including imported modules
		..."{{ ASSETS }}",
		// Offline
		offline_page,
	],
	// Unversioned so saved posts survive updates.
	// Also used by post/save-offline.js and offline.html
	saved_posts = "saved-posts",
	// caches
	sw_caches = {
		static: {
			name: `${version}static`,
		},
		images: {
			name: `${version}images`,
			limit: 75,
		},
		pages: {
			name: `${version}pages`,
			limit: 5,
		},
		posts: {
			name: saved_posts,
			limit: 10,
			path: /\/(notebook|speaking-engagements)\/(?!pg-\d\/).+/,
		},
		other: {
			name: `${version}other`,
			limit: 50,
		},
		webmentions: {
			name: `${version}webmentions`,
			limit: 10,
			maxAge: 60 * 60 * 1000, // 1 hour in ms
		},
	},
	webmention_api = /webmention\.io\/api\//,
	// Never cache
	ignore = [
		"/api/",
		".ogg",
		".mp3",
		".mp4",
		".ogv",
		".webm",
		"chrome-extension",
	],
	// How to decide what gets cached and
	// what might not be left out
	high_priority = [/aaron\-gustafson\.com/, /adaptivewebdesign\.info/],
	avatars = /webmention\.io/,
	fetch_config = {
		images: {
			mode: "no-cors",
		},
	};

let slow_connection = false,
	save_data;

if ("connection" in navigator) {
	slow_connection = navigator.connection.downlink < 0.5;
	save_data = navigator.connection.saveData;
}
