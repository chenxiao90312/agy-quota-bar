import test from 'node:test';
import assert from 'node:assert/strict';

import { C, displayWidth } from '../lib/format.mjs';
import { render } from '../lib/render.mjs';
import { stripAnsi } from './helpers.mjs';

const baseView = {
  user: 'demo',
  host: 'mac.local',
  dir: '/Users/demo/Jemin/desk',
  model: 'Gemini 4 Neon (High)',
  vcsType: 'git',
  branch: 'main',
  ctx: { tokens: 323441, pct: 30 },
  usage: [
    { label: '5h', used: 4, resetInSeconds: 17692 },
    { label: '7d', used: 21, resetInSeconds: 404527 },
  ],
  payloadOutput: 61831,
  transcriptPath: null,
  conversationId: 'c1',
  width: 120,
};

// transcript 累加结果：prompt = 646086，命中率 96%，总计 647628
const SESSION = { uncached: 22849, cacheRead: 623237, output: 1542 };

test('render：宽终端下是 cc-quota-bar 同款 3 行', () => {
  const lines = render(baseView, SESSION).map(stripAnsi);
  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'demo@mac.local /Users/demo/Jemin/desk (main)');
  assert.equal(lines[1], 'Model: Gemini 4 Neon (High) | Usage: 5h ░░░░░░░░   4% 4.9h  7d █░░░░░░░  21% 4.7d');
  // 左栏补齐到 Model 行的 27 列（Ctx 栏 14 列 → 补 13 空），再空一格接分隔符
  assert.equal(lines[2], 'Ctx: 323k(30%)' + ' '.repeat(14) + '| Session: 647k in:623k/646k(96%) out:1k');
});

test('render：窄终端放不下时右栏换成紧凑形式，仍是 3 行', () => {
  const lines = render({ ...baseView, width: 60 }, SESSION).map(stripAnsi);
  assert.deepEqual(lines, [
    'demo@mac.local /Users/demo/Jemin/desk (main)',
    'Model: Gemini 4 Neon (High) | Usage: 5h ░░░░░░░░   4% 4.9h',
    // 左栏同样补齐到 Model 行的 27 列，`|` 与第 2 行对齐
    'Ctx: 323k(30%)' + ' '.repeat(14) + '| Session: out:1k',
  ]);
});

test('render：更窄时紧凑的右栏也放不下，就只留左栏', () => {
  const lines = render({ ...baseView, width: 50 }, SESSION).map(stripAnsi);
  assert.deepEqual(lines, [
    'demo@mac.local /Users/demo/Jemin/desk (main)',
    'Model: Gemini 4 Neon (High)',
    'Ctx: 323k(30%)' + ' '.repeat(14) + '| Session: out:1k',
  ]);
});

test('render：窄到左栏也放不下时截断并加省略号', () => {
  const lines = render({ ...baseView, width: 20 }, SESSION).map(stripAnsi);
  assert.deepEqual(lines, ['demo@mac.local … (m…', 'Model: Gemini 4 Neo…', 'Ctx: 323k(30%)']);
});

test('render：任何宽度都是 3 行，每行不超宽', () => {
  for (const width of [120, 80, 79, 60, 50, 40, 30, 20, 12, 8, 5, 3, 2, 1]) {
    const lines = render({ ...baseView, width }, SESSION);
    assert.equal(lines.length, 3, `width ${width}`);
    for (const line of lines) {
      assert.ok(displayWidth(line) <= width, `width ${width} 行超宽: ${JSON.stringify(stripAnsi(line))}`);
    }
  }
});

test('render：截断不切坏颜色转义，截断处用 reset 收尾', () => {
  const lines = render({ ...baseView, width: 20 }, SESSION);
  assert.ok(lines[0].startsWith(`${C.green}demo@mac.local`));
  assert.ok(lines[0].endsWith(`…${C.reset}`));
  for (const line of lines) {
    assert.equal(stripAnsi(line).includes('\x1b'), false, `残留不完整的转义: ${JSON.stringify(line)}`);
    assert.equal(/\x1b\[[0-9;]*$/.test(line), false, `结尾是半个转义: ${JSON.stringify(line)}`);
  }
});

test('render：窄宽度下中文路径和分支名也不超宽', () => {
  const view = { ...baseView, dir: '/Users/demo/vibeCoding/中文目录', branch: '功能开发' };
  for (const width of [30, 24, 16, 10, 4]) {
    const lines = render({ ...view, width }, SESSION);
    assert.equal(lines.length, 3, `width ${width}`);
    for (const line of lines) {
      assert.ok(displayWidth(line) <= width, `width ${width} 行超宽: ${JSON.stringify(stripAnsi(line))}`);
    }
  }
});

test('render：宽度未知时不限制，与宽终端输出相同', () => {
  const wide = render({ ...baseView, width: 120 }, SESSION);
  assert.deepEqual(render({ ...baseView, width: null }, SESSION), wide);
  assert.deepEqual(render({ ...baseView, width: undefined }, SESSION), wide);
});

test('render：行 1 放不下时从左裁掉路径的前几段，分支名保留', () => {
  const view = { ...baseView, dir: '/Users/demo/vibeCoding/claudeCode/vehicle-android-demo/src/main', width: 80 };
  const [header] = render(view, SESSION).map(stripAnsi);
  assert.equal(header, 'demo@mac.local …/demo/vibeCoding/claudeCode/vehicle-android-demo/src/main (main)');
});

test('render：行 1 是否放得下按显示宽度算，CJK 路径同样会触发裁剪', () => {
  // 路径 31 列（其中中文目录 8 列）、分支段 11 列、头 13 列，合计 56 列 > 54 列终端 → 裁掉 "/Users"
  const view = { ...baseView, dir: '/Users/demo/vibeCoding/中文目录', branch: '功能开发', width: 54 };
  const [header] = render(view, SESSION).map(stripAnsi);
  assert.equal(header, 'demo@mac.local …/demo/vibeCoding/中文目录 (功能开发)');
});

test('render：额度与 transcript 都拿不到时对应栏显示 --', () => {
  const lines = render({ ...baseView, usage: null, payloadOutput: 0 }, null).map(stripAnsi);
  assert.equal(lines[1], 'Model: Gemini 4 Neon (High) | Usage: --');
  assert.equal(lines[2], 'Ctx: 323k(30%)' + ' '.repeat(14) + '| Session: --');
});

test('render：transcript 不可用时 Session 退回 payload 的累计输出', () => {
  const lines = render(baseView, null).map(stripAnsi);
  assert.equal(lines[2], 'Ctx: 323k(30%)' + ' '.repeat(14) + '| Session: out:61k');
});

test('render：上下文窗口大小未知时百分比显示 --', () => {
  const lines = render({ ...baseView, ctx: { tokens: 0, pct: null } }, null).map(stripAnsi);
  // 'Ctx: 0(--%)' 11 列 → 补 16 空
  assert.equal(lines[2], 'Ctx: 0(--%)' + ' '.repeat(17) + '| Session: out:61k');
});

test('render：没有目录信息时行 1 只有 user@host', () => {
  const lines = render({ ...baseView, dir: '', branch: null }, null).map(stripAnsi);
  assert.equal(lines[0], 'demo@mac.local');
});

test('render：输出带 ANSI 颜色（user@host 绿、路径黄、分支青、模型蓝）', () => {
  const lines = render(baseView, SESSION);
  assert.ok(lines[0].startsWith(`${C.green}demo@mac.local`));
  assert.ok(lines[0].includes(`${C.yellow}/Users/demo/Jemin/desk`));
  assert.ok(lines[0].includes(`${C.cyan}(main)`));
  assert.ok(lines[1].includes(`${C.blue}Gemini 4 Neon (High)`));
});
