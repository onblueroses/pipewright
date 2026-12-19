import { afterEach, describe, expect, it, vi } from "vitest";
import { createExecutionContext } from "../../src/core/context.js";
import { createRegistry } from "../../src/core/registry.js";
import { twitterMonitorNode } from "../../src/nodes/integrations/social/twitter-monitor.js";

function run(twitter: { twitterApiIoKey?: string; blipbirdApiKey?: string }) {
	const registry = createRegistry();
	registry.register(twitterMonitorNode);
	return registry.execute(
		"twitter-monitor",
		{ keywords: ["workflow"], maxResults: 1 },
		createExecutionContext({}, {}, { twitter }),
	);
}

describe("twitter-monitor", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("uses the opted-in credential, preserves the cursor and limits output locally", async () => {
		const post = {
			id: "123",
			url: "https://x.com/example/status/123",
			text: "workflow",
			author: { name: "Example", userName: "example", followers: 2 },
			likeCount: 1,
			replyCount: 0,
			retweetCount: 0,
			createdAt: "2026-01-01T00:00:00Z",
		};
		const fetch = vi.fn().mockResolvedValue(
			Response.json({
				tweets: [post, { ...post, id: "124" }],
				has_next_page: true,
				next_cursor: "next",
			}),
		);
		vi.stubGlobal("fetch", fetch);
		const result = await run({
			twitterApiIoKey: "old",
			blipbirdApiKey: " new ",
		});
		expect(result.success).toBe(true);
		expect(result.output?.posts).toHaveLength(1);
		expect(result.output?.cursor).toBe("next");
		expect(fetch).toHaveBeenCalledTimes(1);
		const [url, options] = fetch.mock.calls[0];
		expect(new URL(url).origin).toBe("https://api.blipbird.com");
		expect(new URL(url).searchParams.get("query")).toContain("workflow");
		expect(options.headers["X-API-Key"]).toBe("new");
		expect(options.redirect).toBe("error");
	});

	it("does not retry the legacy 410 on a new provider", async () => {
		const fetch = vi
			.fn()
			.mockResolvedValue(new Response(null, { status: 410 }));
		vi.stubGlobal("fetch", fetch);
		expect(
			(await run({ twitterApiIoKey: "old", blipbirdApiKey: " " })).success,
		).toBe(false);
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(new URL(fetch.mock.calls[0][0]).host).toBe("api.twitterapi.io");
		expect(fetch.mock.calls[0][1].headers["X-API-Key"]).toBe("old");
	});

	it("fails closed on missing credentials and API error envelopes", async () => {
		const fetch = vi
			.fn()
			.mockResolvedValue(Response.json({ status: "error", tweets: [] }));
		vi.stubGlobal("fetch", fetch);
		expect((await run({})).success).toBe(false);
		expect(fetch).not.toHaveBeenCalled();
		expect((await run({ blipbirdApiKey: "new" })).success).toBe(false);
	});
});
