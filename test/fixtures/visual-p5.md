# P5-START · 地图册校样 / The Pocket Atlas

这是一份固定的合成校样。A 和 C、历史回放和实时输出，读的是同一份 Markdown。Please check how English words, 中文标点、é 和组合 Emoji 👩‍💻 stay together when a long sentence crosses the right edge of the terminal.

## 1. 排版与路线

- 编辑路线
  1. 在宽窗口对齐字列。
  2. 缩小窗口，对照下面两项：
     - [x] 表头和第一行之间只有一道横线
     - [ ] 核对窄屏卡片与源码复制
- 下一站：`maps/山海/atlas.json`

> 折页上画的路线，不是原稿上的字。Display is not source.

提示块：

> [!NOTE]
> 对比时请保持同一窗口、同一字体和同一份样本。

### P5-TABLE · 六条校记

| 编号 | 文稿 / path | 校记 | 结果 |
| :--- | :--- | :--- | ---: |
| A1 | `src/地图/山脊/atlas-index.ts` | 中文与 English 混排，测量单元格的软换行，而不是把第二段文字误判成新的一行。 | ✅ |
| A2 | `workspace/field-notes/season-04/ridge-trail/north-pass/elevation-profile.json` | A long path without spaces; follow its continuation down the very same logical row. | 🧭 |
| B1 | `图例/组合字/é.txt` | 👩‍💻 and 🇨🇳 share this narrow column with **bold text** and `inline_code()`. | 待核 |
| B2 | `maps/湖心/坐标.csv` | 湖边的说明特别长，缩窄终端时应该在目前这一行内部折叠，不能多画一道分隔线。 | ✅ |
| C1 | `archive/checks/v2/notes.md` | 两条相邻记录用同一种宽度计算，观察横线是否落在每个竖直边框的交点。 | ❌ |
| C2 | `out/atlas.json` | Last row: exactly one bottom border, with rounded corners. | 结束 |

## 2. 源码校样（只复制，不执行）

### TypeScript

```typescript
type Station = { label: string; metres: number };
const ridge: Station[] = [
  { label: "北坡", metres: 72 },
  { label: "湖岸", metres: 18 },
];
const longPath = "catalogue/illustrations/北坡/field-notes/season-four/sections/appendix/elevation/edition-three/very-long-profile-for-testing-the-code-wrap-marker.json";
function describe(s: Station): string {
  const unit = "m";
  return [s.label, s.metres, unit].join(" ");
}
const labels = ridge.map(describe);
console.log(longPath, labels);
```

### Python

```python
from fractions import Fraction

def profile(samples):
    total = sum(samples)
    if total == 0:
        return []
    return [
        Fraction(value, total)
        for value in samples
    ]

print(profile([2, 3, 5]))
```

### Bash

```bash
#!/usr/bin/env bash
set -eu
labels=(ridge lake plain)
number=0
for label in "${labels[@]}"; do
  number=$((number + 1))
  printf 'station %s: %s\n' "$number" "$label"
done
if [ "$number" -eq 3 ]; then
  printf '%s\n' 'atlas complete'
fi
```

### JSON

```json
{
  "edition": "校样",
  "stations": [
    {
      "label": "北坡",
      "metres": 72
    },
    {
      "label": "湖岸",
      "metres": 18
    }
  ]
}
```

## 3. 图稿

### P5-FLOW · 分支与节点填充

```mermaid
flowchart TD
  A[Draft] --> B[Measure]
  B --> D{Fits?}
  D -->|yes| S[Success]
  D -->|no| F[Failure]
  F --> R[Revise]
  R --> B
  S --> Z[Print]
  classDef start fill:#d9e8ff,stroke:#24559a,color:#182840
  classDef check fill:#ffe5a4,stroke:#946300,color:#453000
  classDef good fill:#b9e9cc,stroke:#287940,color:#173e29
  classDef bad fill:#f6bcc6,stroke:#903856,color:#40202e
  class A start
  class D check
  class S good
  class F bad
```

### P5-SEQUENCE · 改图往返

```mermaid
sequenceDiagram
  participant E as Editor
  participant A as Atlas
  E->>A: Submit
  A-->>E: Proof
  E->>A: Accept
  A-->>E: Done
```

## 4. 数学校样

行内 Copy 对照（只选公式）：$\sqrt{73}$。对应的 Markdown 包括两侧的美元符号。

矩阵：

$$
M=\begin{pmatrix}1 & 2 \\ 3 & 4\end{pmatrix}
$$

积分与分式：

$$
\int_0^1 \frac{x^2}{2}\,dx=\frac{1}{6}
$$

### P5-END · 本次校样完
