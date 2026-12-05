# 架构：一份消息，两个彼此独立的出口

**范围**：本插件的输入是只读的助手普通文本；输出是 TUI 组件、终端单元格和点击区域。会话和 Provider 各自使用原始消息。显示结果不是消息，不能流回另一个出口。这是 Fork 的目标；原版的 Context Hook 例外见 [模型隔离](model-isolation.md)。

## 沿用什么

- `src/core/render/` 保留增量 lexer、块/行内分派、表格、代码和缓存。`markdown.ts` 按宽度、样式、数学模式、渲染版本与流式阶段复用已完成的块；新增影响布局的配置必须参与缓存失效。字素、宽度和 ANSI 换行应沿用 pi-tui，而非用字符串长度代替列数。
- `src/pi/rich-markdown.ts` 先执行原 Markdown 的 transform，再解析正文。Pi 1.8 在宿主转换链的第一位尝试原生 Mermaid；成功后不再是 Mermaid 围栏。原版 `mermaid.ts` 只对仍存在的围栏尝试另一引擎。报告“宿主已转换”“本插件实际兜底”“显示源码”；无逐块来源证据就报告未知。基线不改兜底与下载策略。
- 代码按钮绑定原始 code token，不从画好的行反推源码。`src/core/math/`、`src/pi/formula.ts`、`kitty.ts` 负责公式布局和传输，不得改写消息。PNG/占位符进渲染缓存，不进会话。
- 颜色取 Pi 当前主题语义角色；布局由渲染器负责，终端字体/背景仍归终端。不要重造独立主题系统。

## 宿主边界

Pi v1.8.0 的公开 `registerMarkdownTransformer` 可用 `messageTypes: ["assistant"]` 限定表面，但只返回字符串，不返回可点击组件。自定义消息/条目 renderer 不是替换普通助手消息的 API。参见 [Pi 接口定义](https://github.com/earendil-works/pi/blob/v1.8.0/packages/coding-agent/src/core/extensions/types.ts#L1758-L1782)。

| 原版实际触点 | Fork 将允许的最窄行为 |
|---|---|
| `src/pi/patch.ts`：包装 `AssistantMessageComponent.updateContent`，替换直接 Markdown 子组件 | 只在交互 TUI 且形状已验证时接管助手文字；保留原生子组件作为失败退路，不遍历替换 Thinking/工具树 |
| `kitty.ts:483–511`：包装终端 writer | 仅为已登记、自有图片服务；没有安全所有权则降为 Unicode，不截获或重写其他组件内容 |
| `copy.ts:215–233`：包装全屏选区 | 仅转换自有公式占位符；未知选区委托原实现。普通拖选不承诺等同于 Copy 按钮 |

当前触点仍在原版位置。`src/pi/compat/` 是 **P0 规划**，不是已实现的抽象。适配要有单一生命周期、所有权标记和诊断：挂接前识别原版/重复实例；失效时保留能工作的原生路径；仅在仍是自己的包装时恢复，不能把后加载插件从链上拆掉。冲突时报告“已让位”，不要谎称一定是原生。尤其要测试 Zentui 可选 Thinking 实验模式会碰同一宿主方法。

## 三方分工

- **插件仓**：产品默认值、Schema、渲染代码、上游记录、测试、发布与开发规范。
- **Configuration management**: package declarations, private preferences and device rollout belong outside the plugin repository.
- **机器**：独立开发 checkout 与 Pi 管的安装 checkout 分开。依赖、可选图像后端、运行时缓存、认证与会话留在本机，不同步。

Zentui 的外观、各工具的执行与结果、用户消息、Thinking、Footer/Working、编辑器与预览窗口都是非目标。FFF、Web Access、Codemode 和 Markdown Preview 不是本插件的下层渲染后端。基线不修改任何同伴插件。
