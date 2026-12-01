#!/usr/bin/env node
/**
 * Publish this project to GitHub Pages without requiring a local git install.
 *
 * Usage:
 *   GITHUB_TOKEN=... GITHUB_REPO=central-kitchen-bom node scripts/deploy-github.mjs
 *
 * The token is read from GITHUB_TOKEN, or from .deploy-token in the project root.
 * .deploy-token is gitignored and must never be committed.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const API = 'https://api.github.com';
const TOKEN = process.env.GITHUB_TOKEN || (fs.existsSync(path.join(ROOT, '.deploy-token')) ? fs.readFileSync(path.join(ROOT, '.deploy-token'), 'utf8').trim() : '');
const REPO = process.env.GITHUB_REPO || 'central-kitchen-bom';
const DESCRIPTION = '中央厨房复合酱料及肉类腌制物料消耗统计系统（纯前端 / GitHub Pages）';

if (!TOKEN) {
  console.error('缺少 GITHUB_TOKEN。请设置环境变量，或在本目录创建 .deploy-token。');
  process.exit(1);
}

async function api(endpoint, options = {}) {
  const url = endpoint.startsWith('http') ? endpoint : `${API}${endpoint}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'central-kitchen-bom-deploy',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const error = new Error(`GitHub API ${options.method || 'GET'} ${endpoint} -> ${response.status}: ${text.slice(0, 500)}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function walk(root, relative = '') {
  const files = [];
  const dir = path.join(root, relative);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...walk(root, rel));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

function sourceFiles() {
  const excludedDirs = new Set(['.git', 'node_modules', 'dist', '.tmp-deploy', 'test-output', '.dsh']);
  const excludedFiles = new Set(['.deploy-token', 'package-lock.json', 'pnpm-debug.log']);
  const walkSource = (relative = '') => {
    const files = [];
    const dir = path.join(ROOT, relative);
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (excludedDirs.has(entry.name)) continue;
        files.push(...walkSource(rel));
      } else if (entry.isFile()) {
        if (excludedFiles.has(entry.name)) continue;
        if (entry.name.endsWith('.log')) continue;
        if (entry.name.endsWith('.tsbuildinfo')) continue;
        files.push(rel);
      }
    }
    return files;
  };
  return walkSource();
}

async function uploadBranch(owner, branch, files, root, message) {
  console.log(`\n[${branch}] ${files.length} files`);
  const tree = [];
  let index = 0;
  for (const file of files) {
    index += 1;
    const content = fs.readFileSync(path.join(root, file));
    const blob = await api(`/repos/${owner}/${REPO}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({ content: content.toString('base64'), encoding: 'base64' }),
    });
    tree.push({ path: file, mode: '100644', type: 'blob', sha: blob.sha });
    if (index % 10 === 0 || index === files.length) console.log(`  blobs ${index}/${files.length}`);
  }
  const treeResult = await api(`/repos/${owner}/${REPO}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({ tree }),
  });
  let parent = null;
  try {
    const ref = await api(`/repos/${owner}/${REPO}/git/ref/heads/${branch}`);
    parent = ref.object.sha;
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  const commit = await api(`/repos/${owner}/${REPO}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({ message, tree: treeResult.sha, parents: parent ? [parent] : [] }),
  });
  if (parent) {
    await api(`/repos/${owner}/${REPO}/git/refs/heads/${branch}`, {
      method: 'PATCH',
      body: JSON.stringify({ sha: commit.sha, force: true }),
    });
  } else {
    await api(`/repos/${owner}/${REPO}/git/refs`, {
      method: 'POST',
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commit.sha }),
    });
  }
  console.log(`  ${branch} -> ${commit.sha.slice(0, 8)}`);
  return commit.sha;
}

async function ensureInitialized(owner) {
  try {
    await api(`/repos/${owner}/${REPO}/git/ref/heads/main`);
    return;
  } catch (error) {
    if (error.status !== 404 && error.status !== 409) throw error;
  }
  try {
    const content = Buffer.from('# central-kitchen-bom\n\nCentral kitchen BOM system.\n', 'utf8').toString('base64');
    await api(`/repos/${owner}/${REPO}/contents/README.md`, {
      method: 'PUT',
      body: JSON.stringify({ message: 'Initialize repository', content }),
    });
    console.log('Initialized the empty repository with a first commit.');
  } catch (error) {
    // If another branch is already the default, an empty repository can still
    // reject Contents API calls; surface the real error for diagnosis.
    if (error.status !== 422) throw error;
  }
}

async function main() {
  const user = await api('/user');
  const owner = user.login;
  console.log(`GitHub user: ${owner}`);
  console.log(`Repository: ${owner}/${REPO}`);

  let repo = null;
  try {
    repo = await api(`/repos/${owner}/${REPO}`);
    console.log('Repository already exists; updating branches.');
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  if (!repo) {
    repo = await api('/user/repos', {
      method: 'POST',
      body: JSON.stringify({
        name: REPO,
        description: DESCRIPTION,
        private: false,
        has_issues: false,
        has_wiki: false,
        has_projects: false,
        auto_init: false,
      }),
    });
    console.log('Repository created.');
  }

  await ensureInitialized(owner);

  const mainFiles = sourceFiles();
  await uploadBranch(owner, 'main', mainFiles, ROOT, 'Source: central kitchen BOM system');

  if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/index.html 不存在，请先运行 npm run build。');
  }
  const distFiles = walk(path.join(ROOT, 'dist'));
  await uploadBranch(owner, 'gh-pages', distFiles, path.join(ROOT, 'dist'), 'Deploy: GitHub Pages static build');

  const pagesBody = { source: { branch: 'gh-pages', path: '/' } };
  try {
    await api(`/repos/${owner}/${REPO}/pages`, {
      method: 'POST',
      body: JSON.stringify(pagesBody),
    });
    console.log('GitHub Pages enabled.');
  } catch (error) {
    if (error.status === 409 || error.status === 422) {
      await api(`/repos/${owner}/${REPO}/pages`, {
        method: 'PUT',
        body: JSON.stringify(pagesBody),
      });
      console.log('GitHub Pages configuration updated.');
    } else {
      throw error;
    }
  }

  const expectedUrl = `https://${owner.toLowerCase()}.github.io/${REPO}/`;
  console.log(`\nExpected URL: ${expectedUrl}`);
  console.log('Polling GitHub Pages for availability (up to 3 minutes)...');
  let live = false;
  for (let attempt = 0; attempt < 36; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    try {
      const response = await fetch(`${expectedUrl}?v=${Date.now()}`, { redirect: 'follow' });
      const html = await response.text();
      if (response.ok && html.includes('每日酱料及腌制物料登记')) {
        live = true;
        console.log(`\n✅ LIVE: ${expectedUrl}`);
        break;
      }
      console.log(`  waiting... HTTP ${response.status}`);
    } catch (error) {
      console.log(`  waiting... ${error.message}`);
    }
  }
  if (!live) {
    console.warn('\nPages build is still pending. Check the repository Settings → Pages and try again.');
  }
  const pages = await api(`/repos/${owner}/${REPO}/pages`).catch(() => null);
  console.log(JSON.stringify({ url: pages?.html_url || expectedUrl, status: pages?.status, branch: 'gh-pages' }, null, 2));
}

main().catch((error) => {
  console.error('\nDeployment failed.');
  console.error(error.message);
  process.exit(1);
});
