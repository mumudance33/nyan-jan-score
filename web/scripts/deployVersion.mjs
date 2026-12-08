import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function dayRange(createdAt) {
  const timestamp = Date.parse(createdAt);
  if (!Number.isFinite(timestamp)) throw new Error('Invalid workflow run creation time.');
  const localDay = Math.floor((timestamp + JST_OFFSET_MS) / DAY_MS) * DAY_MS;
  const start = localDay - JST_OFFSET_MS;
  return {
    date: new Date(localDay).toISOString().slice(0, 10).replaceAll('-', ''),
    start,
    end: start + DAY_MS - 1000,
  };
}

export async function resolveDeployVersion({ apiUrl, repository, token, runId, fetchImpl = fetch }) {
  if (!apiUrl || !repository || !token || !runId) throw new Error('Missing GitHub Actions environment variables.');
  const base = `${apiUrl}/repos/${repository}/actions`;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  async function get(url) {
    const response = await fetchImpl(url, { headers });
    if (!response.ok) throw new Error(`GitHub API request failed: ${response.status} ${response.statusText}`);
    return response.json();
  }
  async function listRuns(params) {
    const runs = [];
    for (let page = 1; page <= 10; page += 1) {
      const query = new URLSearchParams({ ...params, per_page: '100', page: String(page) });
      const result = await get(`${base}/workflows/deploy.yml/runs?${query}`);
      if (!Array.isArray(result.workflow_runs) || typeof result.total_count !== 'number') {
        throw new Error('Invalid workflow runs response.');
      }
      if (result.total_count > 1000) throw new Error('Too many matching workflow runs to calculate a reliable version.');
      runs.push(...result.workflow_runs);
      if (runs.length >= result.total_count) return runs;
      if (result.workflow_runs.length === 0) throw new Error('Incomplete workflow run history.');
    }
    throw new Error('Workflow run history exceeded the pagination limit.');
  }

  const current = await get(`${base}/runs/${runId}`);
  if (current.head_branch !== 'main') throw new Error('Deploy versions can only be calculated for main.');
  let push = current;
  if (current.event !== 'push') {
    if (current.event !== 'workflow_dispatch') throw new Error(`Unsupported deployment event: ${current.event}`);
    const candidates = await listRuns({ branch: 'main', event: 'push', head_sha: current.head_sha });
    push = candidates
      .filter((run) => run.id < current.id && run.head_sha === current.head_sha)
      .sort((a, b) => b.id - a.id)[0];
    if (!push) throw new Error('No matching main push found for this manual deployment.');
  }

  const day = dayRange(push.created_at);
  const query = {
    branch: 'main',
    event: 'push',
    created: `${new Date(day.start).toISOString()}..${new Date(day.end).toISOString()}`,
  };
  let runs = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    runs = await listRuns(query);
    if (runs.some((run) => run.id === push.id)) break;
    if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  if (!runs.some((run) => run.id === push.id)) throw new Error('Current push was not found in the workflow run history.');
  const count = runs.filter((run) => run.id <= push.id).length;
  return `${day.date}.${count}`;
}

async function main() {
  const version = await resolveDeployVersion({
    apiUrl: process.env.GITHUB_API_URL,
    repository: process.env.GITHUB_REPOSITORY,
    token: process.env.GITHUB_TOKEN,
    runId: process.env.GITHUB_RUN_ID,
  });
  if (!process.env.GITHUB_OUTPUT) throw new Error('Missing GITHUB_OUTPUT.');
  await appendFile(process.env.GITHUB_OUTPUT, `version=${version}\n`);
  console.log(`Deploy version: ${version}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
