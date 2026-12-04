// Error reporting through PostHog, only when a project key is set in config.js.
// Nothing else is collected: no page views, no clicks, no session recording,
// and no measurements or pattern data are attached to error reports.

const cfg = (window.TOILE_CONFIG || {}).posthog || {};
const queue = [];
let ready = false;

export function reportError(error, where) {
  const err = error instanceof Error ? error : new Error(typeof error === 'string' ? error : JSON.stringify(error));
  console.error(where ? `[${where}]` : '', err);
  if (!cfg.key) return;
  if (ready) window.posthog.captureException(err, { where: where || 'app' });
  else if (queue.length < 20) queue.push([err, where]);
}

export function initTelemetry() {
  if (!cfg.key) return;
  window.addEventListener('error', e => { if (!ready && e.error) queue.push([e.error, 'window']); });
  window.addEventListener('unhandledrejection', e => { if (!ready && e.reason instanceof Error) queue.push([e.reason, 'promise']); });
  const host = (cfg.host || 'https://us.i.posthog.com').replace(/\/$/, '');
  const s = document.createElement('script');
  s.async = true; s.crossOrigin = 'anonymous';
  s.src = `${host.replace('.i.posthog.com', '-assets.i.posthog.com')}/static/array.js`;
  s.onload = () => {
    if (!window.posthog || !window.posthog.init) return;
    window.posthog.init(cfg.key, {
      api_host: host,
      capture_exceptions: true,      // uncaught errors and rejected promises
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      disable_surveys: true,
      person_profiles: 'never',
      loaded: () => { ready = true; for (const [err, where] of queue.splice(0)) window.posthog.captureException(err, { where: where || 'app' }); },
    });
  };
  document.head.appendChild(s);
}
