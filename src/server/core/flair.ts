import { context, reddit } from "@devvit/web/server";
import type { PersonalStats } from "../../shared/stats";

// Opt-in only. Sets the player's flair in this community to their streak, e.g. "🔥 12".
export async function setStreakFlair(username: string, stats: PersonalStats): Promise<boolean> {
  try {
    await reddit.setUserFlair({
      subredditName: context.subredditName,
      username,
      text: stats.currentStreak > 0 ? `🔥 ${stats.currentStreak}` : "",
    });
    return true;
  } catch (error) {
    console.error(`Could not set flair for ${username}: ${error}`);
    return false;
  }
}
