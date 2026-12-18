#!/usr/bin/env node
// agy-quota-bar setup（npx 入口）：部署到稳定目录、冒烟测试、写入 agy 的 statusLine 配置、打印下一步。
// 重复执行是安全的：部署是「先暂存、测试通过再换入」，配置只在内容有变化时才写，写之前先备份。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { configureAgy, installToStable, isSupportedNode, nextSteps, parseArgs, smokeTest } from '../lib/setup.mjs';

function main() {
  if (!isSupportedNode(process.versions.node)) {
    throw new Error(`需要 Node >= 18（当前 ${process.version}）。建议用 nvm / Volta 升级。`);
  }
  const { stableDir, stackWithDefault } = parseArgs(process.argv.slice(2));
  // npx 通过符号链接调用，要取真实路径才能找到包的根目录
  const sourceRoot = path.dirname(path.dirname(fs.realpathSync(fileURLToPath(import.meta.url))));
  const { copied, smoke } = installToStable(sourceRoot, stableDir);
  const result = copied ? smoke : smokeTest(stableDir);

  console.log(copied ? `✓ 已部署到 ${stableDir}` : `· 已经在部署目录里运行（${stableDir}），跳过复制`);
  if (result.ok) {
    console.log('✓ 冒烟测试通过：');
    for (const line of result.lines) console.log(`    ${line}`);
  } else {
    console.log(`✗ 冒烟测试失败：${result.error}`);
  }

  // 冒烟测试没过就不写配置：agy 调用一个跑不起来的命令，连续失败会把自定义 statusline 自动禁用
  const config = result.ok
    ? configureAgy(stableDir, { stackWithDefault })
    : { status: 'error', reason: '冒烟测试没通过，没有写配置' };
  if (config.status === 'written') {
    console.log(`✓ 已写入 agy 配置：${config.settingsPath}`);
    if (config.backup) console.log(`    原文件备份：${config.backup}`);
    if (config.replaced) console.log(`    替换了原有的 statusLine：${config.replaced.command ?? JSON.stringify(config.replaced)}`);
  } else if (config.status === 'unchanged') {
    console.log('· agy 配置已经指向这里，没有改动');
  } else if (config.status === 'skipped') {
    console.log(`· ${config.reason}`);
  } else {
    console.log(`✗ agy 配置没有写成功：${config.reason}`);
  }

  console.log('');
  console.log(nextSteps(stableDir, { stackWithDefault, config }));
  if (!result.ok || config.status === 'error') process.exitCode = 1;
}

try {
  main();
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exit(1);
}
