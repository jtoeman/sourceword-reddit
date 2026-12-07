// Bumps the build number shown in the app (0.1.0-b1 -> 0.1.0-b2).
// Runs before `npm run dev` (playtest) and `npm run deploy` (upload).
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../src/shared/build.json", import.meta.url);
const data = JSON.parse(readFileSync(file, "utf8"));
data.build += 1;
writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
console.log(`build label is now ${data.version}-b${data.build}`);
