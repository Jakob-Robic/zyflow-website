'use strict';

/**
 * Daily Journal release. Vercel Cron calls this once a day (vercel.json "crons");
 * it triggers a production rebuild through a deploy hook, and the build shows the
 * posts whose datePublished has come (scheduled posts stay hidden until then).
 *
 * Needs two production env vars: CRON_SECRET (Vercel sends it as a bearer token
 * with every cron call) and JOURNAL_DEPLOY_HOOK_URL (Project → Settings → Git →
 * Deploy Hooks, branch main). Without the hook it does nothing.
 */
module.exports = async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    res.status(401).json({ ok: false });
    return;
  }
  const hook = process.env.JOURNAL_DEPLOY_HOOK_URL;
  if (!hook) {
    res.status(200).json({ ok: false, reason: 'JOURNAL_DEPLOY_HOOK_URL is not set' });
    return;
  }
  try {
    const response = await fetch(hook, { method: 'POST' });
    res.status(response.ok ? 200 : 502).json({ ok: response.ok, status: response.status });
  } catch (error) {
    res.status(502).json({ ok: false, reason: 'deploy hook unreachable' });
  }
};
