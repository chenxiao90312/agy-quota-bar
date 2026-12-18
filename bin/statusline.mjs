#!/usr/bin/env node
// agy-statusline：由 Antigravity CLI 通过 settings.json 的 statusLine.command 调用，
// 从 stdin 读 StatusLineData JSON，向 stdout 输出 statusline。
import { renderStatusline } from '../lib/statusline.mjs';

const STDIN_TIMEOUT_MS = 800;

async function readStdin() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  const ended = new Promise((resolve) => {
    process.stdin.on('data', (chunk) => { raw += chunk; });
    process.stdin.on('end', resolve);
    process.stdin.on('error', resolve);
    // stdin 迟迟不关闭时也要出结果，不能让 statusline 一直空着
    setTimeout(resolve, STDIN_TIMEOUT_MS).unref();
  });
  await ended;
  return raw;
}

async function main() {
  const raw = await readStdin();
  try {
    const out = await renderStatusline(raw);
    // stdin 可能还开着，事件循环不会自然退出，写完后显式退出
    process.stdout.write(`${out}\n`, () => process.exit(0));
  } catch (e) {
    // 非零退出会让 agy 记一次失败并显示错误提示，连续失败后自动退回内置 statusline
    console.log(`statusline error: ${e.message}`);
    process.exit(1);
  }
}

main();
