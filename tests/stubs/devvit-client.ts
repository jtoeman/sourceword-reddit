// Stand-in for @devvit/web/client in the local preview only.
export function requestExpandedMode(_event: Event, entry: string): void {
  window.location.href = `/${entry}.html`;
}
export function showToast(text: string): void {
  console.log(`[toast] ${text}`);
}
export function navigateTo(url: string): void {
  console.log(`[navigateTo] ${url}`);
}
