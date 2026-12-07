import build from "./build.json";

// Shown in the app. The number bumps on every upload (see scripts/bump-build.mjs).
export const BUILD_LABEL = `${build.version}-b${build.build}`;
