# 正文显示配置 v1

这是 **pi-body-render** 的接口，不是 Pi settings、Theme 或 Zentui 的扩展字段。权威文件：[产品默认值](../src/config/defaults.json) 与 [JSON Schema（Draft 2020-12）](../schemas/body-render.v1.schema.json)。运行时随包读取，校验不联网，不增加运行依赖。

## 文件、优先级

| 低 → 高 | 位置 | 含义 |
|---|---|---|
| defaults | 包内 `src/config/defaults.json` | 缺少两个用户文件时直接使用，不复制出新文件 |
| shared | `<agent-dir>/body-render.json` | 跨设备共享的普通 JSON；插件本身不管理同步或安装声明 |
| local | `<agent-dir>/body-render.local.json` | 设备专属，不入库；可覆盖**所有**合法显示键，包括行号 |
| temporary | Pi 进程内存 | 当前会话的命令覆盖，不改写以上文件 |

agent-dir 来自 Pi 的 `getAgentDir()`，默认 `~/.pi/agent`（Windows 为 `%USERPROFILE%\.pi\agent`）。只读取这两个确切文件，不读取项目级偏好、不从别的 agent-dir 收回设置。缓存继续在 `<agent-dir>/body-render/cache/{deps,fonts}`。旧版行为环境变量仍只用于既有后端控制，不能覆盖 v1 的显示键或绕过宿主检查。

### 实例

共享实例：行号开、行间线开、流式公式、仅让宿主尝试 Mermaid。所有颜色值都是受支持的角色，不是新主题：

```json
{
  "schemaVersion": 1,
  "enabled": true,
  "code": { "lineNumbers": true },
  "table": {
    "rowRules": "between",
    "paddingX": 1,
    "colors": {
      "border": "mdCodeBlockBorder", "rowRule": "mdHr",
      "headerText": "mdHeading", "headerBg": "selectedBg"
    }
  },
  "math": { "mode": "streaming" },
  "mermaid": { "fallback": false }
}
```

本机只关闭行号，其余继承：

```json
{ "schemaVersion": 1, "code": { "lineNumbers": false } }
```

| 显示键 | 合法值 | 默认值 |
|---|---|---|
| `enabled` | 布尔 | `true`；实际接管还取决于 TUI、版本能力和所有权 |
| `code.lineNumbers` | 布尔 | **`true`**；只进入显示边栏，Copy 绑定原始代码 |
| `table.rowRules` | `"none" / "between"` | **`"between"`**；仅逻辑数据行之间加线。`none` 加上其余默认值即 P1 原网格 |
| `table.paddingX` | 整数 `0 / 1 / 2` | `1`；每个网格单元格左右各几列，计入可用宽度 |
| `table.colors.border`、`table.colors.rowRule` | `"mdCodeBlockBorder" / "mdHr" / "mdQuoteBorder" / "muted"` | 均为 `"mdCodeBlockBorder"`；前者包括外框、列及表头下沿，后者只管数据行间线 |
| `table.colors.headerText` | `"mdHeading" / "accent" / "text"` | `"mdHeading"` |
| `table.colors.headerBg` | `"selectedBg" / "toolPendingBg" / "none"` | `"selectedBg"`；none 不铺底色，其余取当前 Pi 主题角色 |
| `math.mode` | `"streaming" / "final" / "off"` | `"streaming"`；控制公式成像时机，不修改数学源码 |
| `mermaid.fallback` | 布尔 | `true`，允许既有插件分支处理宿主转换后剩下的围栏。不是原生引擎选择器，不覆盖 Pi 的原生配色或强制出图；只在原生策略允许的阶段兜底；离线约束见下文 |

每个存在的文件都必须有数值 `schemaVersion: 1`；其余键都可省略，可只有版本。不做字符串/布尔转换，不将 null 当“忽略”。对象逐叶覆盖，未知字段/版本、数组、错误类型及非法枚举均拒绝。`$schema` 是可选的编辑器提示，不参与合并也不被获取。偏好应是普通文件，每份最多 64 KiB；不通过链接或特殊文件读其他路径。

### 可选后端与离线

- Mermaid 兜底沿用已安装/已缓存的 beautiful-mermaid；**非离线**且未禁用时，首次遇到合格围栏、依赖缺失才可能在专用缓存运行既有的 npm 安装。fallback=false 连加载器也不启动；不控制其他插件或 Pi 原生转换器。
- CJK 公式字形先用系统/缓存字体，非离线时按需取既有 Noto 资源，校验大小和 SHA-256 后放入字体缓存。打包的 MathJax 本身不需要下载。MathJax 排版失败时，非离线路径可能调用本地 TeX；继承的 Tectonic 会先用 `--only-cached`，失败可重试取包。
- **Fork 的离线否决**：`PI_OFFLINE=1` 或 Pi 的 `--offline` 禁止上述 npm/字体下载，并停用外部 TeX（本地 TeX 发行版也可能自动装包）。冷缓存退回源码/文本或系统字体，不补装；已热的 JS、字体、内置 MathJax 可用。这不是给其他插件提供网络沙箱。普通在线会话要单独关闭三条继承路径可设 `PI_BODY_RENDER_MERMAID_INSTALL=0`、`PI_BODY_RENDER_FONT_DOWNLOAD=0`、`PI_BODY_RENDER_TEX=off`。这些是后端限制，不覆盖任何 JSON 偏好。

## 命令与诊断

- `/body-render config`：上次读取的两个路径、各层是否合法/缺失，临时覆盖列表及每个值的来源。不是写盘或隐式重新读取。
- `/body-render status`：插件版本和已核验来源、当前主题、正文方法是否挂接与是否观察过富正文、代码/表格/数学有效偏好、图像协议与实际适配、原生 Mermaid 策略及最近路径、缓存代次与模型隔离已测范围。**有偏好不等于已接管**；inactive 时只列目标值，其他所有者输出 Unknown。
- `/body-render doctor`：同一运行报告加上逐叶来源、文件路径/错误、缓存及后端离线限制。语法错误只取解析器提供的数值坐标，字段错误只定位到受信 Schema 路径，不回显原文件或后端 stderr。识别不到实际所有权即 Unknown，不扫描 Zentui 开关，也不把协议可用说成物理屏幕已经出图。
- `lines on/off/reset`（前缀均为 `/body-render`）：显式临时覆盖/删除行号覆盖。reset **不是**写回产品默认，而是露出下层有效值。`lines` 仍可切换。`on/off`、`math:streaming|final|off`、`mermaid` 也都是临时偏好；`clear-cache` 不改 JSON。
- `rows none/between/reset`：仅在内存切换行间线或恢复下层设置。留白和颜色按 JSON 逐叶覆盖，不在命令里另建调色板。网格装不下仍用 P1 的卡片，不在卡片内加线或网格底色。
- 修改有效偏好会推进渲染代次并重画，不复用旧行号边栏与按钮几何。无论哪一层设为 enabled，都不能越过原版/重复实例互斥、宿主方法检查、图像/选区能力检查或模型隔离边界。

## 何时重新读取、失败会怎样

| 边界 | 持久层 | 临时层 |
|---|---|---|
| 冷启动/进程重启 | 重新校验 shared + local，两者都不在则取 defaults | 空；不在进程间传递 |
| /new、恢复、fork | 重读；用新的有效快照；若文件变坏且本进程同一入口/agent-dir 有上一份有效快照，可保留旧持久值 | 清空，不跨会话带入 |
| 成功 /reload | 以新快照整体替换，哪怕两份文件未变 | 清空 |
| 失败 /reload | **整笔拒绝**，不混用“一半新、一半旧”。有上次有效快照则保持原先实际显示；冷启动无有效快照则不挂接 | 失败的 reload 保留上次有效临时值；冷无效时 on 也不能强开 |

Pi 会在 reload/会话替换时重建扩展实例；仅在替换事件做一次性、按包入口与 agent-dir 隔离的内存交接，只传已验证的显示标量/来源，不传消息或原文件。若一次跨构建热更新带来的旧快照缺少新叶键，它不算完整的 last known good；磁盘也无效时退回宿主，不拼凑半份配置。旧**合法** v1 JSON 不受影响，新键从 defaults 补齐。quit/重启不做磁盘恢复。doctor 对无效文件显示其状态，保留旧值时明确标为 **last known good**；修正外部 JSON 后执行 Pi 的 `/reload`。插件不创建、迁移或修复用户 JSON。
