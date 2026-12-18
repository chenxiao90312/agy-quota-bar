// statusline 主流程：payload JSON → 视图模型 → 补 git 分支和 transcript 累计 → 渲染。
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

import { buildView } from './model.mjs';
import { render } from './render.mjs';
import { transcriptCandidates } from './resolve-transcript.mjs';
import { accumulateTranscript } from './transcript.mjs';

// payload 的 vcs 只给 type 不给 branch，分支名自己问 git（回退链与 cc-quota-bar 相同）
function gitBranch(dir) {
  const devNull = process.platform === 'win32' ? 'nul' : '/dev/null';
  try {
    return execSync(
      `git symbolic-ref --short HEAD 2>${devNull} || git describe --tags --exact-match 2>${devNull} || git rev-parse --short HEAD 2>${devNull}`,
      { cwd: dir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 1000 },
    ).trim();
  } catch {
    return '';
  }
}

function listAppDirs(root) {
  return fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
}

// 会话累计 token：依次探测 transcript 的候选路径，取第一个带模型步的
function readSession(transcriptPath) {
  for (const candidate of transcriptCandidates(transcriptPath, listAppDirs)) {
    if (!fs.existsSync(candidate)) continue;
    const totals = accumulateTranscript(fs.readFileSync(candidate, 'utf8'));
    if (totals) return totals;
  }
  return null;
}

export function renderStatusline(rawJson) {
  let data = {};
  try {
    data = JSON.parse(rawJson);
  } catch {}
  const view = buildView(data, { user: os.userInfo().username, host: os.hostname() });
  if (!view.branch && view.vcsType === 'git' && view.dir) view.branch = gitBranch(view.dir) || null;
  return render(view, readSession(view.transcriptPath)).join('\n');
}
