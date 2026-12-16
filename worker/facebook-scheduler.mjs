const API = 'https://api.github.com';
const REPOSITORY = 'cprec-nepal/pharmaCPREC-Nepal';
const WORKFLOW = 'daily-facebook-post.yml';
const NPT_OFFSET_MS = 5 * 60 * 60 * 1000 + 45 * 60 * 1000;
const MAX_JOBS = 20;
const MAX_RETRIES = 10;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
function partsNpt(ms) {
  const d = new Date(ms + NPT_OFFSET_MS);
  return {
    year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
    hour: d.getUTCHours(), minute: d.getUTCMinutes(), weekday: d.getUTCDay(),
  };
}
function dateNpt(ms) {
  const p = partsNpt(ms);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
function parseNptAt(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const utc = Date.UTC(year, month - 1, day, hour, minute) - NPT_OFFSET_MS;
  const p = partsNpt(utc);
  return p.year === year && p.month === month && p.day === day && p.hour === hour && p.minute === minute ? utc : NaN;
}
function shiftDate(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d + days));
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}-${String(at.getUTCDate()).padStart(2, '0')}`;
}
function nextRecurringAt(job, after = Date.now()) {
  let date = dateNpt(after);
  let at = parseNptAt(date, job.time);
  if (job.kind === 'weekly') {
    const today = partsNpt(after).weekday;
    let add = (job.weekday - today + 7) % 7;
    if (add === 0 && at <= after) add = 7;
    date = shiftDate(date, add);
    at = parseNptAt(date, job.time);
  } else if (at <= after) {
    date = shiftDate(date, 1);
    at = parseNptAt(date, job.time);
  }
  return at;
}
function workflowSlot(ms) { return partsNpt(ms).hour < 12 ? '1' : '2'; }

export class FacebookPostScheduler {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    let input = {};
    try { input = await request.json(); } catch (e) { return json({ error: 'Invalid JSON' }, 400); }
    const action = String(input.action || 'list');
    const jobs = await this.state.storage.get('jobs') || [];

    if (action === 'list') return json({ jobs: jobs.map(publicJob_).sort((a, b) => a.nextAt - b.nextAt) });

    if (action === 'cancel') {
      const id = String(input.id || '');
      const ix = jobs.findIndex(j => j.id === id && ['scheduled', 'retrying'].includes(j.status));
      if (ix < 0) return json({ error: 'That scheduled post was not found or has already run.' }, 404);
      jobs.splice(ix, 1);
      await this.saveJobs_(jobs);
      return json({ ok: true, jobs: jobs.map(publicJob_) });
    }

    if (action !== 'schedule') return json({ error: 'Choose schedule, cancel, or list.' }, 400);
    if (!String(this.env.GITHUB_WORKFLOW_TOKEN || '').trim()) return json({ error: 'GitHub workflow token is not configured.' }, 503);
    if (jobs.filter(j => ['scheduled', 'retrying'].includes(j.status)).length >= MAX_JOBS) {
      return json({ error: `The schedule is full (maximum ${MAX_JOBS} pending posts).` }, 409);
    }

    const kind = String(input.kind || 'once');
    const now = Date.now();
    const job = {
      id: crypto.randomUUID(), kind, createdAt: now, status: 'scheduled', retries: 0,
    };
    if (kind === 'once') {
      const at = Number(input.at);
      if (!Number.isFinite(at) || at < now - 30000 || at > now + 90 * 86400000) {
        return json({ error: 'Choose a time from now through the next 90 days.' }, 400);
      }
      job.at = at;
      job.nextAt = Math.max(now, at);
    } else if (kind === 'daily' || kind === 'weekly') {
      const time = String(input.time || '');
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return json({ error: 'Choose a valid Kathmandu time.' }, 400);
      job.time = time;
      if (kind === 'weekly') {
        const weekday = Number(input.weekday);
        if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return json({ error: 'Choose a weekday.' }, 400);
        job.weekday = weekday;
      }
      job.nextAt = nextRecurringAt(job, now);
    } else {
      return json({ error: 'Schedule type must be once, daily, or weekly.' }, 400);
    }
    if (!Number.isFinite(job.nextAt)) return json({ error: 'Could not calculate that Kathmandu time.' }, 400);
    jobs.push(job);
    await this.saveJobs_(jobs);
    return json({ ok: true, job: publicJob_(job), jobs: jobs.map(publicJob_) }, 201);
  }

  async alarm() {
    const jobs = await this.state.storage.get('jobs') || [];
    const now = Date.now();
    const due = jobs.filter(j => ['scheduled', 'retrying'].includes(j.status) && j.nextAt <= now)
      .sort((a, b) => a.nextAt - b.nextAt);
    // Dispatch one workflow per alarm to avoid bursts and preserve the daily-post
    // workflow's release-file serialization. Additional overdue jobs follow shortly.
    const job = due[0];
    if (job) {
      // Preserve the intended occurrence while nextAt is moved for retries.
      if (!job.occurrenceAt) job.occurrenceAt = job.nextAt;
      try {
        if (await this.workflowBusy_()) {
          job.nextAt = now + 60000;
          job.status = 'scheduled';
          await this.saveJobs_(jobs);
          return;
        }
        await this.dispatch_(job);
        job.lastDispatchedAt = now;
        job.lastError = '';
        job.retries = 0;
        if (job.kind === 'once') job.status = 'dispatched';
        else {
          job.status = 'scheduled';
          job.nextAt = nextRecurringAt(job, now + 1000);
          delete job.occurrenceAt;
        }
      } catch (e) {
        job.retries = (job.retries || 0) + 1;
        job.lastError = String(e.message || e).slice(0, 180);
        if (job.retries >= MAX_RETRIES) job.status = 'failed';
        else { job.status = 'retrying'; job.nextAt = now + 60000; }
      }
    }
    await this.saveJobs_(jobs);
  }

  async workflowBusy_() {
    const token = String(this.env.GITHUB_WORKFLOW_TOKEN || '').trim();
    const url = `${API}/repos/${REPOSITORY}/actions/workflows/${WORKFLOW}/runs?per_page=100`;
    const response = await fetch(url, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28', 'user-agent': 'Aushadhi-Facebook-Post-Scheduler' },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Could not check GitHub workflow queue (HTTP ${response.status}).`);
    const data = await response.json();
    return Array.isArray(data.workflow_runs) && data.workflow_runs.some(r => r.status === 'queued' || r.status === 'in_progress');
  }

  async dispatch_(job) {
    const token = String(this.env.GITHUB_WORKFLOW_TOKEN || '').trim();
    if (!token) throw new Error('GitHub workflow secret is not configured (GITHUB_WORKFLOW_TOKEN).');
    const at = job.occurrenceAt || job.nextAt;
    const occurrence = job.kind === 'once' ? job.id : `${job.id}_${dateNpt(at)}_${String(at)}`;
    const response = await fetch(`${API}/repos/${REPOSITORY}/actions/workflows/${WORKFLOW}/dispatches`, {
      method: 'POST',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'Aushadhi-Facebook-Post-Scheduler',
      },
      body: JSON.stringify({
        ref: 'main',
        inputs: {
          date: dateNpt(at),
          slot: workflowSlot(at),
          post: 'true',
          platforms: 'facebook',
          force: 'false',
          schedule_id: occurrence,
        },
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (response.status !== 204) {
      // Do not include response text: it could contain implementation details.
      throw new Error(`GitHub workflow dispatch failed (HTTP ${response.status}).`);
    }
  }

  async saveJobs_(jobs) {
    const active = jobs.filter(j => ['scheduled', 'retrying'].includes(j.status));
    const historyLimit = Math.max(0, MAX_JOBS - active.length);
    const history = historyLimit ? jobs.filter(j => !['scheduled', 'retrying'].includes(j.status) && j.createdAt > Date.now() - 7 * 86400000).slice(-historyLimit) : [];
    const kept = history.concat(active);
    await this.state.storage.put('jobs', kept);
    const next = kept.filter(j => ['scheduled', 'retrying'].includes(j.status)).reduce((m, j) => Math.min(m, j.nextAt), Infinity);
    if (Number.isFinite(next)) await this.state.storage.setAlarm(Math.max(Date.now() + 1000, next));
    else await this.state.storage.deleteAlarm();
  }
}

function publicJob_(job) {
  return {
    id: job.id, kind: job.kind, status: job.status, createdAt: job.createdAt,
    nextAt: job.nextAt, time: job.time || '', weekday: Number.isInteger(job.weekday) ? job.weekday : null,
    lastDispatchedAt: job.lastDispatchedAt || null, retries: job.retries || 0,
    ...(job.lastError ? { lastError: job.lastError } : {}),
  };
}

export const schedulerTime_ = { dateNpt, parseNptAt, nextRecurringAt };
