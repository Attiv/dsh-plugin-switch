# dsh-plugin-switch

## DeepSeek Harness Desktop 0.3.x

支持从 0.3.0-rc.1 起的 0.3 系列，不包含 0.4 的预发布版。原适配版已验证 rc.1，本次已验证 rc.2；后续 0.3 仍依赖相应接口，不设兼容豁免。

打开 **插件 → 插件开关**，找到已安装的扩展后点 **管理**，在官方详情页启用或停用。权限与是否重启均由 DSH 管理。此版本不再提供旧侧栏、聊天开关命令、独立 HTTP 写入、直接切换 MCP 或自动恢复旧开关文件。旧版 DSH 请使用仓库的旧版构建。

### 旧版用法

在 DSH 里**运行时**列出/停用/启用任意 Loader 条目——插件、MCP 服务器都算，不用改配置文件、不用重启 Host。

## 侧边栏面板（主入口）

客户端向 `dsh-better-sidebar` 注册一个 tab：**「插件开关」**，出现在右侧栏的 `+` 菜单里。面板内容：

- 顶部搜索框（按包名或 id 过滤）+ 刷新按钮；
- `运行中 / 总数` 计数；
- 每行：状态点、包名、Loader id、「停用 / 启用」按钮；
- 点击立即生效，列表自动重载。

不经过对话，也不需要模型参与。

## 工具（可选后备）

没有浏览器面板时（脚本、CLI、headless）仍可用同一个服务的工具：

```
plugin_switch action=list
plugin_switch action=disable id=rea-mcp
plugin_switch action=enable  id=rea-mcp
```

## 语义

- 停用 = 调 Loader 自己的 `entry.update({ disabled: true })`，dispose 正在运行的 fiber；MCP 客户端随之断开、工具从 registry 消失。
- 启用 = 反向执行，fiber 重新 apply，工具重新注册。
- **不写 patch 文件**：YAML 里的注释和手工排版不会被破坏。
- **默认记住**：每次开关写入 `~/.dsh/plugin-switch-state.json`，Host 下次启动时自动重放，重启后状态还在。
- 想恢复成配置文件声明的默认值：删掉 `~/.dsh/plugin-switch-state.json` 再重启。
- 面板里带「已记住」的条目表示它当前的状态来自这个状态文件，而不是 `cordis.patch.yml`。
- `id` 先精确匹配 id，再精确匹配包名，最后唯一子串匹配；多个候选会报错并列出候选，不瞎猜。

## 安装

```bash
dsh plugin --profile <profile> add link:/Users/mac/github/dsh-plugin-switch
```

面板依赖 `dsh-better-sidebar`（peer，可选）。没装时宿主半照常工作，只是没有侧边栏页。
