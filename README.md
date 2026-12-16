# 拼豆工坊

双击 `index.html` 即可在浏览器里打开。页面内置蓝墨手写示例，无需安装依赖。处理和导出都在浏览器内完成，照片不上传。

## 使用方法

1. 点击「上传照片」，或把照片拖到画布。上传后默认显示整图效果。
2. 只想盖住一段文字或某个区域时，切换到「局部涂抹」，再用「笔刷」画出覆盖区。可以擦除、撤销或重做。
3. 默认的「原图取色」会提取照片本身的重点色。「固定 · 蓝墨」使用预设的纸白到靛蓝色阶。「重点色强度」管颜色的鲜明程度，「跳色幅度」管颜色在附近圆环间的错落程度。点击「看原图」对照。
4. 点击「导出 PNG」。导出沿用原图比例，最长边保留到 4096 像素。

桌面快捷键为 B（笔刷）、E（擦除）、Ctrl/⌘+Z（撤销）及 Ctrl/⌘+Shift+Z（重做）。豆粒大小按相对比例计算，不同分辨率下的排布一致。

## 效果如何生成

网格内对原照片做多点取样。原图取色会寻找相对底色更饱和的像素，同一片区域优先聚合相近色相，并让重点色和底色分别生成色板。跳色时会在邻近的一两格借色，也会在原有色块内穿插浅色。落点按网格坐标固定，反复预览和导出结果一致。浅色贴片有暖白、冷灰和低亮度变化。贴片的圆心透出底图，表面按细微倾角变化反光，亮边集中在贴片上。

## 内置示例

`assets/notebook.js` 内含通过内置 ImageGen 生成的 JPEG，嵌入脚本以支持双击直接打开页面。

生成提示：

> Create a photorealistic horizontal 4:3 demo photograph for a bead-mosaic photo editor. Close overhead view of a cream ruled notebook, filling the frame, resting on warm pale wood. The notebook is turned roughly 8 degrees counterclockwise. Blue-violet fountain-pen handwriting runs across the paper in seven evenly spaced lines, thick enough to sample for a mosaic. The handwriting is natural French cursive about a quiet afternoon. A navy fountain pen sits diagonally near the far right, a small grey soft shadow falls at the left edge, and delicate daylight reveals the warm paper fibers. Top-down editorial still life, calm neutral ivory and deep indigo. The handwriting block occupies the center and lower-middle, approximately x 16–81%, y 27–79% of the frame. Keep the page under the handwriting continuous and roughly rectangular. No beads, no mosaic, no logo, no watermark, no added typography.
