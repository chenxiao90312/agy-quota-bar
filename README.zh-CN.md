<p align="right">
  <a href="https://github.com/chenxiao90312/agy-quota-bar/blob/main/README.md">English</a> |
  <strong>简体中文</strong>
</p>

# agy-quota-bar

给 Antigravity CLI（`agy`）用的 statusline：额度进度条、上下文占用、会话累计 token。零配置，任何终端宽度下都固定 3 行，可以和 agent-deck 一起用。

和 [cc-quota-bar](https://github.com/chenxiao90312/cc-quota-bar)（Claude Code 的 statusline）是同一个作者的姐妹包：外观一致，代码各自独立。

```
demo@mac.local /Users/demo/Jemin/desk (main)
Model: Gemini 4 Neon (High) | Usage: 5h ░░░░░░░░   1% 2.3h  7d ████░░░░  57% 2.7d
Ctx: 346k(67%)              | Session: 11.4M in:9.4M/11.4M(82%) out:70k
```

零依赖，只需要 Node ≥ 18（本机在 v24.16.0 上验证）。在 agy 1.5.26–1.5.32、1.6.0 上实测。

## 显示内容

| 位置 | 内容 | 来源 |
|---|---|---|
| 行 1 | `user@host 目录 (分支)` | 系统；目录取 payload 的 `workspace.current_dir` |
| Model | 当前模型 | payload 的 `model.display_name` |
| Usage | 当前模型所属额度组的 5h / 周用量进度条与重置倒计时 | payload 的 `quota` |
| Ctx | 上下文占用 token 数与百分比 | payload 的 `context_window.total_input_tokens` / `used_percentage` |
| Session | 本会话累计 token、缓存命中率、累计输出 | 会话 transcript 逐个模型步累加 |

- **Usage**：Gemini 系模型看 `gemini-5h` / `gemini-weekly`，Claude / GPT 系模型看 `3p-5h` / `3p-weekly`（按模型名识别）。进度条是已用比例（`1 - remaining_fraction`），60% 转黄、80% 转红。
- **Session**：`in:缓存命中/全部输入(命中率%)`。cc-quota-bar 里的 `cacheW`（写缓存）这里没有，transcript 里没有对应数据。
- **窄终端**：始终 3 行，不换行、不超过终端宽度。行 1 放不下时从左裁掉路径的前几段，分支名保留；行 2、行 3 整行放不下时右栏换成紧凑形式（Usage 只留 5h 那一桶，Session 只留 `out:N`），再放不下只留左栏，最后截断加 `…`。

## 安装

```
npx agy-quota-bar
```

一条命令装完，重复执行是安全的：

1. 把代码复制到 `~/.local/share/agy-quota-bar/`。不想放这里，加 `--dir <目录>`；目标目录里如果有别的东西（不是本包之前装的），会拒绝安装。新版本先拷到暂存目录，冒烟测试过了才换入：中途被打断，或者新版本有问题，都不会弄坏现有的安装，重跑一次就会补齐。
2. 跑一次冒烟测试。
3. 把 `statusLine` 写进 `~/.gemini/antigravity-cli/settings.json`。只增改这一项，其余的内容原样保留；要改之前先备份原文件，内容和现在一样时不写。没找到 agy 的配置目录（还没装 agy，或者一次都没启动过）就跳过这一步，装好之后重跑一次即可。
4. 打印下一步。

新开一个 agy 会话就能看到。写进去的是：

```json
"statusLine": {
  "type": "command",
  "command": "node \"/Users/you/.local/share/agy-quota-bar/bin/statusline.mjs\""
}
```

- 命令里的 `node` 取自 agy 进程的 PATH。
- 已经在运行的 agy 会话不会读新配置，重启即可。
- 升级：再跑一次 `npx agy-quota-bar`。卸载：在 agy 里执行 `/statusline delete`，再删除 `~/.local/share/agy-quota-bar`。
- 不经 npm、直接用源码：在 agy 里执行 `/statusline node "/path/to/agy-quota-bar/bin/statusline.mjs"`。

### 配合 agent-deck 使用

用 agent-deck 管理 agy 会话时要带上 `stack_with_default`：跑 `npx agy-quota-bar --stack-with-default`（已经装过的话，这样重跑一次就会改过去），或者手工把下面这段写进 `~/.gemini/antigravity-cli/settings.json`。agent-deck 靠输入框正下方那一行判断 agy 是空闲还是在工作（`? for shortcuts` / `esc to cancel`），发消息前也靠它确认输入框在。配了自定义 statusline 之后 agy 默认不再画那一行，agent-deck 就认不出状态：工作显示空闲、`session send` 发不进去、空闲会话启动 2 分钟后被杀。加上 `stack_with_default` 那一行就还在，agent-deck 不用做任何改动。

```json
"statusLine": {
  "type": "command",
  "command": "node \"/Users/you/.local/share/agy-quota-bar/bin/statusline.mjs\"",
  "stack_with_default": true
}
```

agent-deck 只允许那一行之后到屏幕底部再有 3 行，所以 statusline 在任何宽度下都只输出 3 行；`test/agent-deck-compat.test.mjs` 把这条约束固定了下来。在 agy 1.5.32、agent-deck v1.16.44 上实测可用。

## 工作原理

agy 在每次状态变化时调用命令，把一份 JSON（`StatusLineData`）写到 stdin，命令 stdout 的内容就是 statusline。实测启动加一次约 31 秒的回合一共调用了 21 次，不是逐帧刷新。

脚本用到的字段：

- `model.id` / `model.display_name`、`terminal_width`
- `quota.<组>-5h` / `.weekly` 的 `remaining_fraction`、`reset_in_seconds`、`reset_time`、`disabled`
- `context_window.total_input_tokens`、`context_window_size`、`used_percentage`、`total_output_tokens`
- `workspace.current_dir`、`cwd`、`vcs.type`、`transcript_path`

几个实测得到的坑，代码里都做了处理：

- **`total_input_tokens` 不是会话累计输入**，而是当前上下文占用的估算。真正的逐次用量在会话 transcript 里：`~/.gemini/antigravity-cli/brain/<会话 id>/.system_generated/logs/transcript.jsonl`，每个模型步一行，带 `input_tokens`（未命中缓存的输入）、`cache_read_tokens`、`output_tokens`。
- **payload 的 `transcript_path` 指向桌面版的目录**（`~/.gemini/antigravity/…`），CLI 会话的实际在 `~/.gemini/antigravity-cli/…`。原路径不存在时会到同一根目录下的其它应用目录里找。
- **`vcs` 只有 `type` 没有 `branch`**，分支名自己问 git。
- **`remaining_fraction` 带 `omitempty`**，缺失表示 0，即额度已耗尽。
- 启动瞬间 `context_window_size` 为 0、`current_usage` 为 null、`quota` 还没到，都要能渲染。

transcript 读不到时（新会话还没有模型步、路径规则变了），Session 退回 payload 的累计输出（`out:61k`），再不行显示 `--`。

## 目录结构

```
bin/statusline.mjs          statusline 入口：读 stdin，输出 3 行
bin/setup.mjs               npx 入口：部署、冒烟测试、写 agy 配置、打印下一步
lib/statusline.mjs          statusline 主流程，全部 I/O 都在这里（git、transcript 文件）
lib/setup.mjs               安装逻辑和 agy 配置的写入
lib/model.mjs               payload → 视图模型（纯函数）
lib/render.mjs              视图模型 → 文本（纯函数）
lib/transcript.mjs          transcript.jsonl → 累计 token（纯函数）
lib/resolve-transcript.mjs  transcript 候选路径（纯函数）
lib/format.mjs              颜色、token 缩写、进度条、显示列宽
test/                       node --test；statusline-*.json 是真实 payload 脱敏后的样本，transcript-sample.jsonl 是按真实结构手写的样例
```

`lib/` 下除了两个带 I/O 的模块，其余都是无状态的纯函数。

## 已知限制

- 子代理（subagent）的用量不在主 transcript 里，Session 不包含这部分。
- 只用订阅额度（`quota`），没有用 payload 的 `cost`。
- Ctx 的百分比直接用 agy 给的 `used_percentage`，和 agy 自己显示的保持一致。agy 1.6.0 上它和 `context_window_size` 对不上，这里照 agy 给的显示，不自己算。
- 列宽按「东亚宽字符 / 全角占 2 列，其余占 1 列」计算。在把 `█ ░ …` 这类宽度不确定的字符按 2 列渲染的终端里，进度条会比计算值宽。
- payload 与 transcript 的格式来自 agy 1.5.26–1.6.0 的实测，agy 没有公开文档。格式变了的话 Session 会退回 payload 兜底，不会报错。
- 脚本连续失败（比如 `node` 不在 PATH 上）时，agy 会自动禁用自定义 statusline 并恢复内置的那一个；修好后执行 `/statusline enable`。配了 `stack_with_default` 时 agent-deck 仍能认出状态，因为那一行是 agy 自己画的。
- agent-deck 的 Antigravity 识别规则在它的 `internal/tmux/detector.go`。上游改了规则的话，`stack_with_default` 和「最多 3 行」的约定要跟着看。
- 单元测试在 macOS 和 Linux 上都通过；在真实 agy 里渲染只在 macOS 上验证过，Windows 没有测。`npx` 自动写配置这一步写的格式和 `/statusline` 落盘的一致，但还没有在真实 agy 上走一遍。

## 开发

```
npm test
```

133 个用例，不调用真实的 agy、agent-deck 或 tmux。在 macOS（Node v24.16.0）和 Linux（Node v26.12.1）上跑过。
