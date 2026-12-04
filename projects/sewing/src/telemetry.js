// Errors the app catches itself are sent to PostHog as exceptions. PostHog is
// loaded by the snippet in index.html (the same project and settings as Mia's
// other sites; the `app` property is "calico"), which also captures uncaught
// errors on its own.

export function reportError(error, where) {
  const err = error instanceof Error ? error : new Error(typeof error === 'string' ? error : JSON.stringify(error));
  console.error(where ? `[${where}]` : '', err);
  try { window.posthog?.captureException?.(err, { where: where || 'app' }); } catch { /* reporting must never break the app */ }
}
