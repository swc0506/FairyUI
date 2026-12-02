# 工具 ↔ XML 对照

本插件离线读写 FairyGUI 源工程；下表说明每个工具落到的 XML 字段，便于在工具覆盖不到时手工补齐，或反过来用工具替代手改。

## fairyui_build

| 参数 | 落到 XML |
| --- | --- |
| `component`、`folder` | `<package>.xml` 的 `<component name path exported>` + 磁盘路径 |
| `width`/`height` | `<component size="w,h">` |
| `extention` | `<component extention="…">` + 尾部 `<Extention/>`；省略则保留磁盘已有值 |
| `controllers` | `<controller name pages="0,页名,1,页名" selected="n"/>` |
| `scroll` | 根属性 `overflow`/`scroll`/`scrollBar`/`margin`/`clipSoftness` |
| `nodes[]` | `<displayList>` 子元素 |
| `nodes[].gears` | 子元素 `<gearDisplay|gearXY|gearSize|gearLook|gearColor|gearIcon|gearText|gearFontSize|gearAni/>` |
| `nodes[].relations` | 子元素 `<relation target sidePair/>` |
| `nodes[].scale9grid` | **写回 `package.xml` 的图片资源行**：`<image scale="9grid" scale9grid="l,t,r,b"/>` |
| `transitions` | `<transition name …>` 块（见下） |
| `previewPages` | 只影响预览，不写 XML |

**覆盖已有组件时保留什么**：`extention` 与扩展尾元素的属性（`<Button mode=…/>`、`<ComboBox dropdown=…/>`）、根节点上的 `initName`/`mask`/`reversedMask`/`opaque`/`hitTest`/`bgColor`/`designImage*`、以及文件里已有的 `<transition>` 块都会被保留；**不保留**的是显示列表里不在本次 `nodes` 中的节点（整段重写）。要保留旧节点就把它写进 spec，或改用 `mcp__fgui__fgui_*` 增量修改。

`transitions` 元素结构：

```json
[{
  "name": "t0",
  "frameRate": 30,
  "autoPlay": true,
  "autoPlayRepeat": -1,
  "items": [
    { "time": 0, "type": "XY", "target": "panelComp", "tween": true,
      "startValue": "-,300", "endValue": "-,0", "duration": 12, "ease": "Expo.Out" }
  ]
}]
```

- `target` 写**节点名**（工具会换算成元素 id），省略表示组件自身。
- `time > 0` 的补间会自动补一条 `time=0`、`tween="false"` 的锁帧；返回值 `insertedLocks` 列出补了哪些。

## fairyui_transition

| action | 行为 |
| --- | --- |
| `list` | 列出组件内所有 transition（名称 + 关键帧数） |
| `get` | 返回某个 transition 的完整 spec |
| `set` | 用 spec 新增/替换同名 transition（自动补锁帧） |
| `remove` | 删除同名 transition |
| `apply-template` | 读 `templates/<name>.md` 的 XML 片段，替换 `TARGET_ID` 后写入 |

`apply-template` 的可选覆盖：`name`（动效名，默认用模板里的）、`frameRate`（默认沿用模板）、`adaptPosition`（默认 `true`）。

- `TARGET_ID` 由 `target` 参数自动替换，不用手改。
- 模板里的 XY 关键帧存的是**相对原点坐标**（如"从 y=300 到 y=0"）；`apply-template` 会读取目标节点真实 `xy` 并整体平移，避免套到别处时元素瞬移。传 `adaptPosition:false` 可保留模板原值（例如目标节点本来就在原点）。
- 手工复制模板 XML 时不会有这层重锚定，需要自己按目标 `xy` 换算。

## 其它工具

| 工具 | 说明 |
| --- | --- |
| `fairyui_inspect` | 只读；`details:true` 额外解析 controllers / gears / transitions |
| `fairyui_sync_views` | 生成 `<工程>/../Code/Game/Scripts/UI/View/<包名>/<组件>.cs` |
| `fairyui_check_views` | 比对 XML 与 .cs：基类、字段集合、GetChildAt 索引、类型、控制器索引 |
| `fairyui_overlay` | 组件 XML 的节点框叠到示意图，输出矩形表 |
| `fairyui_diff` | 预览图 vs 示意图，输出 meanDiff / maxDiff / changedPct |
| `fairyui_lint` | 命名检查，`folder` / `components` 聚焦 |

## 与 MCP 工具的分工

接入 `fgui-agent-bridge` 后会出现 `mcp__fgui__fgui_*`（76 个）：

- **改正在运行的编辑器**（改属性、动效编辑、保存验证、发布、图片/字体导入）→ 用 `mcp__fgui__*`，前提是编辑器已打开该工程。
- **批量生成、离线改 XML、生成视图类、预览渲染** → 用 `fairyui_*`。
- 两边都会写同一个 XML 文件：编辑器开着时优先只用 MCP 改，避免编辑器保存覆盖掉磁盘上的离线修改。

### 接入管理

`fairyui_mcp` 负责这条连接本身：

| action | 用途 |
| --- | --- |
| `status` | 体检：uv/git、bridge 仓库与版本、`.venv`、工程与编辑器插件、bundle 与工具是否就绪 |
| `install` | 幂等安装（clone → uv sync → 装编辑器插件 → 生成并安装 `@local/fgui-mcp` 配置型 bundle → 等工具注册） |
| `uninstall` | 只移除 bundle，保留 bridge 与工程内插件 |
| `decline` / `undecided` | 关闭 / 恢复"是否安装 MCP"的建议 |

需要"编辑器配合"的操作（保存验证、发布、导入资源、改已打开文档）而 `mcp__fgui__*` 不存在时，先问用户是否安装 MCP，再执行 `fairyui_mcp action=install` 并传该工程目录。
