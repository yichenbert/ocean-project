# 海流图谱 · 第 8 组 C07

使用 Python 3 在项目目录运行 `python3 server.py`，然后在支持 WebGL 2 的浏览器中访问 http://127.0.0.1:8765/ 。端口占用时可改用 `python3 server.py 8800` 并访问对应端口。终端按 Ctrl+C 停止。所有运行资源均已打包，演示无需联网或安装第三方 Python 包。由于使用 ES 模块和二进制数据，请通过本地服务访问。

## 课堂演示

1. 初始视角对准亚太。拖动旋转，松手有惯性，滚轮或加减按钮缩放。暂停按钮只冻结粒子。
2. 从主要洋流选择黑潮，在日本南部沿着高速带移动鼠标。比较流速、流向和温度，再移动到大陆查看缺测提示。触屏可轻触读取。
3. 切换海表温度，观察暖水随黑潮向东北延伸的空间分布。选择墨西哥湾流比较两个大洋西侧的暖流。单个时刻的图像无法直接计算输送的总热量。
4. 关闭名称可以观察完整粒子轨迹。复位视角返回全球总览。点击数据说明查看来源。

### 洋流讲解

点击地球上的洋流名称或从列表选择，弹出对应讲解。底部按钮切换到建议图层，关闭或按 Esc 保留原图层。点击顶部“洋流讲解”可重新打开，全球总览时默认讲解黑潮。点击海面仍用于固定读数。

- 北海道渔场：先点黑潮，观察日本以东的暖水，再点亲潮追踪冷水。请同学找出冷暖交界，再讲营养盐、浮游生物和鱼群的关系。
- 厄尔尼诺与渔业：先点南赤道暖流说明信风如何推动暖水西移，再点秘鲁寒流解释上升流如何补充营养盐。可追问为什么单张温度图不能判定厄尔尼诺。

讲解保存在 web/stories.js，可离线使用。延伸阅读包括[日本以东的营养盐上升研究](https://pubmed.ncbi.nlm.nih.gov/39080427/)、[NOAA 厄尔尼诺与拉尼娜](https://oceanservice.noaa.gov/facts/ninonina.html)、[澳大利亚气象局洋流介绍](https://www.bom.gov.au/resources/learn-and-explore/marine-knowledge-centre/ocean-currents)和 [NASA 西边界流](https://science.nasa.gov/svs/perpetual-ocean-2-western-boundary-currents/)。

## 数据与实现

- [NOAA RTOFS](https://ocean.weather.gov/Current_fcasts.php) 的 [NOMADS 目录](https://nomads.ncep.noaa.gov/pub/data/nccf/com/rtofs/prod/) 提供每日起报的全球海表预报。随附文件为 2026-12-17 00 UTC 起报的 F012，12 UTC 有效。原始链接会随 NOAA 目录轮换失效。网页使用 web/meta.json 指定的静态文件。
- update.py 读取 NetCDF 经纬度，将同一 0.25° 方格内的 u_velocity、v_velocity、sst 分别求平均。二进制从西北角开始逐行，1440 × 720，每格依次为三个小端有符号 16 位整数，单位为毫米/秒、毫米/秒、百分之一摄氏度。-32768 表示缺测。流速是平均向量的模。沿岸、极区及小尺度涡旋存在误差。
- Three.js 球体采用正交相机，射线相交后按 UV 取样。离屏 Canvas 以同一静态场推进粒子，随纬度修正经度步长并对高速区做非线性缩放。动画倍率只控制更新频率。真实海水并不按演示速度移动。洋流标注为示意，参考 [Ocean Surface Currents](https://oceancurrents.rsmas.miami.edu/)。
- land.png 由 Natural Earth 1:50m 陆地轮廓（world-atlas）和 [阴影地形](https://www.naturalearthdata.com/downloads/50m-raster-data/50m-shaded-relief/) 合成。红色通道为陆地掩膜，绿色通道为地形。Three.js 与 Lucide 授权文件随附。

## 可选更新

有网络和 curl 时执行以下命令。脚本依次尝试最近三个 UTC 日期的 F012，每个原始文件约 149 MB。下载失败保留现有快照。成功后刷新浏览器即可。也可执行 `.venv/bin/python update.py 本地文件路径` 处理同格式 F012 文件。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install numpy netCDF4
.venv/bin/python update.py
```
