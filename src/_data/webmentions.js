import { refreshWebmentions } from "../../_11ty/webmentions-cache.js";

export default async function () {
	return refreshWebmentions();
}
