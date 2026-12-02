# FairyGUI 拼装器手册

面向「用 `fairyui_*` 工具生成/修改 FairyGUI 工程，并用 XML 补齐工具覆盖不到的部分」的工作手册。

**资料目录**：`{{RESOURCE_DIR}}`
- `references/*.md`：12 份按需加载的专项参考（XML 语法、元素、扩展组件、齿轮、关联、资源包、动效、Unity 运行时、工具对照、官方文档/案例补充）
- `templates/*.md`：28 个预制动效模板
- `THIRD-PARTY.md`：上游归属（skill-fgui，MIT）

## 0. 先判断读什么

| 任务 | 读取 |
| --- | --- |
| 只是拼界面 / 改布局 | 本文 §1–§4 即可 |
| 写或改组件 XML 细节（属性名、默认值） | `references/notes.md` + `references/elements.md` |
| 组件根节点、滚动容器、遮罩、点击测试 | `references/component_structure.md` |
| Button/Label/ProgressBar/Slider/ComboBox/ScrollBar/Tree | `references/components.md` |
| 控制器、齿轮 | `references/gear.md` |
| 关联（自适应） | `references/relation.md` |
| `package.xml`、九宫格、图集、JTA、字体、音效 | `references/resources.md` |
| 动效（Transition） | `references/transition.md` |
| 要挑现成动效 | `references/transition_templates.md` → 只读选中的 `templates/<名字>.md` |
| Unity 侧代码（UIPackage/Window/虚拟列表/扩展类） | `references/unity_runtime.md` |
| 工具 ↔ XML 字段对照 | `references/tooling.md` |
| 编辑器操作面、官方案例结构契约、运行时契约、真实踩坑 | `references/official-notes.md` |

不要预读全部资料；按上表一次只读需要的那份。

## 1. 第一原则

1. **名字就是契约**：子元件名（`title`/`icon`/`bar`/`grip`/`frame`/`closeButton`/`list`/`indent`/`expandButton`）、控制器名（`button`/`c1`/`expanded`/`leaf`）、过渡名（`t0`）都被运行时代码按字符串引用；改名等于改代码。
2. **布局用宽高，效果用 Scale**：九宫格与关联只在改宽高时生效；Scale 是整体缩放，九宫格失效、组件内关联不生效。
3. **匿名件占索引**：`name` 等于 `id`（`n0`/`n17`）的节点不生成 C# 字段，但占 `GetChildAt(i)` 索引；在中间插匿名底板会让后面所有字段位移，必须重跑 `fairyui_sync_views`。
4. **九宫格只在 `package.xml`**：图片资源行写 `scale="9grid" scale9grid="x,y,w,h"`（左、上、右边距、下边距）；组件节点上写 `scale9grid` 无效——`fairyui_build` 的节点 `scale9grid` 参数会帮你写回资源行。
5. **动效延迟补间必须锁起始帧**（见 §5，插件会强制补）。

## 2. 工程与文件模型

```
<工程>.fairy
assets/<包名>/package.xml            # 资源清单：id/name/path/exported/scale9grid
assets/<包名>/<子目录>/<组件>.xml     # 每个组件一个 XML
assets_<分支>/…                       # 分支差异内容
settings/                            # 适配、发布配置
```

- `ui://<包名>/<资源名>`（代码侧）与 `ui://<8位包id><资源id>`（编辑器/发布数据）等价。
- 导出 `exported="true"` 影响：跨包引用、代码动态创建、**编辑器发布器生成视图类**。同包 `src`/`defaultItem` 引用不需要导出；列表项常不导出；窗口内容组件必须导出。（`fairyui_sync_views` 是按请求生成，不受导出限制——这与编辑器发布器不同。）
- 组件 XML 顺序固定：`<component>` → `<controller>*` → `<displayList>` → 扩展尾元素（`<Button/>`）→ `<transition>*`。
- 没有 `<inputtext>`/`<tree>`/`<window>`/`<button>` 标签：输入框是 `<text input="true">`，树是 `<list treeView="true">`，窗口靠命名约定。

## 3. 工具流程

| 工具 | 用途 |
| --- | --- |
| `fairyui_inspect` | 看包/组件/扩展类型/控制器/齿轮/动效（`details:true`） |
| `fairyui_asset_sheet` | 图片缩略图总览，按名选素材 |
| `fairyui_mockup_grid` | 示意图坐标网格 |
| `fairyui_ocr` / `fairyui_crop` / `fairyui_annotate` / `fairyui_palette` | 取文案与字号 / 局部放大 / 标候选区 / 取色 |
| `fairyui_build` | 按 spec 生成或覆盖组件（含 `transitions`、`previewPages`），返回 `indexChanged` |
| `fairyui_transition` | 读写/删除动效；按模板生成动效 |
| `fairyui_diff` / `fairyui_overlay` | 预览与示意图的量化差异 / 叠框核对 |
| `fairyui_sync_views` / `fairyui_check_views` | 生成 / 校验 C# 视图类 |
| `fairyui_template` | 建扩展模板（Button/Label/ProgressBar/Slider/ComboBox/Tree/Window） |
| `fairyui_conventions` / `fairyui_lint` / `fairyui_package_create` | 规范读写 / 命名检查 / 建包 |
| `fairyui_guide` | 返回组件识别对照表、节点类型与规范速查 |
| `fairyui_open` | 用编辑器打开工程 |
| `fairyui_mcp` | 安装/体检/移除可选的 fgui-agent-bridge MCP（`mcp__fgui__*`） |

标准流程：

1. 量图：`fairyui_mockup_grid` → 需要时 `ocr`/`crop`/`palette`。
2. 摸底：`fairyui_inspect`（`details:true`）确认模板、扩展类型、控制器、已有动效。
3. 生成：`fairyui_build`（`extention` 按需、`previewPages` 看多态、`transitions` 带动效、批量用 `components`）。
4. 看预览：`read_image`；不满意用 `diff`/`overlay` 定量调整。
5. 覆盖后若 `indexChanged` 非空 → `fairyui_sync_views` → `fairyui_check_views`。
6. 编辑器复核/发布：`fairyui_open`，或已接入 MCP 时用 `mcp__fgui__fgui_*`（需要编辑器打开工程）。

> 另一条路：`mcp__fgui__*`（fgui-agent-bridge）直接驱动**正在运行的编辑器**，适合改属性、动效、保存验证、发布；`fairyui_*` 是离线读写 XML 并生成视图类。两者可以并用，但同一文件不要同时改。

## 4. 布局与组件速记

- 扩展组件子件：Button/Label → `title`/`icon`；ProgressBar → `bar`/`bar_v`/`title`/`ani`；Slider → 再加 `grip`；ScrollBar → `arrow1`/`arrow2`/`grip`/`bar`；ComboBox → 自身 `title`/`icon` + `dropdown` 组件内的 `list`。
- 列表：`layout`（column/row/flow_hz/flow_vt/pagination）、`selectionMode`、`overflow`（滚动的列表才能虚拟化）、`defaultItem` 必须 `ui://`；选择控制器的页数 ≥ 项数，item 必须是 Radio 按钮。
- 树：`<list treeView="true" indent="15" clickToExpand="1">`；item 需要 `expanded`/`leaf` 控制器与 `indent`/`title`/`icon`/`expandButton`。
- 窗口：内容组件里放 `frame`（`extention="Label"` + `initName="frame"`），frame 内 `closeButton`/`dragArea`/`contentArea`。
- 控制器：`<controller name="x" pages="0,页名,1,页名" selected="0"/>`；`动作` 可在切页时播动效。
- 齿轮：`gearDisplay`/`gearDisplay2`/`gearXY`/`gearSize`/`gearLook`/`gearColor`/`gearText`/`gearIcon`/`gearAni`/`gearFontSize`；`values` 用 `|` 按页分列，`-` 表示该页不改。
- 关联：`<relation target="节点名或空" sidePair="left-left,width-width"/>`；`target` 空 = 相对父组件；`%` 后缀 = 百分比。

更多属性与默认值查 `references/elements.md` 和 `references/components.md`。

## 5. 动效（Transition）

```xml
<transition name="t0" frameRate="30" autoPlay="true" autoPlayRepeat="-1">
  <item time="0" type="Alpha" target="n_title" tween="false" value="0"/>
  <item time="0" type="Alpha" target="n_title" tween="true" startValue="0" endValue="1" duration="6" ease="Sine.Out"/>
  <item time="5" type="XY" target="n_title" tween="true" startValue="100,-50" endValue="100,0" duration="10" ease="Back.Out"/>
</transition>
```

- 类型：`XY`/`Size`/`Scale`/`Rotation`/`Alpha`/`Pivot`/`Skew`/`Color`/`ColorFilter`/`Visible`/`Animation`/`Transition`/`Sound`/`Shake`/`Text`/`Icon`。
- `frameRate` 决定 `time`/`duration` 的换算（30 → 30 帧 = 1 秒）；不写按编辑器默认。
- **最高优先级规则**：`time > 0` 的补间，必须在 `time=0` 用一条 `tween="false"` 的同 target+type 关键帧把属性锁成 `startValue`，否则延迟期间元素会以静止态闪现。`fairyui_transition` 和 `fairyui_build(transitions)` 会自动补这条锁帧并在返回值里列出。
- 退场/重播动效建议在 `time=0` 归一化起始态（Alpha=1、Scale=1、原坐标），避免承接入场残留。
- 动效播完停在最后一帧；要复原需在末尾补一帧把属性设回初值。
- 播放/钩子：代码从**承载 transition 的组件**调 `GetTransition("t0").Play()` / `.SetHook(label, cb)`。

**用模板**：

```
fairyui_transition { action: "apply-template", template: "slide_up", component: "XxxPanel", target: "panelComp" }
```

模板名见 `references/transition_templates.md`（入场 6 / 退场 5 / 循环 5 / 特效 5 / 单组件 7）。`apply-template` 会自动做两件事：把 `TARGET_ID` 换成你给的节点、把模板里的 XY 关键帧按该节点的实际 `xy` 重锚定（模板存的是相对原点坐标，直接贴到别的位置会瞬移）。`adaptPosition:false` 可关闭重锚定；`frameRate` 或 `name` 也可覆盖。若手工复制模板 XML，则要自己换算坐标。

## 6. 发布与视图类

- 动画与位图字体不支持纹理分页；Unity 扩展名固定 `bytes`；Unity 不要开 `压缩PNG`；TTF 不随包发布，需手动放到引擎并注册。
- 视图类：组件导出 + 至少一个改过名的子件才生成；基类由 `extention` 决定；字段名 = 子件 `name`；`GetChildAt(i)` 用显示索引（匿名也计数）；控制器按声明顺序。
- 使用：先 `XXXBinder.BindAll()`，实例用 `CreateInstance()`；扩展类用 `UIObjectFactory.SetPackageItemExtension`，必须早于第一次创建。
- 本插件：`fairyui_sync_views` 输出 utf-8-sig + CRLF 到 `<工程>/../Code/Game/Scripts/UI/View/<包名>/`（`codeRoot` 可覆盖）。

## 7. 常见坑

1. 覆盖已有组件会重写显示列表；不在 spec 里的手写节点会丢。`extention`、扩展尾元素属性（`Button mode`、`ComboBox dropdown`）、根节点 `initName`/`mask`/`opaque`/`hitTest` 以及已有 `<transition>` 会被保留；要保住旧节点就把它写进 spec，或改用 `mcp__fgui__fgui_*` 增量修改。
2. 中间插匿名底板 → `indexChanged`，不重生成视图类就运行期取错节点或类型转换崩溃。
3. `defaultItem` 写组件名/文件名往往不生效，必须 `ui://`。
4. `autoClearText` / `autoClearItems` 为 true 时发布即清空，示例数据只用于预览。
5. 跨包实例的 `pkg` 是**包 id**；工具里写 `包名/元件名` 会自动换算。
6. 装载器 `url` 只有两种命运：`ui://` 走包内，其它走 `Resources.Load`；混用表现为"图标空白但不报错"。
7. 滚动列表要虚拟化，列表节点必须 `overflow=scroll`，顺序是 `SetVirtual → itemRenderer → numItems`。
8. 关联不等于对齐：它只保持既有距离，初始位置仍要自己摆。
9. 预览是 GDI+ 近似：列表/树画占位框，跨包组件会递归展开；最终以编辑器/运行库为准。
