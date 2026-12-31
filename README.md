# 马赛克工坊

双击 `index.html` 即可在浏览器里打开。页面内置窗光下的手写示例，默认在横跨光带的几行字上铺好贴片。页面无需安装依赖，照片在浏览器内处理和导出。

页眉显示当前加载的渲染版本。更新版本时，同步修改 `mosaic.js` 的版本号与 `index.html` 静态资源地址中的版本参数。

## 使用方法

1. 点击「上传照片」，或把照片拖到画布。新照片默认以「局部涂抹」打开，起初只显示原图。
2. 从「材质」的分类下拉选择要铺设的效果。默认选中拼豆，当前材质的小样和名称显示在所属分类内。展开下拉可查看其他材质的小样。用「笔刷」画出要覆盖的区域。也可以擦除、撤销或重做。想把效果应用于整张照片时，选择「整张图片」。
3. 默认的「原图取色」会提取照片本身的重点色。「固定 · 蓝墨」使用预设的纸白到靛蓝色阶。「重点色强度」管颜色的鲜明程度，「跳色幅度」管颜色在附近圆环间的错落程度。「底图透出」调节圆孔和缝隙里原图的可见程度。设为 0% 时，这些位置显示附近的主底色和细纹。贴片实体始终盖住下方笔画。点击「看原图」对照。
4. 图片下方可点击「全屏」，再点一下图片回到编辑页。点击旁边的「导出 PNG」即可保存图片。全屏预览和导出沿用原图比例，最长边保留到 4096 像素。

在 iPhone 或 iPad 上，点击「导出 PNG」→「保存到照片」，再在系统分享菜单里选择「存储图像」。网页需要通过 HTTPS 才能使用系统分享。也可以长按导出预览图保存，或下载 PNG 文件。

「拼贴材质」有带孔圆环的拼豆、圆角六边形的釉面瓷片和中孔六边形凹面的亮片。「宝石与珠光」有正放的方形宝石、平底半珠珍珠和珠光圆角方片贝壳。「立体材质」有近圆的水珠、三缕同色玻璃芯的弹珠、五瓣折纸花。「卡通人物」有卡通头像和比奇堡居民。

釉面瓷片用同色浅纹和边缘积釉保留釉色深浅，迎光侧有短弧反光。贝壳的彩光沿正放方片的层纹分布。亮片的六块斜面与浅底分别反射虚拟柔光箱，光向沿用照片的受光估计。弹珠的朝向由坐标固定，球面折射覆盖区域的平滑底色，背光侧有接触阴影和透光亮边。珍珠的蓝粉珠光随弧面受光转移，投影收在半珠的接触边缘。折纸花沿用参考图的五瓣轮廓、方向和折痕，纸片随原图光向出现明暗差，强光下浅色纸面更接近白色。水珠的珠心透出处理过的底色，珠底的白亮折光贴着暗侧接触阴影。

「宝石」采用正放的切角方形阶梯切工，红宝石和祖母绿实拍提供体色与反光参考。单元颜色沿用照片色板，晶体内路径较长和接到环境光较少的位置颜色更深，表面局部反光较浅。

「卡通头像」把 45 个独立头像按各自比例居中排齐，排布时避开周围四格内的相同头像。中性底色保留角色原色，有色底使用当前格子跳色后的颜色混入头像体色。附近底色的深浅和照片光线共同影响明暗。补绘后的头像贴片集中存放在 `assets/cartoon-heads.js`。

「比奇堡居民」使用有二维原图的全身转制贴片，保留原图轮廓、配色和神态。相同居民只收一版。母子鱼按原画的牵手姿势占同一格。款数足够时排布避开相邻同款。同一单元大小下，比奇堡贴片使用较大的绘制比例，便于辨认全身动作。

切好的独立人物素材存放在 `assets/character-sprites/`。其中 `bikini-bottom/` 存放全身居民，`cartoon-heads/` 存放卡通头像。每款是可直接用于生成图集的透明 PNG，网页继续载入内嵌图集。主角的二维透明抠图位于 `bikini-bottom-main-2d/`。九位主角直接使用原色二维单图作为点缀，整张照片选零到三组，每位角色最多出现一次。缩放预览、改取色或导出时沿用同一组落点。

桌面快捷键为 B（笔刷）、E（擦除）、Ctrl/⌘+Z（撤销）及 Ctrl/⌘+Shift+Z（重做）。单元大小按相对比例计算，不同分辨率下的排布一致。贴片按各自的实体轮廓紧密铺排，方片边缘靠拢，圆弧和切口处保留由形状产生的缝隙。

## 效果如何生成

网格内对原照片做多点取样。原图取色会寻找相对底色更饱和的像素，同一片区域优先聚合相近色相，并根据原照生成优化后的重点色与底色色板。跳色时会在邻近的一两格借色，也会在原有色块内穿插浅色。落点按网格坐标固定，反复预览和导出结果一致。

色板提供基准色。重点色的处理保留较近的色调，过渡色从基准色延伸出更多深浅、饱和度与冷暖变化，再叠加受光效果。检测到规则条纹和小块棋盘式重复时，会错开部分圆片。排色也会避开相邻重复和隔一格交替。纯白片保留原有取色和反光。

跳色幅度较高时，一部分紧贴笔画的重点片会移到邻近圆片，纵横相连的高对比片则会错开深浅。整体颜色走势仍来自原图。

覆盖区域的底色从较浅的原图样本估算，在邻近样本间平滑插值。底色沿笔刷范围铺设，保留原照片中成片的亮区和阴影。

贴片的受光来自对原图底色亮度的局部估计，取样时降低笔画和纸纹对光影的影响。亮度场同时控制片面柔反射、外圈亮边和孔壁内缘，少量浅色贴片采用反射率更高的珠光材质。反光方向根据照片内的大范围明暗和附近亮度梯度做近似。

强受光区的浅色片中会错落分布少量白亮片。跳色幅度越高，容易看到的白亮片越多。已识别的重点色圆片保留原来的色系。

识别重点色时，会根据附近的曝光补偿色差。渲染保留颜料色，暗处的墨色会变暗，亮处的反光由片面和内外圈承担。少量近白珠光片来自底色区域。

亮底上确认到的细笔画会留下部分重点色落点。提高跳色后，旁边的圆片仍可错落分布，笔画大致走向仍可看见。

直射光下的浅色片保留片面与亮边的亮度差，背光侧带有窄而柔和的接触阴影。阴影会带一点片材的透色。

## 接入新材质

`mosaic.js` 根据原照生成共用色板、排布、底色与受光数据。切换材质时沿用这份准备结果，预览和 PNG 导出使用同一个材质渲染器。

各材质在 `materials/` 中实现，在 `index.html` 载入后加入 `materials.js` 的对应分组。填写名称和 `renderer.drawTile(ctx, tile)` 就能启用材质。每个单元会收到取好色的 `color`、网格坐标 `col` 和 `row`、以画布像素计的单元尺寸 `width` 和 `height`、受光信息 `light` 以及跳色比例 `variation`。渲染器负责形状、厚度、透明度、反光和阴影。若修改画布的状态，应在同一个单元内恢复。

可选的 `renderer.chooseSurface(tile)` 用于确定高光或透光等表面效果。返回的 `surface` 会传回绘制函数，其中 `lockTone` 可保留某个单元的原色，`opacityBoost` 可提高该单元的覆盖度。`preview(palette)` 可调用 `Mosaic.materialTools.makeMaterialSample(spriteFor, palette, { layout, scale })` 生成材质小样，排布和缩放参数可省略。小样先显示默认配色，画布色板就绪后使用「共用色板」中的颜色。

拼豆、亮片、宝石、贝壳、水珠、珍珠、弹珠、折纸花和卡通头像按方格排齐。宝石用 `renderer.pitchScale` 保留斜放时已有的单颗边长。设置 `renderer.layout` 为 `"staggered"` 时，相邻两排横向错开半格，缩短排距。`"diagonal"` 布局适用于对角竖放的方形片材，排距是半格。排距变化后按实际落点取色与判断笔刷覆盖，继续共用同一张照片的色板和底纹。材质用 `tile.centerX` 和 `tile.centerY` 确定落点。

透明材质可设置 `renderer.usesUnderpaint` 读取单元附近的平滑底色和亮度梯度。`materialTools.drawMaterialSprite` 接收独立的实体轮廓，遮盖底色在实体下保留，孔洞和投影仍允许底图透出。可选的 `renderer.drawShadow(ctx, tile)` 会在所有片面绘制前铺好投影，避免阴影盖到邻近材质表面。

## 内置示例

`assets/notebook.js` 内含通过内置 ImageGen 生成并校正为浅米白纸色的 JPEG，嵌入脚本以支持双击直接打开页面。

生成提示：

> Photorealistic 4:3 overhead photograph for testing image-based lighting. A single cream ruled notebook page with six or seven lines of dark indigo cursive handwriting fills almost the entire frame. A broad diagonal shaft of warm white window sunlight crosses the middle of the very same page from the upper left toward the lower right, covering one third of the page. Several horizontal lines of dark blue handwriting extend continuously through both edges of the bright stripe into cool dim shade. One clearly delineated, gently feathered edge along either side of the broad light patch; paper fibers and ink are visible in both light and shadow, keep highlight exposure below solid white. Keep the lighting contrast substantial and realistic with no deep black areas. Overhead, neutral photographic white balance, natural aged ivory paper, calm editorial photography. The writing runs across the page and stays away only from the exterior edges. No beads, no sequins, no decoration, no props over the page, no logo, no watermark.

### 纸色编辑提示

> undefined
