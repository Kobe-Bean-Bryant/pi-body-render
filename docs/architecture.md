# 架构：一份消息，两个彼此独立的出口

**范围**：本插件的输入是只读的助手普通文本；输出是 TUI 组件、终端单元格和点击区域。会话和 Provider 各自使用原始消息。显示结果不是消息，不能流回另一个出口。入口在 P0.5 起只注册显示生命周期与 UI 命令，不再以模型请求清洗兜底；原版对照与已验证边界见 [模型隔离](model-isolation.md)。

## 沿用什么

- `src/core/render/` 保留增量 lexer、块/行内分派、表格、代码和缓存。`markdown.ts` 按宽度、样式、数学模式、渲染版本与流式阶段复用已完成的块；新增影响布局的配置必须参与缓存失效。字素、宽度和 ANSI 换行应沿用 pi-tui，而非用字符串长度代替列数。
- `src/pi/rich-markdown.ts` 先执行原 Markdown 的 transform，再解析正文。Pi 1.8 在宿主转换链的第一位尝试原生 Mermaid；成功后不再是 Mermaid 围栏。原版 `mermaid.ts` 只对仍存在的围栏尝试另一引擎。报告“宿主已转换”“本插件实际兜底”“显示源码”；无逐块来源证据就报告未知。这描述的是转换边界，不是从画面猜引擎。
- 代码按钮绑定原始 code token，不从画好的行反推源码。`src/core/math/`、`src/pi/formula.ts`、`kitty.ts` 负责公式布局和传输，不得改写消息。PNG/占位符进渲染缓存，不进会话。
- 表格把可用宽度先减去边框和两侧留白，再沿用原有 `fitColumns`。圆角、表头线和行间交点共用同一组实测列宽；行间线插在逻辑行循环外侧，不碰单元格的换行、源 token 或窄屏卡片。布局/角色快照进入块缓存键；会话命令/reload 推进组件缓存代次。
- 颜色取 Pi 当前主题语义角色；布局由渲染器负责，终端字体/背景仍归终端。不要重造独立主题系统。

### P3：观察实际 Mermaid 路径

每个助手文字槽仍只调用一次原生 transform（按内容宽度），不额外调用探针转换，不注册 transformer。遇到 Mermaid 时仅读公开 `pi.getSettings().markdown.mermaid`；没有改变私有宿主适配。明确的 off 禁止 Fork；final 在**整条消息**流式期间都禁止 Fork（包括已闭合、可复用的前缀块）；streaming 才允许已闭合围栏流式兜底。设置不可证时仍调用宿主，Fork 不试。仅在已验证的 Pi 1.8.0 上，公开设置对象中缺省该键才采用文档默认 streaming。Fork 的 fallback=false 对宿主没有否决权。

- `host-transformed`：在本次真实 transform 前读到的 Markdown Mermaid token，之后不再作为 Mermaid 围栏进入代码分支。可能来自 Pi 或另一 transformer，甚至是删除/替换，不是特定引擎或出图证明。
- `fork-fallback`：Fork 的现有 renderer 对余下围栏**返回了图形行**。加载器的 ready 状态本身不算。
- `source`：实际走了代码显示分支（包括未闭合、太窄、离线缺依赖等）；指转换后的围栏源码。Copy 取 token，不从显示行/行号反推。
- `unknown`：没观察到、外来 renderer，或前后围栏对应不清楚。混合文字槽列出实际路径的集合；用围栏正文的多重集核对是否只消耗了部分原围栏，不把其他段落的变化算为出图。块缓存保留分支计数并在命中时重放，不存诊断日志；命令只保留本次接管期间最近一次相关绘制的标签，不是对当前屏幕的盘点。

## 宿主边界

Pi v1.8.0 的公开 `registerMarkdownTransformer` 可用 `messageTypes: ["assistant"]` 限定表面，但只返回字符串，不返回可点击组件。自定义消息/条目 renderer 不是替换普通助手消息的 API。参见 [Pi 接口定义](https://github.com/earendil-works/pi/blob/v1.8.0/packages/coding-agent/src/core/extensions/types.ts#L1758-L1782)。

| 原版实际触点 | Fork 将允许的最窄行为 |
|---|---|
| `src/pi/patch.ts`：包装 `AssistantMessageComponent.updateContent`，替换直接 Markdown 子组件 | 只在交互 TUI 且形状已验证时接管助手文字；保留原生子组件作为失败退路，不遍历替换 Thinking/工具树 |
| `kitty.ts:483–511`：包装终端 writer | 仅为已登记、自有图片服务；没有安全所有权则降为 Unicode，不截获或重写其他组件内容 |
| `copy.ts:215–233`：包装全屏选区 | 仅转换自有公式占位符；未知选区委托原实现。普通拖选不承诺等同于 Copy 按钮 |

**P0 已实现。** `src/pi/compat/body.ts` 集中正文适配，`method.ts` 集中方法租约，`tui.ts`、`frame.ts`、`selection.ts` 集中 TUI 探针及帧/选区适配。算法与宿主赋值分开。

1. 只在 `ctx.mode === "tui"` 且有 UI 时申请。结合 Pi 命令来源、重复声明、上游只读 marker 和 Fork 独立的 `Symbol.for("pi-body-render/assistant-owner/v1")`。看到原版命令即保守让位，即使它的 session_start 尚未运行。没有可靠来源也不挂接。
2. 要求目标是声明在宿主 class 上的可写方法（函数源码/描述符探测是兼容启发式，不是安全认证）；用临时合成组件验证文本槽、直接子组件、padding 和原生 transform。真实更新让前任运行恰好一次，只替换同时匹配助手 text 槽和原生 Markdown 实例的直接子组件；从不递归替换 Thinking 等表面。
3. 替换物保留原生子组件，失去本代租约、构造/渲染/失效失败时，用原组件按**当前宽度**绘制。后加载者接管时旧包装变成透传。off、session_shutdown/reload 只恢复自己仍拥有的描述符，不恢复别人的方法。未知第三方、完全仿冒原方法等不能由检测器绝对证明不存在。
4. Pi 1.8 的 widget TUI 是动态代理：读同一方法会得到不同闭包，defineProperty/delete 又不转发。因此图片路径先通过标准 `valueOf` 核对真实 receiver/prototype/mode/terminal，租约放在实际实例，持续核对身份。未知 writer、全屏选区、代理或模式切换时保留文字、退 Unicode，不把占位符直接写 stdout。direct 帧和选区只转换自有图片，未知/混合选区委托宿主。
5. `doctor` 区分挂接、实际绘制过、观察到原版 marker、未知归属及降级原因。它不读取会话、工具参数或认证；不记诊断文件。不把终端协议可用说成物理屏幕已显示。当前已启用的 Zentui 组合通过隔离 PTY，实验 Thinking 等未开启模式未作真机保证。

## 三方分工

- **插件仓**：产品默认值、Schema、渲染代码、上游记录、测试、发布与开发规范。
- **Configuration management**: package declarations, private preferences and device rollout belong outside the plugin repository.
- **机器**：独立开发 checkout 与 Pi 管的安装 checkout 分开。依赖、可选图像后端、运行时缓存、认证与会话留在本机，不同步。

Zentui 的外观、各工具的执行与结果、用户消息、Thinking、Footer/Working、编辑器与预览窗口都是非目标。FFF、Web Access、Codemode 和 Markdown Preview 不是本插件的下层渲染后端。基线不修改任何同伴插件。
