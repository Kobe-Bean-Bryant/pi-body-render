# 配置契约（设计，不是 0.6.0 的能力）

**当前状态：本阶段没有实现新 JSON、Schema 或命令。** 原版 `src/core/state.ts` 初始化 `lineNumbers: false`；`/better-render lines` 只翻转模块内存。不能把下列规划键放进 Pi settings、主题或 Zentui 配置期待生效。

## P1 的文件边界

| 优先级（后项优先） | 权威位置 | 谁写 |
|---|---|---|
| 产品默认值 | 计划 `src/config/defaults.json`、`schemas/body-render.v1.schema.json` | 插件开发者；默认行号将为开 |
| 跨机偏好 | 计划 `<agent-dir>/body-render.json` | 用户通过现有 chezmoi 工作流维护的普通 JSON；不是 modify 种子 |
| 设备偏好 | 计划 `<agent-dir>/body-render.local.json` | 本机用户，稀疏覆盖，不入库 |
| 临时预览 | 当前会话的内存 | 显式交互；新建/恢复/reload 时从 JSON 重建，不落盘 |

默认 agent-dir 为 `~/.pi/agent`，Windows 为 `%USERPROFILE%\.pi\agent`；必须尊重 Pi 的目录覆盖，隔离环境不能旁路到真 HOME。不要把 Pi settings 当作插件偏好文件。

## 最小 v1 意图

- `schemaVersion: 1`；`code.lineNumbers` 为布尔。命令未来可显示“当前值来自哪一层”、临时 on/off/reset、打印建议差异；不提供静默 Save。
- 表格在 P2 加**逻辑行之间**的线、受限左右留白、内容/均衡列宽及字素安全换行。颜色引用有效的 Pi 前景/背景角色，不往 Pi 主题里加虚构键。可选交替背景默认不强开。
- Mermaid 保持宿主优先；只在有证据时报告实际引擎。数学/图片/缓存也仅属显示。字段在相应阶段才冻结，不为每个内部常量都开接口。
- 只合并已知类型的对象；数组如出现则整体替换。缺文件可取产品默认；损坏、未知版本、越界或不合法角色需指出文件和字段。热加载失败保留上次有效配置，冷启动不能安全渲染时让位原生。宽度、主题、配置代次或能力变化应使相关缓存失效。
- 兼容性优先用可选字段和默认值；破坏性改变升级 schemaVersion。迁移工具只能建议或输出差异；未经许可不写用户文件。运行时校验本地契约，不联网取 Schema，不把运行状态塞进偏好。

持久化验收不是看某个开关“当下亮了”：要用同一份 JSON 验证全新进程、/new、恢复、reload 和只读文件，检查设置、原始正文及 Copy 数据均未被写坏。
