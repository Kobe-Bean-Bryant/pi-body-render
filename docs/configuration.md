# 配置契约（设计，不是 0.6.0 的能力）

**P0 现状：没有偏好 JSON 或 Schema。** Fork 的 `/body-render lines` 与原版一样只翻转内存，默认仍为 `false`。`status/doctor` 报告有效显示状态；`off` 释放适配，不承诺改变请求行为。下列 P1 键尚未实现，不能写进 Pi settings、主题或 Zentui 配置期待生效。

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

## P0 实际命令与路径（不是 JSON）

入口 `src/pi/body-render.ts` 只注册 `/body-render`。status/doctor 不写盘；on/off 申请或释放正文适配；lines、mermaid、math:streaming/final/off 和 clear-cache 只作用于有效的显示实例。行号仍默认关，P0 没有实现持久化或改变表格布局。

Pi 入口把 `getAgentDir()` 注入缓存定位器，独立运行可用 Pi 的 `PI_CODING_AGENT_DIR`；没有可确认的绝对路径就不自动创建目录。默认是 `<agent-dir>/body-render/cache/{deps,fonts}`，可显式设置 Fork 的绝对路径 `PI_BODY_RENDER_DEPS_DIR`、`PI_BODY_RENDER_FONTS_DIR`，**不继承原版的目录覆盖**。显示后端开关 IMAGES、PLACEHOLDERS、TEX、TEX_PACKAGES、MERMAID_INSTALL、FONT_DOWNLOAD 优先读 `PI_BODY_RENDER_*`，未设才读原版同名后缀的环境变量；没有改原版的首次下载/回退顺序。临时 TeX 前缀也已区分。Fork 不写原版的 debug 日志；诊断只输出状态，不输出消息、工具参数、选区内容或原始异常文本。
