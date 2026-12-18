import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderStatusline } from '../lib/statusline.mjs';
import { displayWidth } from '../lib/format.mjs';
import { fixturePath, loadFixture, stripAnsi } from './helpers.mjs';

const BIN = fileURLToPath(new URL('../bin/statusline.mjs', import.meta.url));
const sampleTranscript = fs.readFileSync(fixturePath('transcript-sample.jsonl'), 'utf8');
const LOGS = '.system_generated/logs/transcript.jsonl';

const me = () => `${os.userInfo().username}@${os.hostname()}`;

const created = [];
const track = (dir) => (created.push(dir), dir);
test.afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

// 临时 "home"：只建 CLI 的应用目录；payload 给的却是桌面版的路径（与真实 agy 一致）
function makeHome(transcript) {
  const home = track(fs.mkdtempSync(path.join(os.tmpdir(), 'agy-statusline-home-')));
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true });
  if (transcript !== null) {
    const file = path.join(home, '.gemini', 'antigravity-cli', 'brain', 'c1', LOGS);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, transcript);
  }
  return home;
}

function payloadPath(home, conversationId = 'c1') {
  return path.join(home, '.gemini', 'antigravity', 'brain', conversationId, LOGS);
}

function makeDir() {
  return track(fs.mkdtempSync(path.join(os.tmpdir(), 'agy-statusline-ws-')));
}

function makeGitRepo() {
  const dir = makeDir();
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/feature/demo'], { cwd: dir });
  return dir;
}

function payloadIn(dir, home, base = loadFixture('statusline-idle.json'), conversationId = 'c1') {
  return JSON.stringify({
    ...base,
    cwd: dir,
    workspace: { current_dir: dir, project_dir: dir },
    transcript_path: payloadPath(home, conversationId),
  });
}

test('renderStatusline：payload → git 分支 → 兄弟目录里的 transcript → 渲染', () => {
  const home = makeHome(sampleTranscript);
  const repo = makeGitRepo();
  const lines = renderStatusline(payloadIn(repo, home)).split('\n').map(stripAnsi);
  assert.equal(lines.length, 3);
  assert.equal(lines[0], `${me()} ${repo} (feature/demo)`);
  assert.equal(lines[1], 'Model: Gemini 4 Neon (High) | Usage: 5h ░░░░░░░░   4% 4.9h  7d █░░░░░░░  21% 4.7d');
  assert.equal(lines[2], 'Ctx: 323k(30%)' + ' '.repeat(14) + '| Session: 647k in:623k/646k(96%) out:1k');
});

test('renderStatusline：payload 给的 transcript 路径本身存在时直接使用', () => {
  const home = makeHome(null);
  const file = payloadPath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, sampleTranscript);
  const lines = renderStatusline(payloadIn(makeDir(), home)).split('\n').map(stripAnsi);
  assert.match(lines[2], /Session: 647k in:623k\/646k\(96%\) out:1k$/);
});

test('renderStatusline：非 git 目录不显示分支，transcript 缺失时 Session 用 payload 兜底', () => {
  const plain = makeDir();
  const lines = renderStatusline(payloadIn(plain, makeHome(null))).split('\n').map(stripAnsi);
  assert.equal(lines[0], `${me()} ${plain}`);
  assert.match(lines[2], /Session: out:61k$/);
});

test('renderStatusline：新会话的 transcript 还没有模型步时 Session 用 payload 兜底', () => {
  const home = makeHome(`${sampleTranscript.split('\n')[0]}\n`);
  const payload = payloadIn(makeDir(), home, loadFixture('statusline-working.json'));
  const lines = renderStatusline(payload).split('\n').map(stripAnsi);
  assert.match(lines[2], /Session: out:509$/);
});

test('renderStatusline：payload 不是 JSON 时渲染默认视图而不是抛错', () => {
  const lines = renderStatusline('not json').split('\n').map(stripAnsi);
  // 左栏按 "Model: unknown" 的 14 列对齐
  assert.deepEqual(lines, [me(), 'Model: unknown | Usage: --', `Ctx: 0(--%)${' '.repeat(4)}| Session: --`]);
});

test('入口：从 stdin 读 payload，输出 3 行、退出码 0、stderr 为空', () => {
  const r = spawnSync(process.execPath, [BIN], { input: fs.readFileSync(fixturePath('statusline-idle.json'), 'utf8'), encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  const lines = r.stdout.trimEnd().split('\n').map(stripAnsi);
  assert.equal(lines.length, 3);
  assert.equal(lines[0], `${me()} /Users/demo/Jemin/desk`);
  assert.equal(lines[1], 'Model: Gemini 4 Neon (High) | Usage: 5h ░░░░░░░░   4% 4.9h  7d █░░░░░░░  21% 4.7d');
  assert.match(lines[2], /Session: out:61k$/);
});

test('入口：stdin 不是 JSON 时输出兜底 3 行', () => {
  const r = spawnSync(process.execPath, [BIN], { input: 'garbage', encoding: 'utf8' });
  assert.equal(r.status, 0);
  const lines = r.stdout.trimEnd().split('\n').map(stripAnsi);
  assert.equal(lines.length, 3);
  assert.equal(lines[0], me());
});

test('入口：stdin 迟迟不关闭时也会超时输出并正常退出', async () => {
  const child = spawn(process.execPath, [BIN], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  // 既不写内容也不关闭 stdin
  const timer = setTimeout(() => child.kill(), 5000);
  const code = await new Promise((resolve) => child.on('exit', (exitCode) => resolve(exitCode)));
  clearTimeout(timer);
  assert.equal(code, 0);
  assert.equal(stdout.trimEnd().split('\n').length, 3);
});

test('入口：窄终端的 payload 也是 3 行，每行不超宽', () => {
  const payload = { ...loadFixture('statusline-idle.json'), terminal_width: 40 };
  const r = spawnSync(process.execPath, [BIN], { input: JSON.stringify(payload), encoding: 'utf8' });
  assert.equal(r.status, 0);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 3);
  for (const line of lines) {
    assert.ok(displayWidth(line) <= 40, `行超宽: ${JSON.stringify(stripAnsi(line))}`);
  }
});
