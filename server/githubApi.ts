const GITHUB_API_BASE = 'https://api.github.com';

export interface GitHubStatusResult {
  configured: boolean;
  connected: boolean;
  login?: string;
  name?: string | null;
  avatarUrl?: string;
  message: string;
}

export interface GitHubRepoItem {
  id: number;
  name: string;
  fullName: string;
  private: boolean;
  htmlUrl: string;
  description: string | null;
  defaultBranch: string;
  updatedAt: string;
}

function getToken(): string | null {
  const raw = (process.env.GITHUB_TOKEN ?? '').trim();
  return raw ? raw : null;
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Foros-Creation-AI',
    'Content-Type': 'application/json',
  };
}

export async function getGitHubStatus(): Promise<GitHubStatusResult> {
  const token = getToken();
  if (!token) {
    return {
      configured: false,
      connected: false,
      message: 'Server-side GITHUB_TOKEN is not configured. Add it in environment secrets to enable GitHub actions.',
    };
  }

  try {
    const resp = await fetch(`${GITHUB_API_BASE}/user`, {
      headers: githubHeaders(token),
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      return {
        configured: true,
        connected: false,
        message: `GitHub API returned HTTP ${resp.status}. Verify server-side GITHUB_TOKEN permissions.`,
      };
    }
    const data = (await resp.json()) as { login?: string; name?: string | null; avatar_url?: string };
    return {
      configured: true,
      connected: true,
      login: data.login,
      name: data.name ?? null,
      avatarUrl: data.avatar_url,
      message: data.login ? `Connected as @${data.login}` : 'Connected to GitHub API.',
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      message: err instanceof Error ? `GitHub connection error: ${err.message}` : 'Unable to reach GitHub API.',
    };
  }
}

export async function listGitHubRepos(): Promise<{ ok: boolean; repos: GitHubRepoItem[]; error?: string }> {
  const token = getToken();
  if (!token) {
    return { ok: false, repos: [], error: 'GITHUB_TOKEN is not configured on the server.' };
  }

  try {
    const resp = await fetch(`${GITHUB_API_BASE}/user/repos?per_page=30&sort=updated`, {
      headers: githubHeaders(token),
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      return { ok: false, repos: [], error: `GitHub API returned HTTP ${resp.status}.` };
    }
    const raw = (await resp.json()) as Array<{
      id: number;
      name: string;
      full_name: string;
      private: boolean;
      html_url: string;
      description: string | null;
      default_branch: string;
      updated_at: string;
    }>;
    return {
      ok: true,
      repos: raw.map((r) => ({
        id: r.id,
        name: r.name,
        fullName: r.full_name,
        private: Boolean(r.private),
        htmlUrl: r.html_url,
        description: r.description ?? null,
        defaultBranch: r.default_branch || 'main',
        updatedAt: r.updated_at,
      })),
    };
  } catch (err) {
    return {
      ok: false,
      repos: [],
      error: err instanceof Error ? err.message : 'Failed to list GitHub repositories.',
    };
  }
}

export async function createGitHubRepo(params: {
  name: string;
  description?: string;
  isPrivate: boolean;
}): Promise<{ ok: boolean; repo?: GitHubRepoItem; error?: string; status: number }> {
  const token = getToken();
  if (!token) {
    return { ok: false, status: 503, error: 'GITHUB_TOKEN is not configured on the server.' };
  }

  const safeName = params.name.trim().replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80);
  if (!safeName) {
    return { ok: false, status: 400, error: 'Provide a valid repository name.' };
  }

  try {
    const resp = await fetch(`${GITHUB_API_BASE}/user/repos`, {
      method: 'POST',
      headers: githubHeaders(token),
      body: JSON.stringify({
        name: safeName,
        description: (params.description ?? 'Created from Foros Creation AI').slice(0, 200),
        private: params.isPrivate,
        auto_init: true,
      }),
      signal: AbortSignal.timeout(12000),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        error: typeof data.message === 'string' ? data.message : `GitHub API returned HTTP ${resp.status}.`,
      };
    }
    return {
      ok: true,
      status: 201,
      repo: {
        id: Number(data.id),
        name: String(data.name),
        fullName: String(data.full_name),
        private: Boolean(data.private),
        htmlUrl: String(data.html_url),
        description: typeof data.description === 'string' ? data.description : null,
        defaultBranch: typeof data.default_branch === 'string' ? data.default_branch : 'main',
        updatedAt: typeof data.updated_at === 'string' ? data.updated_at : new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'GitHub repository creation failed.',
    };
  }
}

export async function pushFileToGitHubRepo(params: {
  owner: string;
  repo: string;
  filePath: string;
  content: string;
  commitMessage: string;
  branch?: string;
}): Promise<{ ok: boolean; commitUrl?: string; htmlUrl?: string; error?: string; status: number }> {
  const token = getToken();
  if (!token) {
    return { ok: false, status: 503, error: 'GITHUB_TOKEN is not configured on the server.' };
  }

  const cleanOwner = params.owner.trim();
  const cleanRepo = params.repo.trim();
  const cleanPath = params.filePath.trim().replace(/^\/+/, '');
  const safeBranch = (params.branch ?? 'main').trim() || 'main';
  if (!/^[a-zA-Z0-9-]+$/.test(cleanOwner) || !/^[a-zA-Z0-9._-]+$/.test(cleanRepo)) {
    return { ok: false, status: 400, error: 'Invalid owner or repository name.' };
  }
  if (!cleanPath || cleanPath.includes('..')) {
    return { ok: false, status: 400, error: 'Invalid repository file path.' };
  }
  if (params.content.length > 500_000) {
    return { ok: false, status: 413, error: 'File content exceeds 500 KB safety limit.' };
  }

  const apiUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/contents/${cleanPath
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;

  try {
    // Check if file already exists to obtain its SHA for safe update
    let existingSha: string | undefined;
    const checkResp = await fetch(`${apiUrl}?ref=${encodeURIComponent(safeBranch)}`, {
      headers: githubHeaders(token),
      signal: AbortSignal.timeout(8000),
    });
    if (checkResp.ok) {
      const existing = (await checkResp.json()) as { sha?: string };
      if (typeof existing.sha === 'string') existingSha = existing.sha;
    }

    const putResp = await fetch(apiUrl, {
      method: 'PUT',
      headers: githubHeaders(token),
      body: JSON.stringify({
        message: params.commitMessage.trim().slice(0, 160) || `Update ${cleanPath} from Foros Creation AI`,
        content: Buffer.from(params.content, 'utf8').toString('base64'),
        branch: safeBranch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
      signal: AbortSignal.timeout(12000),
    });

    const data = (await putResp.json()) as {
      message?: string;
      content?: { html_url?: string };
      commit?: { html_url?: string };
    };
    if (!putResp.ok) {
      return {
        ok: false,
        status: putResp.status,
        error: data.message || `GitHub API returned HTTP ${putResp.status}.`,
      };
    }

    return {
      ok: true,
      status: 200,
      commitUrl: data.commit?.html_url,
      htmlUrl: data.content?.html_url,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Failed to push file to GitHub.',
    };
  }
}

export async function triggerAndroidReleaseWorkflow(params: {
  owner: string;
  repo: string;
  branch?: string;
  buildTarget: 'signed_aab' | 'signed_apk' | 'both';
  runTests: boolean;
}): Promise<{ ok: boolean; status: number; message?: string; actionsUrl?: string; error?: string }> {
  const token = getToken();
  if (!token) {
    return { ok: false, status: 503, error: 'GITHUB_TOKEN is not configured on the server.' };
  }

  const cleanOwner = params.owner.trim();
  const cleanRepo = params.repo.trim();
  const ref = (params.branch ?? 'main').trim() || 'main';
  if (!/^[a-zA-Z0-9-]+$/.test(cleanOwner) || !/^[a-zA-Z0-9._-]+$/.test(cleanRepo)) {
    return { ok: false, status: 400, error: 'Invalid owner or repository name.' };
  }

  const dispatchUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/actions/workflows/android-release.yml/dispatches`;
  const actionsUrl = `https://github.com/${cleanOwner}/${cleanRepo}/actions/workflows/android-release.yml`;

  try {
    const resp = await fetch(dispatchUrl, {
      method: 'POST',
      headers: githubHeaders(token),
      body: JSON.stringify({
        ref,
        inputs: {
          build_target: params.buildTarget,
          run_tests: String(params.runTests),
          release_tag: 'v1.0.0',
        },
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (resp.status === 204 || resp.ok) {
      return {
        ok: true,
        status: 202,
        actionsUrl,
        message: `Triggered Android Release CI (${params.buildTarget}) on ${cleanOwner}/${cleanRepo}@${ref}.`,
      };
    }

    const errData = (await resp.json().catch(() => ({}))) as { message?: string };
    return {
      ok: false,
      status: resp.status,
      error:
        errData.message ||
        `GitHub Actions dispatch returned HTTP ${resp.status}. Ensure .github/workflows/android-release.yml exists on branch '${ref}' and GITHUB_TOKEN has workflow permission.`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Failed to dispatch GitHub Actions workflow.',
    };
  }
}

export async function listAndroidReleaseRuns(params: {
  owner: string;
  repo: string;
}): Promise<{
  ok: boolean;
  status: number;
  runs: Array<{
    id: number;
    runNumber: number;
    status: string;
    conclusion: string | null;
    event: string;
    headBranch: string;
    htmlUrl: string;
    createdAt: string;
    updatedAt: string;
    artifacts: Array<{
      id: number;
      name: string;
      sizeInBytes: number;
      expired: boolean;
      createdAt: string;
    }>;
  }>;
  error?: string;
}> {
  const token = getToken();
  if (!token) {
    return { ok: false, status: 503, runs: [], error: 'GITHUB_TOKEN is not configured on the server.' };
  }

  const cleanOwner = params.owner.trim();
  const cleanRepo = params.repo.trim();
  if (!/^[a-zA-Z0-9-]+$/.test(cleanOwner) || !/^[a-zA-Z0-9._-]+$/.test(cleanRepo)) {
    return { ok: false, status: 400, runs: [], error: 'Invalid owner or repository name.' };
  }

  const runsUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/actions/workflows/android-release.yml/runs?per_page=8`;

  try {
    const resp = await fetch(runsUrl, {
      headers: githubHeaders(token),
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      const errData = (await resp.json().catch(() => ({}))) as { message?: string };
      return {
        ok: false,
        status: resp.status,
        runs: [],
        error: errData.message || `GitHub Actions runs API returned HTTP ${resp.status}.`,
      };
    }

    const payload = (await resp.json()) as {
      workflow_runs?: Array<{
        id: number;
        run_number: number;
        status: string;
        conclusion: string | null;
        event: string;
        head_branch: string;
        html_url: string;
        created_at: string;
        updated_at: string;
      }>;
    };

    const rawRuns = Array.isArray(payload.workflow_runs) ? payload.workflow_runs : [];
    const enrichedRuns = await Promise.all(
      rawRuns.slice(0, 6).map(async (run) => {
        let artifacts: Array<{
          id: number;
          name: string;
          sizeInBytes: number;
          expired: boolean;
          createdAt: string;
        }> = [];
        if (run.status === 'completed') {
          try {
            const artResp = await fetch(
              `${GITHUB_API_BASE}/repos/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/actions/runs/${run.id}/artifacts`,
              {
                headers: githubHeaders(token),
                signal: AbortSignal.timeout(8000),
              },
            );
            if (artResp.ok) {
              const artData = (await artResp.json()) as {
                artifacts?: Array<{
                  id: number;
                  name: string;
                  size_in_bytes: number;
                  expired: boolean;
                  created_at: string;
                }>;
              };
              artifacts = (artData.artifacts ?? []).map((a) => ({
                id: Number(a.id),
                name: String(a.name),
                sizeInBytes: Number(a.size_in_bytes ?? 0),
                expired: Boolean(a.expired),
                createdAt: String(a.created_at ?? ''),
              }));
            }
          } catch {
            // Keep run listing resilient even if individual artifact probe fails
          }
        }
        return {
          id: Number(run.id),
          runNumber: Number(run.run_number),
          status: String(run.status),
          conclusion: run.conclusion ?? null,
          event: String(run.event),
          headBranch: String(run.head_branch || 'main'),
          htmlUrl: String(run.html_url),
          createdAt: String(run.created_at),
          updatedAt: String(run.updated_at),
          artifacts,
        };
      }),
    );

    return { ok: true, status: 200, runs: enrichedRuns };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      runs: [],
      error: err instanceof Error ? err.message : 'Failed to fetch GitHub Actions runs.',
    };
  }
}

export async function downloadAndroidReleaseArtifact(params: {
  owner: string;
  repo: string;
  artifactId: number;
}): Promise<{ ok: boolean; status: number; buffer?: Buffer; filename?: string; error?: string }> {
  const token = getToken();
  if (!token) {
    return { ok: false, status: 503, error: 'GITHUB_TOKEN is not configured on the server.' };
  }

  const cleanOwner = params.owner.trim();
  const cleanRepo = params.repo.trim();
  if (!/^[a-zA-Z0-9-]+$/.test(cleanOwner) || !/^[a-zA-Z0-9._-]+$/.test(cleanRepo)) {
    return { ok: false, status: 400, error: 'Invalid owner or repository name.' };
  }
  if (!Number.isInteger(params.artifactId) || params.artifactId <= 0) {
    return { ok: false, status: 400, error: 'Invalid artifact ID.' };
  }

  const artifactUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/actions/artifacts/${params.artifactId}/zip`;
  try {
    const resp = await fetch(artifactUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Foros-Creation-AI',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(30000),
    });

    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        error: `Unable to download GitHub Actions artifact (HTTP ${resp.status}).`,
      };
    }

    const arrayBuf = await resp.arrayBuffer();
    return {
      ok: true,
      status: 200,
      buffer: Buffer.from(arrayBuf),
      filename: 'Foros-Creation-AI-Release.zip',
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Artifact download failed.',
    };
  }
}

export async function downloadExtractedBinaryFromArtifact(params: {
  owner: string;
  repo: string;
  artifactId: number;
  extension: 'apk' | 'aab';
}): Promise<{
  ok: boolean;
  status: number;
  buffer?: Buffer;
  filename?: string;
  mimeType?: string;
  error?: string;
}> {
  const downloaded = await downloadAndroidReleaseArtifact({
    owner: params.owner,
    repo: params.repo,
    artifactId: params.artifactId,
  });
  if (!downloaded.ok || !downloaded.buffer) {
    return {
      ok: false,
      status: downloaded.status,
      error: downloaded.error ?? 'Unable to download artifact archive from GitHub Actions.',
    };
  }

  const { execFile } = await import('child_process');
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');

  const tmpZip = path.join(
    os.tmpdir(),
    `gh-art-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.zip`,
  );
  const tmpOut = path.join(
    os.tmpdir(),
    `gh-bin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${params.extension}`,
  );

  const py = [
    'import os, sys, zipfile',
    'in_zip, ext, out_file = sys.argv[1], sys.argv[2], sys.argv[3]',
    'suffix = "." + ext.lower()',
    'with zipfile.ZipFile(in_zip, "r") as zf:',
    '    matches = [n for n in zf.namelist() if n.lower().endswith(suffix) and not n.endswith("/")]',
    '    if not matches:',
    '        sys.stderr.write(f"No {suffix} binary found in artifact archive.")',
    '        sys.exit(2)',
    '    chosen = matches[0]',
    '    data = zf.read(chosen)',
    '    if len(data) == 0:',
    '        sys.stderr.write("Extracted binary is empty.")',
    '        sys.exit(3)',
    '    with open(out_file, "wb") as f:',
    '        f.write(data)',
    '    sys.stdout.write(os.path.basename(chosen))',
  ].join('\n');

  try {
    await fs.promises.writeFile(tmpZip, downloaded.buffer);
    const extractedName = await new Promise<string>((resolve, reject) => {
      execFile('python3', ['-c', py, tmpZip, params.extension, tmpOut], { timeout: 20000 }, (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr?.trim() || err.message));
        } else {
          resolve(stdout.trim() || `Foros-Creation-AI-1.0.0-release.${params.extension}`);
        }
      });
    });

    const binaryBuffer = await fs.promises.readFile(tmpOut);
    return {
      ok: true,
      status: 200,
      buffer: binaryBuffer,
      filename: extractedName,
      mimeType:
        params.extension === 'apk'
          ? 'application/vnd.android.package-archive'
          : 'application/octet-stream',
    };
  } catch (err) {
    return {
      ok: false,
      status: 404,
      error: err instanceof Error ? err.message : `No .${params.extension} binary found in artifact.`,
    };
  } finally {
    await fs.promises.unlink(tmpZip).catch(() => undefined);
    await fs.promises.unlink(tmpOut).catch(() => undefined);
  }
}

