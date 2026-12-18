import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { agySettingsPath, configureAgy, installToStable, isSupportedNode, nextSteps, parseArgs, smokeTest } from '../lib/setup.mjs';
import { stripAnsi } from './helpers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SETUP_BIN = path.join(ROOT, 'bin', 'setup.mjs');
const DEPLOYED = ['LICENSE', 'README.md', 'bin', 'lib', 'package.json'];
const STAGING = '.agy-quota-bar.staging';

const created = [];
const tmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
};
test.afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

// 造一个装过 agy 的 HOME：有配置目录，settings 是 settings.json 的初始内容，省略则还没有这个文件
function fakeHome(settings) {
  const home = tmp('agy-quota-bar-home-');
  const dir = path.join(home, '.gemini', 'antigravity-cli');
  fs.mkdirSync(dir, { recursive: true });
  if (settings !== undefined) fs.writeFileSync(path.join(dir, 'settings.json'), settings, { mode: 0o600 });
  return home;
}

const runSetup = (home, ...args) =>
  spawnSync(process.execPath, [SETUP_BIN, ...args], { encoding: 'utf8', env: { ...process.env, HOME: home } });

test('parseArgs：默认装到 ~/.local/share/agy-quota-bar，不带 stack_with_default；--dir 和 --stack-with-default 可以改，先后顺序不限', () => {
  assert.deepEqual(parseArgs([]), { stableDir: path.join(os.homedir(), '.local', 'share', 'agy-quota-bar'), stackWithDefault: false });
  assert.deepEqual(parseArgs(['--stack-with-default', '--dir', '/tmp/somewhere']), { stableDir: path.resolve('/tmp/somewhere'), stackWithDefault: true });
  assert.deepEqual(parseArgs(['--dir', '/tmp/somewhere', '--stack-with-default']), { stableDir: path.resolve('/tmp/somewhere'), stackWithDefault: true });
});

test('parseArgs：--dir 缺参数，或有不认识的参数，都报错', () => {
  assert.throws(() => parseArgs(['--dir']), /--dir/);
  assert.throws(() => parseArgs(['--force']), /--force/);
});

test('installToStable：把 bin、lib、package.json、README.md、LICENSE 复制到目标目录，不带 test 和 docs；冒烟测试的结果随部署返回', () => {
  const target = tmp('agy-quota-bar-setup-');
  const r = installToStable(ROOT, target);
  assert.equal(r.copied, true);
  assert.equal(r.smoke.ok, true, r.smoke.error);
  assert.equal(r.smoke.lines.length, 3);
  assert.deepEqual(fs.readdirSync(target).sort(), DEPLOYED);
  for (const item of ['bin/statusline.mjs', 'lib/statusline.mjs', 'package.json']) {
    assert.ok(fs.existsSync(path.join(target, item)), item);
  }
});

test('installToStable：升级时清掉旧的 bin 和 lib，目录里别的东西不动', () => {
  const target = tmp('agy-quota-bar-setup-');
  installToStable(ROOT, target);
  fs.writeFileSync(path.join(target, 'lib', 'old-module.mjs'), 'export {}');
  fs.writeFileSync(path.join(target, 'notes.txt'), 'keep me');
  installToStable(ROOT, target);
  assert.equal(fs.existsSync(path.join(target, 'lib', 'old-module.mjs')), false);
  assert.equal(fs.readFileSync(path.join(target, 'notes.txt'), 'utf8'), 'keep me');
  assert.equal(smokeTest(target).ok, true);
});

test('installToStable：目标目录里有别的东西时拒绝安装，原样保留', () => {
  const target = tmp('agy-quota-bar-setup-');
  fs.writeFileSync(path.join(target, 'important.txt'), 'data');
  assert.throws(() => installToStable(ROOT, target), /agy-quota-bar/);
  assert.deepEqual(fs.readdirSync(target), ['important.txt']);
  assert.equal(fs.readFileSync(path.join(target, 'important.txt'), 'utf8'), 'data');
});

test('installToStable：目标是个文件时拒绝', () => {
  const file = path.join(tmp('agy-quota-bar-setup-'), 'file');
  fs.writeFileSync(file, 'x');
  assert.throws(() => installToStable(ROOT, file), /不是目录/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'x');
});

test('installToStable：已经在部署目录里运行时不重复复制', () => {
  assert.deepEqual(installToStable(ROOT, ROOT), { copied: false });
});

test('installToStable：首次安装被打断后（只落了标记、留着半截暂存目录）重跑能装好', () => {
  const target = tmp('agy-quota-bar-setup-');
  fs.cpSync(path.join(ROOT, 'package.json'), path.join(target, 'package.json'));
  fs.mkdirSync(path.join(target, STAGING, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(target, STAGING, 'bin', 'statusline.mjs'), '半截');
  assert.equal(installToStable(ROOT, target).copied, true);
  assert.deepEqual(fs.readdirSync(target).sort(), DEPLOYED);
  assert.equal(smokeTest(target).ok, true);
});

test('installToStable：新版本冒烟测试不过时不换入，现有安装原样保留，也不留暂存残片', () => {
  const target = tmp('agy-quota-bar-setup-');
  installToStable(ROOT, target);
  const good = fs.readFileSync(path.join(target, 'bin', 'statusline.mjs'), 'utf8');
  // 造一个坏掉的“新版本”：标记是本包，入口一启动就退出
  const bad = tmp('agy-quota-bar-bad-');
  fs.cpSync(path.join(ROOT, 'package.json'), path.join(bad, 'package.json'));
  fs.mkdirSync(path.join(bad, 'bin'));
  fs.writeFileSync(path.join(bad, 'bin', 'statusline.mjs'), 'process.exit(1)');
  fs.mkdirSync(path.join(bad, 'lib'));
  assert.throws(() => installToStable(bad, target), /冒烟测试没通过/);
  assert.equal(fs.readFileSync(path.join(target, 'bin', 'statusline.mjs'), 'utf8'), good);
  assert.deepEqual(fs.readdirSync(target).sort(), DEPLOYED);
  assert.equal(smokeTest(target).ok, true);
});

test('smokeTest：部署后的入口能跑出 3 行', () => {
  const target = tmp('agy-quota-bar-setup-');
  installToStable(ROOT, target);
  const r = smokeTest(target);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.lines.length, 3);
  const lines = r.lines.map(stripAnsi);
  assert.match(lines[1], /^Model: Gemini 4 Neon \(High\)/);
  assert.match(lines[2], /Session: out:509$/);
});

test('configureAgy：往已有的 settings.json 里写 statusLine，其它键原样保留，格式和权限跟着 agy 走，原文件先备份', () => {
  const original = '{\n  "trustedWorkspaces": [\n    "/tmp/project"\n  ]\n}\n';
  const home = fakeHome(original);
  const file = agySettingsPath(home);
  const r = configureAgy('/stable/dir', { home });
  assert.equal(r.status, 'written');
  // agy 自己落盘的格式：两格缩进、末尾没有换行
  assert.equal(
    fs.readFileSync(file, 'utf8'),
    '{\n  "trustedWorkspaces": [\n    "/tmp/project"\n  ],\n  "statusLine": {\n    "type": "command",\n    "command": "node \\"/stable/dir/bin/statusline.mjs\\""\n  }\n}',
  );
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(r.backup, 'utf8'), original);
  assert.equal(fs.statSync(r.backup).mode & 0o777, 0o600);
  // 没有留下临时文件
  assert.deepEqual(fs.readdirSync(path.dirname(file)).sort(), ['settings.json', path.basename(r.backup)]);
});

test('configureAgy：重复执行不重写文件，也不新增备份', () => {
  const home = fakeHome('{\n  "trustedWorkspaces": []\n}');
  const file = agySettingsPath(home);
  configureAgy('/stable/dir', { home });
  const before = fs.readFileSync(file);
  const listing = fs.readdirSync(path.dirname(file)).sort();
  const again = configureAgy('/stable/dir', { home });
  assert.equal(again.status, 'unchanged');
  assert.ok(fs.readFileSync(file).equals(before));
  assert.deepEqual(fs.readdirSync(path.dirname(file)).sort(), listing);
});

test('configureAgy：settings.json 还不存在时新建，权限 600', () => {
  const home = fakeHome();
  const file = agySettingsPath(home);
  const r = configureAgy('/stable/dir', { home });
  assert.equal(r.status, 'written');
  assert.equal(r.backup, null);
  assert.equal(
    fs.readFileSync(file, 'utf8'),
    '{\n  "statusLine": {\n    "type": "command",\n    "command": "node \\"/stable/dir/bin/statusline.mjs\\""\n  }\n}',
  );
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('configureAgy：原来配的是别的 statusLine 时替换掉，并把它报出来', () => {
  const old = '{\n  "statusLine": {\n    "type": "command",\n    "command": "node \\"/other/statusline.mjs\\"",\n    "padding": 1\n  },\n  "trustedWorkspaces": []\n}';
  const home = fakeHome(old);
  const r = configureAgy('/stable/dir', { home });
  assert.equal(r.status, 'written');
  assert.deepEqual(r.replaced, { type: 'command', command: 'node "/other/statusline.mjs"', padding: 1 });
  assert.equal(fs.readFileSync(r.backup, 'utf8'), old);
  // 已有的键留在原来的位置
  assert.ok(fs.readFileSync(agySettingsPath(home), 'utf8').startsWith('{\n  "statusLine"'));
});

test('configureAgy：--stack-with-default 写进 statusLine；开关变了就更新，每次改动前都有备份', () => {
  const home = fakeHome('{}');
  const file = agySettingsPath(home);
  configureAgy('/stable/dir', { home });
  const stacked = configureAgy('/stable/dir', { home, stackWithDefault: true });
  assert.equal(stacked.status, 'written');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).statusLine.stack_with_default, true);
  const unstacked = configureAgy('/stable/dir', { home });
  assert.equal(unstacked.status, 'written');
  assert.equal('stack_with_default' in JSON.parse(fs.readFileSync(file, 'utf8')).statusLine, false);
  // 三次改动（首次写入、加上、去掉）各留一份备份，同一秒内也不互相覆盖
  assert.equal(fs.readdirSync(path.dirname(file)).filter((f) => f.startsWith('settings.json.bak-')).length, 3);
});

test('configureAgy：没装 agy（没有配置目录）时跳过，什么都不创建', () => {
  const home = tmp('agy-quota-bar-home-');
  const r = configureAgy('/stable/dir', { home });
  assert.equal(r.status, 'skipped');
  assert.match(r.reason, /\.gemini\/antigravity-cli/);
  assert.equal(fs.existsSync(path.join(home, '.gemini')), false);
});

test('configureAgy：settings.json 不是合法 JSON 时不改动', () => {
  const home = fakeHome('{ 坏掉的');
  const file = agySettingsPath(home);
  const r = configureAgy('/stable/dir', { home });
  assert.equal(r.status, 'error');
  assert.match(r.reason, /JSON/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ 坏掉的');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['settings.json']);
});

test('nextSteps：写好配置后提示新开会话；没找到 agy 时给出手动命令；提醒 agent-deck 用户带 stack_with_default', () => {
  const done = nextSteps('/stable/dir', { config: { status: 'written' } });
  assert.match(done, /新开一个 agy 会话/);
  assert.match(done, /--stack-with-default/);
  const skipped = nextSteps('/stable/dir', { config: { status: 'skipped' } });
  assert.match(skipped, /再跑一次 npx agy-quota-bar/);
  assert.ok(skipped.includes('/statusline node "/stable/dir/bin/statusline.mjs"'));
  const stacked = nextSteps('/stable/dir', { stackWithDefault: true, config: { status: 'unchanged' } });
  assert.match(stacked, /带了 stack_with_default/);
  assert.doesNotMatch(stacked, /--stack-with-default/);
});

test('isSupportedNode：18 起可用', () => {
  assert.equal(isSupportedNode('18.0.0'), true);
  assert.equal(isSupportedNode('24.16.0'), true);
  assert.equal(isSupportedNode('16.20.2'), false);
});

test('入口：node bin/setup.mjs --dir <目录> 部署成功、退出码 0；没装 agy 时不创建它的配置目录', () => {
  const home = tmp('agy-quota-bar-home-');
  const stable = path.join(home, 'stable');
  const r = runSetup(home, '--dir', stable);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes('已部署到'), r.stdout);
  assert.ok(r.stdout.includes('没找到 agy 的配置目录'), r.stdout);
  assert.ok(r.stdout.includes(`/statusline node "${stable}/bin/statusline.mjs"`), r.stdout);
  assert.ok(fs.existsSync(path.join(stable, 'bin', 'statusline.mjs')));
  assert.equal(fs.existsSync(path.join(home, '.gemini')), false);
});

test('入口：把 statusLine 写进 agy 配置，其它键保留；重复执行退出码 0 并提示没有改动', () => {
  const home = fakeHome('{\n  "trustedWorkspaces": [\n    "/tmp/project"\n  ]\n}');
  const stable = path.join(home, 'stable');
  const first = runSetup(home, '--dir', stable);
  assert.equal(first.status, 0, first.stderr);
  assert.ok(first.stdout.includes('已写入 agy 配置'), first.stdout);
  const settings = JSON.parse(fs.readFileSync(agySettingsPath(home), 'utf8'));
  assert.deepEqual(settings.trustedWorkspaces, ['/tmp/project']);
  assert.equal(settings.statusLine.command, `node "${stable}/bin/statusline.mjs"`);
  const second = runSetup(home, '--dir', stable);
  assert.equal(second.status, 0, second.stderr);
  assert.ok(second.stdout.includes('没有改动'), second.stdout);
});

test('入口：--stack-with-default 把 stack_with_default: true 写进配置', () => {
  const home = fakeHome('{}');
  const stable = path.join(home, 'stable');
  const r = runSetup(home, '--dir', stable, '--stack-with-default');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(fs.readFileSync(agySettingsPath(home), 'utf8')).statusLine.stack_with_default, true);
});

test('入口：agy 配置写不进去时退出码 1，部署保留，并给出手动命令', () => {
  const home = fakeHome('{ 坏掉的');
  const stable = path.join(home, 'stable');
  const r = runSetup(home, '--dir', stable);
  assert.equal(r.status, 1);
  assert.ok(r.stdout.includes('已部署到'), r.stdout);
  assert.ok(r.stdout.includes('没有写成功'), r.stdout);
  assert.ok(r.stdout.includes(`/statusline node "${stable}/bin/statusline.mjs"`), r.stdout);
  assert.equal(fs.readFileSync(agySettingsPath(home), 'utf8'), '{ 坏掉的');
});

test('入口：参数不对时退出码 1 并说明原因', () => {
  const r = spawnSync(process.execPath, [SETUP_BIN, '--dir'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--dir/);
});
