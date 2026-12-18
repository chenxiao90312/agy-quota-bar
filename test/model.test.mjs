import test from 'node:test';
import assert from 'node:assert/strict';

import { buildView } from '../lib/model.mjs';
import { loadFixture } from './helpers.mjs';

test('buildView：Gemini 模型取 gemini 组额度，已用 = 1 - remaining', () => {
  const v = buildView(loadFixture('statusline-idle.json'));
  assert.equal(v.model, 'Gemini 4 Neon (High)');
  assert.deepEqual(v.usage, [
    { label: '5h', used: 4, resetInSeconds: 17692 },
    { label: '7d', used: 21, resetInSeconds: 404527 },
  ]);
});

test('buildView：Claude 模型取 3p 组额度（按模型 id 或显示名识别）', () => {
  const base = loadFixture('statusline-idle.json');
  const byId = buildView({ ...base, model: { id: 'claude-sonnet-5-5-high', display_name: 'x' } });
  const byName = buildView({ ...base, model: { id: 'auto', display_name: 'Claude Opus 5.5 (High)' } });
  for (const v of [byId, byName]) {
    assert.deepEqual(v.usage, [
      { label: '5h', used: 0, resetInSeconds: null },
      { label: '7d', used: 0, resetInSeconds: null },
    ]);
  }
});

test('buildView：用量不足 1% 的桶仍带重置倒计时', () => {
  const v = buildView(loadFixture('statusline-working.json'));
  assert.deepEqual(v.usage, [
    { label: '5h', used: 0, resetInSeconds: 17979 },
    { label: '7d', used: 23, resetInSeconds: 340982 },
  ]);
});

test('buildView：额度尚未加载（quota 缺失）时 usage 为 null', () => {
  assert.equal(buildView(loadFixture('statusline-startup.json')).usage, null);
});

test('buildView：remaining_fraction 缺失视为额度耗尽（omitempty 表示 0）', () => {
  const base = loadFixture('statusline-idle.json');
  const v = buildView({
    ...base,
    quota: { 'gemini-5h': {}, 'gemini-weekly': { remaining_fraction: 0.5 } },
  });
  assert.deepEqual(v.usage, [
    { label: '5h', used: 100, resetInSeconds: null },
    { label: '7d', used: 50, resetInSeconds: null },
  ]);
});

test('buildView：disabled 的桶不展示', () => {
  const base = loadFixture('statusline-idle.json');
  const v = buildView({ ...base, quota: { ...base.quota, 'gemini-weekly': { disabled: true } } });
  assert.deepEqual(v.usage.map((b) => b.label), ['5h']);
});

test('buildView：没有 reset_in_seconds 时用 reset_time 推算倒计时', () => {
  const base = loadFixture('statusline-idle.json');
  const v = buildView(
    { ...base, quota: { 'gemini-5h': { remaining_fraction: 0.5, reset_time: '2026-12-08T15:00:00Z' } } },
    { now: Date.parse('2026-12-08T14:00:00Z') },
  );
  assert.equal(v.usage[0].resetInSeconds, 3600);
});

test('buildView：Ctx 取 payload 的上下文占用（total_input_tokens / used_percentage）', () => {
  assert.deepEqual(buildView(loadFixture('statusline-idle.json')).ctx, { tokens: 323441, pct: 30 });
  assert.deepEqual(buildView(loadFixture('statusline-working.json')).ctx, { tokens: 24006, pct: 2 });
  // 1.6.0 的样本：百分比照用 agy 给的数
  assert.deepEqual(buildView(loadFixture('statusline-1610-idle.json')).ctx, { tokens: 346871, pct: 67 });
});

test('buildView：agy 1.6.0 的 payload（Gemini 组两桶都有用量，3p 组的桶不显示）', () => {
  const v = buildView(loadFixture('statusline-1610-idle.json'));
  assert.equal(v.model, 'Gemini 4 Neon (High)');
  assert.deepEqual(v.usage, [
    { label: '5h', used: 1, resetInSeconds: 8107 },
    { label: '7d', used: 57, resetInSeconds: 233768 },
  ]);
  assert.equal(v.payloadOutput, 70545);
  assert.equal(v.width, 140);
});

test('buildView：上下文窗口大小未知（0）时百分比记为未知', () => {
  assert.deepEqual(buildView(loadFixture('statusline-startup.json')).ctx, { tokens: 0, pct: null });
});

test('buildView：目录优先取 workspace.current_dir，缺失时退回 cwd', () => {
  const base = loadFixture('statusline-idle.json');
  assert.equal(buildView({ ...base, cwd: '/tmp/elsewhere' }).dir, '/Users/demo/Jemin/desk');
  const { workspace, ...withoutWorkspace } = base;
  assert.equal(buildView({ ...withoutWorkspace, cwd: '/tmp/elsewhere' }).dir, '/tmp/elsewhere');
});

test('buildView：空 payload 也能得到可渲染的默认视图', () => {
  const v = buildView({}, { user: 'u', host: 'h' });
  assert.equal(v.user, 'u');
  assert.equal(v.host, 'h');
  assert.equal(v.model, 'unknown');
  assert.equal(v.dir, '');
  assert.equal(v.usage, null);
  assert.deepEqual(v.ctx, { tokens: 0, pct: null });
  assert.equal(v.width, null);
});
