import { Hono } from "hono";
import type { UiResponse } from "@devvit/web/shared";
import { context } from "@devvit/web/server";
import { ensurePostFor } from "../core/dailyPost";
import { todayKey } from "../core/puzzles";

export const menu = new Hono();

// Moderator action: "Create today's Sourceword post". Does nothing new if it is already up.
menu.post("/post-create", async (c) => {
  try {
    const result = await ensurePostFor(todayKey());
    const target = result.postId ? `https://reddit.com/r/${context.subredditName}/comments/${result.postId.replace("t3_", "")}` : undefined;

    if (result.status === "skipped") {
      return c.json<UiResponse>({ showToast: "There is no puzzle for today in the app's data." }, 200);
    }
    if (result.status === "exists") {
      return c.json<UiResponse>(
        target ? { showToast: "Today's post is already up.", navigateTo: target } : { showToast: "Today's post is already being created." },
        200,
      );
    }
    return c.json<UiResponse>(target ? { navigateTo: target } : { showToast: "Post created." }, 200);
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>({ showToast: "Failed to create post" }, 400);
  }
});
