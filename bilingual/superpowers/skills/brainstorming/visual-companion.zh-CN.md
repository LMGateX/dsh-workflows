# 视觉助手指南

基于浏览器的头脑风暴视觉助手，用于展示设计稿、图示和选项。

## 何时使用

针对每个问题单独判断，不要为整个会话统一决定。判断标准是：**相比阅读文字，看到图示是否更有助于用户理解？**

内容本身是视觉信息时，**使用浏览器**：

- **UI 设计稿**——线框图、布局、导航结构、组件设计
- **架构图**——系统组件、数据流、关系图
- **并排视觉比较**——对比两种布局、两套配色、两个设计方向
- **设计细节打磨**——问题涉及观感、间距、视觉层次时
- **空间关系**——以图示呈现的状态机、流程图、实体关系

内容是文字或表格时，**使用终端**：

- **需求和范围问题**——“X 是什么意思？”“哪些功能在范围之内？”
- **概念性的 A/B/C 选择**——在文字描述的方案之间做选择
- **权衡清单**——优缺点、对比表
- **技术决策**——API 设计、数据建模、架构方案选择
- **澄清问题**——一切需要用文字回答、而不是表达视觉偏好的问题

问题*涉及* UI 并不意味着它就是视觉问题。“你想要哪种向导？”是概念问题，用终端。“这些向导布局中，哪个感觉合适？”是视觉问题，用浏览器。

## 工作原理

服务器监视一个目录中的 HTML 文件，并将最新的文件提供给浏览器。你把 HTML 内容写入 `screen_dir`，用户就能在浏览器中看到并点击选择选项。选择会记录到 `state_dir/events`，供你在下一轮读取。

**内容片段与完整文档：** 如果 HTML 文件以 `<!DOCTYPE` 或 `<html` 开头，服务器会原样提供文件（仅注入辅助脚本）。否则，服务器自动用框架模板包裹内容，添加页眉、CSS 主题、连接状态和全部交互基础设施。**默认编写内容片段。** 仅在需要完全控制页面时才编写完整文档。

## 启动会话

```bash
# Start AFTER the user approves the companion. --open auto-opens their browser on
# the first screen; --project-dir persists mockups and enables same-port restart.
bash scripts/start-server.sh --project-dir /path/to/project --open

# Returns: {"type":"server-started","port":52341,
#           "url":"http://localhost:52341/?key=ab12…",
#           "screen_dir":"/path/to/project/.superpowers/brainstorm/12345-1706000000/content",
#           "state_dir":"/path/to/project/.superpowers/brainstorm/12345-1706000000/state"}
```

保存响应中的 `screen_dir` 和 `state_dir`。使用 `--open` 时，推送首屏后浏览器会自动打开，无须请用户自行打开，但仍应提供 URL 作为备用（无头或远程环境不会自动打开）。

**URL 包含会话密钥（`?key=…`）。** 服务器拒绝任何不带密钥的请求，因此务必向用户提供 `url` 字段中的**完整** URL，绝不要去掉查询字符串，也绝不要只给出 `http://host:port`。该密钥控制 HTTP 和 WebSocket 访问，防止无关的浏览器标签页或网络上的其他机器读取屏幕内容或注入事件。首次加载后，浏览器会通过 cookie 记住密钥，因此刷新页面和加载 `/files/*` 资源时无须重复传入。

**查找连接信息：** 服务器将启动 JSON 写入 `$STATE_DIR/server-info`。如果你在后台启动服务器而未捕获标准输出，读取该文件即可获得 URL 和端口。使用 `--project-dir` 时，在 `<project>/.superpowers/brainstorm/` 下查找会话目录。

**注意：** 将项目根目录作为 `--project-dir` 传入，让设计稿保存在 `.superpowers/brainstorm/` 中，服务器重启后仍可使用。如果省略该参数，文件会写入 `/tmp` 并被清理。如果 `.gitignore` 中还没有 `.superpowers/`，提醒用户添加。

**在各平台上启动服务器：**

**Claude Code：**
```bash
# Default mode works — the script backgrounds the server itself.
bash scripts/start-server.sh --project-dir /path/to/project --open
```

在 Windows 上，脚本会自动检测环境并切换到前台模式（会阻塞工具调用）。在 Bash 工具调用中使用 `run_in_background: true`，让服务器在多轮对话间持续运行，然后在下一轮读取 `$STATE_DIR/server-info` 获取 URL 和端口。

**Codex：**
```bash
# Codex reaps background processes. The script auto-detects CODEX_CI and
# switches to foreground mode. Run it normally — no extra flags needed.
bash scripts/start-server.sh --project-dir /path/to/project --open
```

**Gemini CLI：**
```bash
# Use --foreground and set is_background: true on your shell tool call
# so the process survives across turns
bash scripts/start-server.sh --project-dir /path/to/project --open --foreground
```

**Copilot CLI：**
```bash
# Start it with Copilot CLI's non-blocking/background shell mechanism so the
# server survives across turns. Keep --foreground so the harness, not the
# script, owns backgrounding. The launcher is a .sh, so invoke it via bash
# (on Windows, call Git Bash's bash.exe from the PowerShell tool).
bash scripts/start-server.sh --project-dir /path/to/project --open --foreground
```

**Cursor：**
```bash
# Cursor reaps detached processes. The script auto-detects Cursor and switches
# to foreground mode. Set block_until_ms: 0 on the Shell tool call so the
# server survives across turns, then read <project>/.superpowers/brainstorm/<session>/state/server-info
# on the next turn (or capture server-started JSON if already emitted) for url, screen_dir, and state_dir.
bash scripts/start-server.sh --project-dir /path/to/project --open
```

**其他环境：** 服务器必须在多轮对话间持续在后台运行。如果所在环境会回收脱离终端的进程，使用 `--foreground`，通过所在平台的后台执行机制启动命令。

如果浏览器无法访问该 URL（远程或容器化环境中很常见），绑定非回环主机地址：

```bash
bash scripts/start-server.sh \
  --project-dir /path/to/project \
  --host 0.0.0.0 \
  --url-host localhost
```

用 `--url-host` 控制返回的 URL JSON 中显示的主机名。

## 交互循环

1. **检查服务器是否仍在运行**，然后在 `screen_dir` 中创建新文件并**写入 HTML**：
   - **必须：提及 URL 或推送页面之前，确认服务器仍在运行。** 检查 `$STATE_DIR/server-info` 存在且 `$STATE_DIR/server-stopped` 不存在。如果服务器已关闭，用 `start-server.sh` 和**相同的 `--project-dir`** 重启；它会复用同一端口，用户已经打开的标签页会自行重连（服务器停止期间会显示“已暂停”浮层），无须发送新 URL。服务器空闲 4 小时后自动退出（可用 `--idle-timeout-minutes` 配置）。
   - 用有明确含义的文件名：`platform.html`、`visual-style.html`、`layout.html`
   - **绝不复用文件名**——每一屏都使用新文件
   - 使用文件创建工具，**绝不使用 cat/heredoc**（会向终端倾倒无关输出）
   - 服务器自动提供最新的文件

2. **告诉用户会看到什么，然后结束本轮：**
   - 提醒用户访问哪个 URL（每一步都提醒，不只是第一步）
   - 用简短文字概括屏幕内容（例如“正在展示 3 种首页布局方案”）
   - 请用户在终端中回复：“看一看，告诉我你的想法。如果愿意，可以点击选中某个方案。”

3. **在下一轮**——用户在终端中回复后：
   - 如果 `$STATE_DIR/events` 存在，读取它；其中按行记录了 JSON 格式的用户浏览器交互（点击、选择）
   - 结合用户在终端中的文字，了解完整情况
   - 终端消息是主要反馈；`state_dir/events` 提供结构化交互数据

4. **迭代或推进**——如果反馈需要改变当前页面，写入新文件（例如 `layout-v2.html`）。只有当前步骤得到确认后，才能进入下一个问题。

5. **返回终端时卸载页面**——下一步不需要浏览器时（例如澄清问题、讨论权衡），推送等待页面以清除过时内容：

   ```html
   <!-- filename: waiting.html (or waiting-2.html, etc.) -->
   <div style="display:flex;align-items:center;justify-content:center;min-height:60vh">
     <p class="subtitle">Continuing in terminal...</p>
   </div>
   ```

   这样可以避免对话已经推进，用户却还在盯着已做完的选择。遇到下一个视觉问题时，照常推送新的内容文件。

6. 重复以上步骤，直到完成。

## 编写内容片段

只写页面内部的内容。服务器会自动用框架模板包裹内容（页眉、主题 CSS、连接状态和全部交互基础设施）。

**最小示例：**

```html
<h2>Which layout works better?</h2>
<p class="subtitle">Consider readability and visual hierarchy</p>

<div class="options">
  <div class="option" data-choice="a" onclick="toggleSelect(this)">
    <div class="letter">A</div>
    <div class="content">
      <h3>Single Column</h3>
      <p>Clean, focused reading experience</p>
    </div>
  </div>
  <div class="option" data-choice="b" onclick="toggleSelect(this)">
    <div class="letter">B</div>
    <div class="content">
      <h3>Two Column</h3>
      <p>Sidebar navigation with main content</p>
    </div>
  </div>
</div>
```

这样就够了。不需要 `<html>`，不需要 CSS，也不需要 `<script>` 标签。这些都由服务器提供。

## 可用的 CSS 类

框架模板为你的内容提供以下 CSS 类：

### 选项（A/B/C 选择）

```html
<div class="options">
  <div class="option" data-choice="a" onclick="toggleSelect(this)">
    <div class="letter">A</div>
    <div class="content">
      <h3>Title</h3>
      <p>Description</p>
    </div>
  </div>
</div>
```

**多选：** 为容器添加 `data-multiselect`，即可让用户选择多个选项。每次点击都会切换该项的选中样式。

```html
<div class="options" data-multiselect>
  <!-- same option markup — users can select/deselect multiple -->
</div>
```

### 卡片（视觉设计）

```html
<div class="cards">
  <div class="card" data-choice="design1" onclick="toggleSelect(this)">
    <div class="card-image"><!-- mockup content --></div>
    <div class="card-body">
      <h3>Name</h3>
      <p>Description</p>
    </div>
  </div>
</div>
```

`.card-image` 垂直排列子元素（`min-height: 140px`），使多部分组成的设计稿（例如 `.mock-nav` + `.mock-content`）不会在水平方向被裁切，同时使直接子元素 `img` 和 `svg` 保持居中。

### 设计稿容器

```html
<div class="mockup">
  <div class="mockup-header">Preview: Dashboard Layout</div>
  <div class="mockup-body"><!-- your mockup HTML --></div>
</div>
```

### 分栏视图（并排）

```html
<div class="split">
  <div class="mockup"><!-- left --></div>
  <div class="mockup"><!-- right --></div>
</div>
```

### 优缺点

```html
<div class="pros-cons">
  <div class="pros"><h4>Pros</h4><ul><li>Benefit</li></ul></div>
  <div class="cons"><h4>Cons</h4><ul><li>Drawback</li></ul></div>
</div>
```

### 模拟元素（线框图构件）

```html
<div class="mock-nav">Logo | Home | About | Contact</div>
<div style="display: flex;">
  <div class="mock-sidebar">Navigation</div>
  <div class="mock-content">Main content area</div>
</div>
<button class="mock-button">Action Button</button>
<input class="mock-input" placeholder="Input field">
<div class="placeholder">Placeholder area</div>
```

### 排版与分节

- `h2`——页面标题
- `h3`——分节标题
- `.subtitle`——标题下方的辅助文字
- `.section`——带下外边距的内容块
- `.label`——小号大写标签文字

## 浏览器事件格式

用户在浏览器中点击选项时，交互记录会写入 `$STATE_DIR/events`（每行一个 JSON 对象）。推送新页面时，此文件会自动清空。

```jsonl
{"type":"click","choice":"a","text":"Option A - Simple Layout","timestamp":1706000101}
{"type":"click","choice":"c","text":"Option C - Complex Grid","timestamp":1706000108}
{"type":"click","choice":"b","text":"Option B - Hybrid","timestamp":1706000115}
```

完整事件流反映用户的探索路径：用户可能在做决定前点击多个选项。最后一个 `choice` 事件通常就是最终选择，但点击模式可能透露出值得追问的犹豫或偏好。

如果 `$STATE_DIR/events` 不存在，说明用户没有与浏览器交互，只使用其终端文字。

## 设计提示

- **根据问题调整保真度**——讨论布局用线框图，讨论细节打磨就用精细设计稿
- **每页都说明问题**——写“哪种布局感觉更专业？”，而不只是“选一个”
- **先迭代，再推进**——如果反馈需要改变当前页面，写一个新版本
- 每屏**最多 2–4 个选项**
- **真实内容对判断有影响时就用真实内容**——例如摄影作品集应使用真实图片（Unsplash）。占位内容会掩盖设计问题。
- **保持设计稿简洁**——关注布局和结构，而不是像素级的完美设计

## 文件命名

- 使用有明确含义的名称：`platform.html`、`visual-style.html`、`layout.html`
- 绝不复用文件名——每一屏都必须是新文件
- 迭代时添加版本后缀，如 `layout-v2.html`、`layout-v3.html`
- 服务器按修改时间提供最新文件

## 清理

```bash
# Pass the session directory (the parent of state_dir from server-info):
bash scripts/stop-server.sh /path/to/project/.superpowers/brainstorm/12345-1706000000
```

如果会话使用了 `--project-dir`，设计稿文件会保留在 `.superpowers/brainstorm/` 中，供日后参考。停止时只会删除 `/tmp` 下的会话。

## 参考

- 框架模板（CSS 参考）：`scripts/frame-template.html`
- 辅助脚本（客户端）：`scripts/helper.js`
