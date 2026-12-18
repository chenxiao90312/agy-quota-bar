import test from 'node:test';
import assert from 'node:assert/strict';

import { C, fmtTokens, formatDuration, renderBar, displayWidth, truncateWidth } from '../lib/format.mjs';
import { stripAnsi } from './helpers.mjs';

test('fmtTokens：缩写规则与 cc-quota-bar 一致（1k 截断、1M 保留一位）', () => {
  assert.equal(fmtTokens(0), '0');
  assert.equal(fmtTokens(999), '999');
  assert.equal(fmtTokens(1000), '1k');
  assert.equal(fmtTokens(61831), '61k');
  assert.equal(fmtTokens(999_999), '999k');
  assert.equal(fmtTokens(1_000_000), '1.0M');
  assert.equal(fmtTokens(9_399_082), '9.4M');
});

test('formatDuration：剩余秒数 → 重置倒计时，阈值与 cc-quota-bar 一致', () => {
  assert.equal(formatDuration(0), 'now');
  assert.equal(formatDuration(-5), 'now');
  assert.equal(formatDuration(59), '0m');
  assert.equal(formatDuration(3599), '59m');
  assert.equal(formatDuration(3600), '1.0h');
  assert.equal(formatDuration(17692), '4.9h');
  assert.equal(formatDuration(86400), '1.0d');
  assert.equal(formatDuration(404527), '4.7d');
  assert.equal(formatDuration(9 * 86400), '9.0d');
  assert.equal(formatDuration(10 * 86400), '10d');
  assert.equal(formatDuration(12 * 86400), '12d');
  assert.equal(formatDuration(undefined), '');
  assert.equal(formatDuration(NaN), '');
});

test('renderBar：8 格进度条 + 3 位百分比', () => {
  assert.equal(stripAnsi(renderBar(0)), '░░░░░░░░   0%');
  assert.equal(stripAnsi(renderBar(23)), '█░░░░░░░  23%');
  assert.equal(stripAnsi(renderBar(88)), '███████░  88%');
  assert.equal(stripAnsi(renderBar(100)), '████████ 100%');
});

test('renderBar：已用 60% 起转黄、80% 起转红', () => {
  assert.ok(renderBar(59).includes(C.green));
  assert.ok(renderBar(60).includes(C.yellow));
  assert.ok(!renderBar(60).includes(C.green));
  assert.ok(renderBar(80).includes(C.red));
});

test('displayWidth：CJK / 全角字符按 2 列计', () => {
  assert.equal(displayWidth('abc'), 3);
  assert.equal(displayWidth('中文'), 4);
  assert.equal(displayWidth('ｆｕｌｌ'), 8);
  assert.equal(displayWidth('项目-x'), 6);
});

test('displayWidth：ANSI 颜色转义不占列', () => {
  assert.equal(displayWidth(`\x1b[32m中文\x1b[0m-x`), 6);
});

test('truncateWidth：放得下时原样返回，放不下时按显示宽度截断加省略号', () => {
  assert.equal(truncateWidth('abc', 5), 'abc');
  assert.equal(truncateWidth('abc', 3), 'abc');
  assert.equal(truncateWidth('abcdefghij', 5), 'abcd…');
  assert.equal(truncateWidth('abc', 2), 'a…');
  assert.equal(truncateWidth('abc', 1), '…');
  assert.equal(truncateWidth('abc', 0), '');
  assert.equal(truncateWidth('abc', Infinity), 'abc');
});

test('truncateWidth：CJK 按显示宽度截断，不把宽字符切成半个', () => {
  assert.equal(truncateWidth('中文', 4), '中文');
  assert.equal(truncateWidth('中文目录abc', 5), '中文…');
  assert.equal(truncateWidth('中文', 3), '中…');
});

test('truncateWidth：颜色转义不占列、原样保留，截断处补 reset', () => {
  assert.equal(truncateWidth(`\x1b[32m中文目录\x1b[0m-x`, 5), `\x1b[32m中文…${C.reset}`);
  // 截断点之前颜色已经闭合，多补一个 reset 不影响显示
  assert.equal(truncateWidth(`\x1b[33mabc\x1b[0mdef`, 5), `\x1b[33mabc\x1b[0md…${C.reset}`);
});
