addEventListener("message", (messageEvent) => {
	if (messageEvent.data === "skip waiting") {
		messageEvent.waitUntil(self.skipWaiting());
	} else if (messageEvent.data === "clean up") {
		messageEvent.waitUntil(
			Promise.all(
				Object.values(sw_caches)
					.filter(({ limit }) => limit !== undefined)
					.map(({ name, limit }) => trimCache(name, limit)),
			),
		);
	}
});

// Deletes the oldest entries beyond the limit
async function trimCache(cache_name, limit) {
	const cache = await caches.open(cache_name);
	const items = await cache.keys();
	await Promise.all(items.slice(0, -limit).map((item) => cache.delete(item)));
}
