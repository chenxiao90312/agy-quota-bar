// agy-quota-bar 的安装逻辑：把包复制到稳定目录、冒烟测试、写入 agy 的 statusLine 配置、生成下一步说明。
// 重复执行是安全的：部署是「先暂存、测试通过再换入」，配置只在内容有变化时才写，写之前先备份。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

export const PACKAGE_NAME = 'agy-quota-bar';
// 包里需要复制到稳定路径的文件
const COPY_ITEMS = ['bin', 'lib', 'package.json', 'README.md', 'LICENSE'];
// 新版本先拷到这里，冒烟测试过了再换进去；中断留下的残片下次运行会清掉
const STAGING_NAME = '.agy-quota-bar.staging';

// 冒烟测试用的样例 payload：取自一次真实会话，去掉了 transcript 和 git 信息，
// 所以 Session 应该退回 payload 的累计输出
const SAMPLE_PAYLOAD = JSON.stringify({
  cwd: '/tmp/project',
  workspace: { current_dir: '/tmp/project', project_dir: '/tmp/project' },
  product: 'antigravity',
  model: { id: 'Gemini 4 Neon (High)', display_name: 'Gemini 4 Neon (High)', effort: 'high' },
  version: '1.5.27',
  context_window: {
    total_input_tokens: 24006,
    total_output_tokens: 509,
    context_window_size: 1048576,
    used_percentage: 2.2893905639648438,
    remaining_percentage: 97.71060943635986,
    current_usage: { input_tokens: 17308, output_tokens: 509, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
  },
  quota: {
    '3p-5h': { remaining_fraction: 1 },
    '3p-weekly': { remaining_fraction: 1 },
    'gemini-5h': { remaining_fraction: 1, reset_time: '2026-12-09T12:19:20Z', reset_in_seconds: 17979 },
    'gemini-weekly': { remaining_fraction: 0.7681351, reset_time: '2026-12-13T06:02:43Z', reset_in_seconds: 340982 },
  },
  agent_state: 'working',
  cycle_mode: 'auto',
  terminal_width: 140,
});

export function isSupportedNode(version) {
  return Number.parseInt(version, 10) >= 18;
}

export function parseArgs(argv) {
  let stableDir = path.join(os.homedir(), '.local', 'share', PACKAGE_NAME);
  let stackWithDefault = false;
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i + 1];
    if (argv[i] === '--dir' && value && !value.startsWith('--')) {
      stableDir = path.resolve(value);
      i++;
    } else if (argv[i] === '--stack-with-default') {
      stackWithDefault = true;
    } else {
      throw new Error(`用法：npx ${PACKAGE_NAME} [--dir <目录>] [--stack-with-default]。不认识的参数：${argv[i]}`);
    }
  }
  return { stableDir, stackWithDefault };
}

// 目标目录已存在且非空时，只接受本包之前的安装目录，避免 --dir 写错时删掉别的东西
function assertSafeTarget(stableDir) {
  if (!fs.existsSync(stableDir)) return;
  if (!fs.statSync(stableDir).isDirectory()) throw new Error(`目标不是目录：${stableDir}`);
  if (fs.readdirSync(stableDir).length === 0) return;
  let installedName = null;
  try {
    installedName = JSON.parse(fs.readFileSync(path.join(stableDir, 'package.json'), 'utf8')).name;
  } catch {}
  if (installedName !== PACKAGE_NAME) {
    throw new Error(`目标目录不是空的，也不是 ${PACKAGE_NAME} 的安装目录：${stableDir}`);
  }
}

// 先写临时文件再 rename：读到的要么是完整的旧文件，要么是完整的新文件
function writeFileAtomic(dest, data, mode) {
  const tmp = `${dest}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(tmp, data);
    if (mode !== undefined) fs.chmodSync(tmp, mode);
    fs.renameSync(tmp, dest);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

// 可重入的部署：
//   1. 首次安装先落标记（package.json）。之后任何一步被打断，重跑都能通过 assertSafeTarget，把剩下的补齐
//   2. 新版本拷到暂存目录，在暂存副本上冒烟测试；不过就不换入，现有安装原样保留
//   3. 逐项换入。旧版本在换入之前一直在位，中途留下的暂存残片下次运行会清掉
export function installToStable(sourceRoot, stableDir) {
  if (path.resolve(sourceRoot) === path.resolve(stableDir)) return { copied: false };
  assertSafeTarget(stableDir);
  fs.mkdirSync(stableDir, { recursive: true });
  const marker = path.join(stableDir, 'package.json');
  const firstInstall = !fs.existsSync(marker);
  if (firstInstall) writeFileAtomic(marker, fs.readFileSync(path.join(sourceRoot, 'package.json')));

  const staging = path.join(stableDir, STAGING_NAME);
  fs.rmSync(staging, { recursive: true, force: true });
  for (const item of COPY_ITEMS) {
    if (!fs.existsSync(path.join(sourceRoot, item))) continue;
    fs.cpSync(path.join(sourceRoot, item), path.join(staging, item), { recursive: true });
  }
  const binDir = path.join(staging, 'bin');
  for (const file of fs.readdirSync(binDir)) fs.chmodSync(path.join(binDir, file), 0o755);

  const smoke = smokeTest(staging);
  if (!smoke.ok) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw new Error(`新版本冒烟测试没通过，没有换入，现有安装原样保留：${smoke.error}`);
  }

  for (const item of fs.readdirSync(staging)) {
    if (firstInstall && item === 'package.json') continue;
    fs.rmSync(path.join(stableDir, item), { recursive: true, force: true });
    fs.renameSync(path.join(staging, item), path.join(stableDir, item));
  }
  fs.rmSync(staging, { recursive: true, force: true });
  return { copied: true, smoke };
}

// 跑一次部署好的入口：应当以 0 退出并输出 3 行
export function smokeTest(stableDir) {
  try {
    const r = spawnSync(process.execPath, [path.join(stableDir, 'bin', 'statusline.mjs')], {
      input: SAMPLE_PAYLOAD,
      encoding: 'utf8',
      timeout: 15000,
    });
    if (r.status !== 0) {
      return { ok: false, lines: [], error: `退出码 ${r.status}：${(r.stdout + r.stderr).trim()}` };
    }
    const lines = r.stdout.trimEnd().split('\n');
    return { ok: lines.length === 3, lines, error: lines.length === 3 ? '' : `输出不是 3 行，而是 ${lines.length} 行` };
  } catch (e) {
    return { ok: false, lines: [], error: e.message };
  }
}

export function agySettingsPath(home = os.homedir()) {
  return path.join(home, '.gemini', 'antigravity-cli', 'settings.json');
}

// 同一秒内改了两次也不互相覆盖
function backupName(settingsPath, now) {
  const p = (n) => String(n).padStart(2, '0');
  const base = `${settingsPath}.bak-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}-${PACKAGE_NAME}`;
  let candidate = base;
  for (let n = 2; fs.existsSync(candidate); n++) candidate = `${base}.${n}`;
  return candidate;
}

// 把 statusLine 写进 agy 的配置。那个文件归 agy 所有、它自己也会改写，所以：
//   - 只增改 statusLine 这一项，其余的键和值原样保留
//   - 内容和现在一样时不写；要写就先备份原文件
//   - 格式跟着 agy 走（两格缩进、末尾没有换行），权限保持原样，没有原文件时是 600
// 没装 agy（没有配置目录）时跳过，不替它建目录。
export function configureAgy(stableDir, { stackWithDefault = false, home = os.homedir(), now = new Date() } = {}) {
  const settingsPath = agySettingsPath(home);
  if (!fs.existsSync(path.dirname(settingsPath))) {
    return { status: 'skipped', settingsPath, reason: `没找到 agy 的配置目录（${path.dirname(settingsPath)}），没有写配置` };
  }
  let raw = null;
  let settings = {};
  if (fs.existsSync(settingsPath)) {
    raw = fs.readFileSync(settingsPath, 'utf8');
    try {
      settings = JSON.parse(raw);
    } catch (e) {
      return { status: 'error', settingsPath, reason: `settings.json 不是合法的 JSON（${e.message}），没有改动` };
    }
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
      return { status: 'error', settingsPath, reason: 'settings.json 不是一个 JSON 对象，没有改动' };
    }
  }
  const command = `node "${path.join(stableDir, 'bin', 'statusline.mjs')}"`;
  const desired = { type: 'command', command };
  if (stackWithDefault) desired.stack_with_default = true;
  if (isDeepStrictEqual(settings.statusLine, desired)) {
    return { status: 'unchanged', settingsPath, command };
  }

  const replaced = settings.statusLine === undefined ? null : settings.statusLine;
  let backup = null;
  try {
    if (raw !== null) {
      backup = backupName(settingsPath, now);
      fs.writeFileSync(backup, raw, { mode: 0o600 });
    }
    settings.statusLine = desired;
    writeFileAtomic(settingsPath, JSON.stringify(settings, null, 2), raw !== null ? fs.statSync(settingsPath).mode & 0o777 : 0o600);
  } catch (e) {
    return { status: 'error', settingsPath, reason: `写入失败：${e.message}`, backup };
  }
  return { status: 'written', settingsPath, command, backup, replaced };
}

export function nextSteps(stableDir, { stackWithDefault = false, config } = {}) {
  const manual = `/statusline node "${path.join(stableDir, 'bin', 'statusline.mjs')}"`;
  const lines = [];
  if (config.status === 'written' || config.status === 'unchanged') {
    lines.push('新开一个 agy 会话就能看到 statusline。已经在运行的会话要重启才会读新配置。');
  } else if (config.status === 'skipped') {
    lines.push(`装好 agy、启动过一次之后再跑一次 npx ${PACKAGE_NAME} 就会写进去；或者在 agy 里手动执行：`, '', `    ${manual}`);
  } else {
    lines.push(`修好上面的问题之后再跑一次 npx ${PACKAGE_NAME}；或者在 agy 里手动执行：`, '', `    ${manual}`);
  }
  if (stackWithDefault) {
    lines.push('', '配置里带了 stack_with_default：agy 自己底部那一行留在 statusline 上方，agent-deck 靠它认状态。');
  } else {
    lines.push('', `用 agent-deck 管理 agy 会话的话要带上 stack_with_default：再跑一次 npx ${PACKAGE_NAME} --stack-with-default。`);
  }
  lines.push('', `卸载：在 agy 里执行 /statusline delete，再删除 ${stableDir}。升级：再跑一次 npx ${PACKAGE_NAME}。`);
  return lines.join('\n');
}
