# 官方文档与官方案例补充笔记

> 本文件补充 `references/` 其余文档（源自 skill-fgui）未覆盖的部分：编辑器操作面、FairyGUI-unity 官方示例的运行时结构契约、以及真实项目的踩坑结论。
> 来源：FairyGUI 官方编辑器文档（39 页）与 FairyGUI-unity 官方示例工程（30 个示例 / UIProject 205 个组件）。

## 1. 编辑器操作面

- **打开项目**：欢迎窗「打开项目」选 `xxx.fairy`；2.x 老项目只能用「打开文件夹」。支持同时开多个项目。
- **工程结构**：`assets/<包>`、`assets_<分支>`、`settings`、`.objs`（内部数据，**不要进版本库**）、`<名>.fairy`。
- **资源库**：拖入素材即导入；`F2` 改名；右键「设置为导出」后其他包才可用；**粘贴只复制当前资源，粘贴全部才带依赖**；「查询依赖关系」可查引用与反向引用，并能在结果里替换。
- **显示列表**：顺序即 z-order（越靠下越靠前）；工具栏可临时屏蔽控制器/关联、隐藏、锁定——都只是编辑辅助，不影响运行时。
- **动效时间轴**：右键建时间轴、`创建 Tween`、`插入帧`（Ctrl+I）、`删除帧`（Ctrl+D）；帧可加 `Label` 供代码 `SetHook`；小红旗表示有标签。
- **测试模式**：可切控制器页、勾「适配测试」按设备/横竖屏预览；这里的适应屏幕设置**只用于测试**，运行时顶层组件尺寸要代码设置。
- **发布**：主工具栏发布（活跃包：焦点在资源库＝选中资源所在包，焦点在文档视图＝当前组件所在包）；「仅发布定义」不重建纹理集。
- **命令行发布**：`FairyGUI-Editor -batchmode -p <project.fairy> [-b 包名] [-t 分支] [-o 输出] [-logFile 日志]`。
- **偏好设置**：界面语言、发布按钮行为（当前包/改过的包/全部）、发布前自动保存；编辑器不区分 Ctrl 与 Command。
- **颜色空间**：编辑器默认 Gamma；引擎用 Linear 时半透明叠加会不一致，需要切 Linear 并重启（标题栏出现 `[Linear ColorSpace]`）。
- **辅助工具**：查找未使用资源、查找重复资源（按文件内容字节比较），合并重复会**删除**非保留文件。

## 2. 官方 Unity 示例的结构契约

| 示例 | 能力 | UI 侧硬性结构 |
| --- | --- | --- |
| Basics | 全控件总览 | 主界面控制器 `c1`；容器 `container` + gearXY(tween)；入口按钮放进名为 `btns` 的组 |
| Bag | 窗口 + 虚拟列表 + 自定义 Loader | 窗口 `BagWin`；列表 `overflow=scroll` + `defaultItem`；item 是 Button |
| VirtualList | 1000 项虚拟列表 | 列表 `overflow=scroll`；item 组件**不必导出**；itemRenderer 每次重设全部状态 |
| LoopList / Curve | 循环列表 | 单行/单列、`overflow=scroll`、`scrollBar=hidden`；item 为 Button + `icon`，`pivot=0.5,0.5` |
| TreeView | 树 | 列表 `treeView` + `indent` + `clickToExpand`；TreeItem 必须有 `expanded`/`leaf`/`button` 控制器与 `indent`/`title`/`icon`/`expandButton` |
| Emoji | 混排虚拟列表 + 富文本 + 弹层 | 两个 item 都要有 `msg`/`name`/`icon`；`itemProvider` 返回 `ui://` |
| Extension | 组件扩展类 + 入场动画 | `mailItem` 有 `timeText`、控制器 `IsRead`/`c1`、过渡 `t0` |
| ModalWaiting | 全局/窗口等待遮罩 | 两个等待组件要自己全屏；`TestWin` 需要 `frame` |
| PullToRefresh | 下拉刷新 | 列表必须挂 Header/Footer；Header 控制器 `c1` 四页；Header/Footer `overflow=hidden` |
| ScrollPane | item 横向滑动 | item 根节点 `overflow=scroll` + `scroll=horizontal`；复用时归零 `scrollPane.posX` |
| HeadBar | 头顶血条 | `pivot=0.5,1` + anchor；`blood`(ProgressBar)/`name`(richtext)/`sig`(loader) |
| Guide | 引导挖洞 | 组件 `mask` + `reversedMask=true`；高亮框名 `window` |
| Cooldown | 冷却遮罩 | Button 内 `icon`(loader) + `mask`(image, radial360) |
| TurnPage | 翻书 | `Book` 有 `pages`（含 `left`/`right`）、`frontCover`、`backCover`、`hotspot_*`；`Page` 有 `style` 控制器、`pn`、`model` |
| Joystick | 摇杆 | `joystick`(Button 内含 `thumb`)、`joystick_touch`(graph)、`joystick_center` |

## 3. 运行时契约（官方示例提炼）

1. 初始化顺序：`UIPackage.AddPackage` → `UIObjectFactory.SetPackageItemExtension`（必须早于第一次创建）→ `UIConfig.*` → `GRoot.SetContentScaleFactor`/`UIPanel.fitScreen` → 取 UI → 取子件。
2. `CreateObject` 出来的组件**不会自适应**：要 `MakeFullScreen()` 或 `SetSize(GRoot.inst.width, GRoot.inst.height)` + `AddRelation(GRoot.inst, RelationType.Size)`。
3. 虚拟列表三前提：列表 `overflow=scroll`、有 `defaultItem`、顺序 `SetVirtual → itemRenderer → numItems`；`numChildren` 只读，清空用 `numItems = 0`。
4. 列表"选择"其实是一个控制器：`selectionMode` + `selectionController`，控制器页数 ≥ 项数，item 必须是 Radio 按钮。
5. 树不用 itemRenderer，只有 `treeNodeRender`；`clickToExpand`：0 关 / 1 整行 / 2 只点展开按钮。
6. 窗口：`contentPane` 赋值时自动找 `frame`，再接管 `closeButton`/`dragArea`/`contentArea`；动画结束要 `OnShown` / `HideImmediately`。
7. `GLoader.url` 只看前缀：`ui://` 走包内（图片/序列帧/组件），其它走 `Resources.Load`。
8. 多语言：键是"包 id + 资源 id + 节点 id"，所以**节点 id 必须稳定**；`UIPackage.SetStringsSource` 必须在建 UI 前调用。
9. 过渡名大小写敏感，改子元件名会让过渡静默失效。
10. `sortingOrder` 只在同一父容器内比较；`GearBase.disableAllTweenEffect` 是全局开关，用完必须还原。

## 4. 真实项目踩坑

1. 对已有组件重 build 会整体重写显示列表——插件会保留 `extention`、扩展尾元素属性、根节点 `initName`/`mask`/`opaque`/`hitTest` 和已有 `<transition>`，但**不保留**不在 spec 里的旧节点。
2. 中间插匿名底板 → `indexChanged`；不重生成视图类就运行期取错节点或类型转换崩溃。
3. `defaultItem` 写成组件名/文件名往往不生效，必须 `ui://`。
4. `autoClearText` / `autoClearItems` 为 true 时发布即清空。
5. 跨包实例的 `pkg` 是**包 id**；编辑器里 `src`/`defaultItem` 用的也是 id 形式。
6. 九宫格只在 `package.xml` 的资源行，组件里写 `scale9grid` 无效（插件会帮你写回资源行）。
7. 动画与位图字体**不支持纹理集自动分页**，开自动分页后若被分到不同页会发布报错。
8. TTF 字体不随包发布，Unity 需 `FontManager.RegisterFont` 或放在 `Resources`/`Resources/Fonts` 下。
9. 预览是 GDI+ 近似：列表/树画占位框，跨包组件会递归展开；最终以编辑器/运行库为准。
