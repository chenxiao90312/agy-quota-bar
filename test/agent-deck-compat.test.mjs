import test from 'node:test';
import assert from 'node:assert/strict';

import { buildView } from '../lib/model.mjs';
import { render } from '../lib/render.mjs';
import { loadFixture, stripAnsi } from './helpers.mjs';

// agent-deck 靠 agy 输入框正下方的那一行判断 agy 是空闲还是在工作，那一行之后到屏幕底部
// 最多只能再有 3 行。agy 的 statusLine 配了 "stack_with_default": true 时，那一行是 agy
// 自己画的，紧跟其后的是本 statusline 的输出。下面是按 agent-deck 的识别规则写的等价形式。
const AGY_READY_ROW = '? for shortcuts                    auto · Gemini 4 Neon · high';
const AGY_BUSY_ROW = 'esc to cancel                       auto · Gemini 4 Neon · high';
const RULE = '─'.repeat(80);
const DECK_READY = new RegExp(`^\\n─{5,}\\n> [^\\n]*\\n─{5,}\\n[^\\n]*\\? for shortcuts\\b[^\\n]*(?:\\n[^\\n]*){0,3}\\n?$`);
const DECK_BUSY = new RegExp(`^\\n─{5,}\\n> [^\\n]*\\n─{5,}\\n[^\\n]*\\besc to (?:cancel|interrupt)\\b[^\\n]*(?:\\n[^\\n]*){0,3}\\n?$`, 'i');

// 一帧屏幕：输入框、agy 自己的那一行、statusline 的输出
function frame(agyRow, view, session) {
  return ['', RULE, '> ', RULE, agyRow, ...render(view, session).map(stripAnsi), ''].join('\n');
}

const SESSION = { uncached: 22849, cacheRead: 623237, output: 1542 };
const PAYLOADS = ['statusline-idle.json', 'statusline-working.json', 'statusline-startup.json', 'statusline-1610-idle.json'];
const WIDTHS = [null, 140, 120, 100, 80, 79, 60, 50, 40, 30, 20, 12, 6, 1];

for (const name of PAYLOADS) {
  for (const width of WIDTHS) {
    test(`agent-deck 兼容：${name}，${width ?? '未知'} 列，空闲和忙碌都能被认出`, () => {
      const view = { ...buildView(loadFixture(name), { user: 'demo', host: 'mac.local' }), width };
      assert.equal(render(view, SESSION).length, 3);
      assert.match(frame(AGY_READY_ROW, view, SESSION), DECK_READY);
      assert.match(frame(AGY_BUSY_ROW, view, SESSION), DECK_BUSY);
    });
  }
}
