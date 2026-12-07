import { reddit } from "@devvit/web/server";
import { postTitleFor } from "../../shared/dates";

// Each post remembers which day's board it opens (postData.dateKey).
export const createPost = async (dateKey: string) => {
  return await reddit.submitCustomPost({
    title: postTitleFor(dateKey),
    postData: { dateKey },
  });
};
