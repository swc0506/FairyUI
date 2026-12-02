# 第三方资料归属

`skills/references/` 与 `skills/templates/` 下的文档改写自开源项目 **skill-fgui**：

- 上游：https://github.com/zhushaojun65/skill-fgui
- 许可：MIT
- 版权：Copyright (c) 2026 TheLoneCoder

本插件做了以下修改：

1. 合并进 `dsh-fairyui` 的 `fairygui` skill，作为按需加载的 references / templates（入口 `skills/fairygui.md` 负责路由）。
2. `references/notes.md`、`references/resources.md` 做了两处措辞修正：节点 `id` 的唯一性范围（组件内）与 `scale9grid` 四元组含义（x,y,w,h = 左/上/右边距/下边距）。
3. 新增 `references/tooling.md`（工具与 XML 字段对照）与 `references/official-notes.md`（FairyGUI 官方编辑器文档与官方 Unity 示例的补充结论），这两个文件不是上游内容。
4. 模板文件未改动内容，仅随仓库分发。

上游 MIT 许可证全文：

```
MIT License

Copyright (c) 2026 TheLoneCoder

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
