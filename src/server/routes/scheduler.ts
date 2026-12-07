import { Hono } from "hono";
import type { TriggerResponse } from "@devvit/web/shared";
import { ensurePostFor } from "../core/dailyPost";
import { todayKey } from "../core/puzzles";

export const scheduler = new Hono();

// Runs every hour on the hour. The hour boundary matches midnight in New York, so the
// day's post appears at midnight ET, and a missed run is made up by the next one.
scheduler.post("/daily-post", async (c) => {
  try {
    const result = await ensurePostFor(todayKey());
    return c.json<TriggerResponse>({ status: "success", message: `${result.status} ${result.postId ?? ""}`.trim() }, 200);
  } catch (error) {
    console.error(`Daily post failed: ${error}`);
    return c.json<TriggerResponse>({ status: "error", message: "Failed to create the daily post" }, 500);
  }
});
