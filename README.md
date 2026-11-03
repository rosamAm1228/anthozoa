# ANTHOZOA — 指尖花开

一个由 **Three.js 自定义 GLSL 粒子** 与 **MediaPipe Hands（HandLandmarker，21 个关键点）** 驱动的手势交互网页。握拳时粒子收拢成花苞，张开手掌时花瓣向指尖四周绽放；花朵会跟随手掌移动，并在指尖附近产生轻微的光场涟漪。

无需构建步骤，所有 Three.js、MediaPipe WASM 和手部模型都已放在 `vendor/`，通过一个本地 HTTP 服务即可运行。

![ANTHOZOA 满开界面](./assets/preview.png)

## 快速运行

需要 **Python 3.8+**（推荐）或任意静态文件服务器。

```bash
cd gesture-bloom
python serve.py
```

浏览器会自动打开 `http://127.0.0.1:5173/`。也可以手动运行：

```bash
python -m http.server 5173 --bind 127.0.0.1
```

Windows 下可以直接双击 `start.bat`。

> 摄像头只在 `localhost` 或 HTTPS 页面中可用。请不要直接双击 `index.html` 用 `file://` 打开，否则浏览器会拦截 ES Module、WASM 与摄像头权限。

首次点击「开启手势」时，会请求摄像头权限，并加载本地的手部识别模型（约 7.5 MB）。画面完全在本机处理，不会上传到任何服务器。

## 让别人访问

摄像头页面在非 `localhost` 的普通 HTTP 地址下会被浏览器判定为不安全，手势功能会被禁用（演示模式仍可用）。因此分两种情况：

### 同一局域网，只看演示

```bash
python serve.py --host 0.0.0.0
```

用 `ipconfig` 找到本机 IPv4（例如 `192.168.1.20`），让同一 Wi-Fi 下的人访问：

```text
http://192.168.1.20:5173/
```

首次访问时 Windows 防火墙可能询问是否允许 Python 通信，选择允许。此方式下浏览器会阻止摄像头授权，只能点击「观看演示」。如果手机/电脑需要真正使用手势，请使用下面的 HTTPS 方式。

### HTTPS 临时分享（推荐，手势功能可用）

本机继续运行 `python serve.py`，然后在另一个终端运行 Cloudflare Tunnel 快速隧道：

```bash
winget install --id Cloudflare.cloudflared
cloudflared tunnel --url http://127.0.0.1:5173
```

终端会输出一个 `https://xxxx.trycloudflare.com` 地址，把它发给别人，手机打开也能授权摄像头。隧道关闭（`Ctrl+C`）后链接立刻失效；每次重新运行都会生成新地址。

- 不需要账号，不需要公网 IP。
- 摄像头视频仍然只在访问者浏览器本地处理，不会经过这个 HTTP 服务上传。
- 把链接发给别人前，请确认你愿意让持有该链接的人打开这个页面。

### 长期部署到 GitHub Pages

GitHub Pages 会给仓库一个 `https://<用户名>.github.io/<仓库名>/` 的公共 HTTPS 地址，摄像头和手势功能可以正常使用。

1. 在 GitHub 新建一个 **Public** 仓库（免费账号的 Pages 需要公开仓库）。
2. 把 `gesture-bloom` 文件夹里的**内容**（不是文件夹本身）上传到仓库根目录。需要包含：
   ```text
   index.html
   .nojekyll
   src/
   vendor/
   assets/
   ```
   `.nojekyll` 已放在项目中，用来关闭 Jekyll 处理并确保静态资源原样发布。

   已安装 Git 时也可以在项目目录执行：
   ```bash
   git init
   git add .
   git commit -m "ANTHOZOA gesture bloom"
   git branch -M main
   git remote add origin https://github.com/<用户名>/<仓库名>.git
   git push -u origin main
   ```
   没有安装 Git 时，可在仓库页面选择 **Add file → Upload files**，直接把 `index.html`、`src`、`vendor`、`assets` 和 `.nojekyll` 拖进去。

3. 打开仓库的 **Settings → Pages**：
   - Source 选择 **Deploy from a branch**
   - Branch 选择 **main**，目录选择 **/ (root)**
   - 保存。

4. 等待 1–2 分钟，访问：
   ```text
   https://<用户名>.github.io/<仓库名>/
   ```
   如果暂时显示 404，稍等片刻或刷新；首次部署和 CDN 缓存需要一点时间。可以在 Pages 设置里打开 **Enforce HTTPS**。

注意：

- 仓库必须是公开的（免费计划），任何人都能看到源码。
- 本项目约 38 MB，包含本地 Three.js、MediaPipe WASM 和模型；单文件都在 GitHub 的 100 MB 限制以内。
- 每次有人使用摄像头手势，浏览器需要加载约 24 MB 的 WASM 与模型，GitHub Pages 的免费带宽足够个人分享，但不适合大规模公开推广。
- 页面使用相对路径，部署在 `/<仓库名>/` 子路径下也能正常加载。

其他支持 HTTPS 的静态托管（Netlify、Cloudflare Pages、Vercel）也可以直接上传同一份文件，入口是根目录的 `index.html`。

## 交互方式

| 手势 | 效果 |
| --- | --- |
| 握拳 | 花瓣向中心收拢，回到含苞状态 |
| 张开手掌 | 粒子逐层展开，露出金色花心 |
| 移动手掌 | 花朵跟随掌心位置漂移，并轻微转向 |
| 指尖靠近花心 | 局部粒子被点亮、产生光场扰动 |
| 无摄像头 | 点击「观看演示」自动循环一次花期 |

桌面端鼠标移动也会给画面带来轻微的光场反馈。右上角按钮可进入全屏。

## 实现要点

- `src/flower.js`：约 **45,000 个粒子**。每个粒子同时保存「花苞坐标」和「绽放坐标」，在顶点着色器里用局部延迟、缓动弧线与呼吸漂移完成形态过渡。
- 层层花瓣由参数化叶瓣生成：径向长度、宽度曲线、边缘卷曲、波浪边缘与逐层配色各不相同；外圈偏青紫、中圈偏玫红、内圈偏暖金。
- 额外包含花蕊、花粉核心、花萼、花苞螺旋接缝、花茎与叶片。螺旋接缝只在花苞状态可见，绽放时淡出。
- `src/handTracking.js`：从 MediaPipe 的 21 个关键点计算每根手指的 **3D 伸直度 + 相对掌心伸展距离**，再归一化为连续的 `openness`。不使用简单的二值分类，因此半开的手也会得到半开的花。
- 平滑采用「每指指数平滑 + 全局弹簧」。开合带一点点惯性，不会像开关一样生硬。
- `src/main.js`：Three.js 场景、粒子手势场、UnrealBloom 后处理、相机跟随、HUD 状态、摄像头预览与骨架绘制。
- 花朵位置来自掌心；着色器里的局部光场来自中指指尖的屏幕坐标。两者叠加产生「花跟着手，又被指尖扰动」的层次。
- 自适应分辨率：帧率持续偏低时会自动降低内部渲染像素比，不影响布局和交互。

## 目录结构

```text
gesture-bloom/
├─ index.html               # 页面结构、HUD、摄像头卡片
├─ src/
│  ├─ main.js               # Three.js 场景 / 后处理 / 状态机 / UI
│  ├─ flower.js             # 粒子花几何、媒体、GLSL、花茎叶片
│  ├─ handTracking.js       # MediaPipe HandLandmarker、手势度量、骨架绘制
│  └─ styles.css            # 视觉系统与响应式布局
├─ vendor/
│  ├─ three/                # Three.js r160 + 本地后处理模块
│  └─ mediapipe/            # HandLandmarker WASM + hand_landmarker.task
├─ assets/preview.png       # 界面预览图
├─ serve.py                 # 零依赖本地服务器
├─ start.bat                # Windows 启动脚本
└─ THIRD_PARTY_NOTICES.md
```

## 可调参数 / 调试

页面支持几个仅用于预览和调试的 URL 参数：

| 参数 | 作用 |
| --- | --- |
| `?demo=1` | 打开页面后直接进入自动演示 |
| `?bloom=1` | 固定为满开状态，方便截图 |
| `?bloom=0.45` | 固定在任意开合比例（0–1） |
| `?quality=0.6` | 降低粒子数量（0.25–1.4），用于低性能设备 |
| `?camera=1` | 打开页面后自动请求摄像头（需用户此前授权） |
| `?debug=1` | 暴露 `window.__ANTHOZOA__` 供调试 |
| `?bloomfx=0` | 关闭 Bloom 后处理，检查粒子本体 |

## 浏览器要求

- 推荐最新版 Chrome / Edge / Safari 16+。
- 需要 WebGL 2、摄像头权限和 WebAssembly SIMD 支持（不支持 SIMD 时会自动加载 no-SIMD WASM）。
- 摄像头页面必须运行于 `localhost`、`127.0.0.1` 或 HTTPS。
- 光线不足、手离镜头太远或手指被遮挡时，识别会变慢；把手掌完整放进画面中央效果最好。

## 常见问题

**点击开启后一直显示“加载模型…”**  
确认 `vendor/mediapipe/models/hand_landmarker.task` 和 `vendor/mediapipe/wasm/` 没有缺失，并且通过 HTTP 访问而不是 `file://`。

**摄像头权限被拒绝**  
在地址栏的网站权限中重新允许摄像头，刷新后点击「重新开启」。也可以先使用「观看演示」。

**画面很卡**  
加上 `?quality=0.5` 降低粒子数；或在浏览器设置中开启硬件加速。低性能设备会自动降低渲染分辨率。

**没有摄像头或使用远程桌面**  
点击「观看演示」即可查看完整花期动画。

## 隐私

- 摄像头视频只在浏览器本地用于 MediaPipe 推理，不发送到网络。
- 项目没有后端、分析脚本或远程字体请求；页面所需的库与模型均已本地化。

## 第三方资源

- [Three.js](https://threejs.org/) — MIT
- [MediaPipe Tasks Vision](https://developers.google.com/mediapipe) — Apache License 2.0
- 手部模型 `hand_landmarker.task` 来自 MediaPipe 官方模型仓库

详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
