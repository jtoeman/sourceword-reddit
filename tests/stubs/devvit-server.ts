// In-memory stand-in for @devvit/web/server, used only by the local smoke test.
const strings = new Map<string, string>();
const hashes = new Map<string, Record<string, string>>();
const zsets = new Map<string, Map<string, number>>();

export const context: {
  userId: string | undefined;
  username: string | undefined;
  postData: Record<string, unknown> | undefined;
  subredditName: string;
} = {
  userId: "t2_tester",
  username: "tester",
  postData: undefined,
  subredditName: "sourceword",
};

export const redis = {
  async get(key: string) {
    return strings.get(key);
  },
  async mGet(keys: string[]) {
    return keys.map((k) => strings.get(k) ?? null);
  },
  async set(key: string, value: string) {
    strings.set(key, value);
  },
  async hSet(key: string, fields: Record<string, string>) {
    hashes.set(key, { ...(hashes.get(key) ?? {}), ...fields });
  },
  async hGetAll(key: string) {
    return hashes.get(key) ?? {};
  },
  async hGet(key: string, field: string) {
    return hashes.get(key)?.[field];
  },
  async zAdd(key: string, ...members: { member: string; score: number }[]) {
    const set = zsets.get(key) ?? new Map<string, number>();
    for (const m of members) set.set(m.member, m.score);
    zsets.set(key, set);
    return members.length;
  },
  async zScore(key: string, member: string) {
    return zsets.get(key)?.get(member);
  },
  async zCard(key: string) {
    return zsets.get(key)?.size ?? 0;
  },
  async zRank(key: string, member: string) {
    const asc = [...(zsets.get(key) ?? new Map<string, number>()).entries()].sort((a, b) => a[1] - b[1]);
    const i = asc.findIndex(([m]) => m === member);
    return i === -1 ? undefined : i;
  },
  async zRange(key: string, start: number, stop: number, options?: { reverse?: boolean }) {
    const rows = [...(zsets.get(key) ?? new Map<string, number>()).entries()]
      .sort((a, b) => (options?.reverse ? b[1] - a[1] : a[1] - b[1]))
      .map(([member, score]) => ({ member, score }));
    return rows.slice(start, stop + 1);
  },
  async incrBy(key: string, by: number) {
    const next = Number(strings.get(key) ?? "0") + by;
    strings.set(key, String(next));
    return next;
  },
  async del(key: string) {
    strings.delete(key);
  },
};

// What the fake subreddit holds, and what the app did to it.
export const fake = {
  posts: [] as { id: string; title: string; postData: unknown }[],
  comments: [] as { postId: string; text: string; stickied: boolean }[],
  failComments: false,
  failPosts: false,
  commentAuthor: undefined as string | undefined, // who Reddit says wrote the comment
  deletedComments: [] as string[],
  flairs: [] as { username: string; text: string }[],
  failFlair: false,
};

export const reddit = {
  async getCurrentUsername() {
    return "tester";
  },
  getNewPosts() {
    return { all: async () => [...fake.posts].reverse() };
  },
  async submitCustomPost(opts: { title: string; postData?: unknown }) {
    if (fake.failPosts) throw new Error("reddit is down");
    const post = { id: `t3_post${fake.posts.length + 1}`, title: opts.title, postData: opts.postData };
    fake.posts.push(post);
    return post;
  },
  async setUserFlair(opts: { username: string; text: string }) {
    if (fake.failFlair) throw new Error("no flair permission");
    fake.flairs.push({ username: opts.username, text: opts.text });
  },
  async submitComment(opts: { id: string; text: string }) {
    if (fake.failComments) throw new Error("no comment permission");
    const record = { postId: opts.id, text: opts.text, stickied: false };
    fake.comments.push(record);
    const id = `t1_comment${fake.comments.length}`;
    return {
      id,
      authorName: fake.commentAuthor ?? (opts as { runAs?: string }).runAs === "USER" ? (fake.commentAuthor ?? context.username ?? "") : "sourceword-app",
      async delete() {
        fake.deletedComments.push(id);
      },
      async distinguish(sticky?: boolean) {
        record.stickied = Boolean(sticky);
      },
    };
  },
};
