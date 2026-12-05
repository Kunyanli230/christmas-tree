# 冬日留影

这是基于 [christmas-tree-touch-gesture](https://github.com/Shaoyesy/christmas-tree-touch-gesture) 的独立相册项目。粒子动画沿用了原项目的 Three.js 双位置插值思路，手势识别使用 MediaPipe。原项目的 MIT 许可证保留在 [LICENSE](LICENSE)。

## 启动

需要 Node.js 20.19+ 或 22.12+。

```sh
npm ci
npm run dev
```

运行 `npm run build` 生成静态站点到 `dist/`，运行 `npm run preview` 可在本机检查构建结果。摄像头需要通过 HTTPS 或 localhost 打开页面，并允许浏览器访问。

## 操作

- 点「散开星光」或双击场景空白处，树上的 25 张拍立得会从各自的位置展开。再次切换会让照片归位并聚合圣诞树。
- 拖动场景可旋转粒子。打开任一拍立得可查看完整照片和文字说明，用屏幕按钮或键盘左右键翻看。
- 顶栏手掌按钮开启摄像头。张开手掌散开，握拳聚合，捏合查看靠近手掌位置的照片。MediaPipe 在浏览器中处理视频画面。
- 顶栏音量按钮可播放或暂停内置冬日铃声。

## 自定义照片

- **在网页里修改**：点击「编辑相册」，选择相框，上传本地照片并修改标题、说明，再点击「保存相册」。可在一次保存前修改多个相框。改动保存在当前站点的浏览器存储中，同一浏览器刷新后仍可查看。
- **修改所有访问者的默认相册**：把照片放进 `public/photos/`，然后在 [src/memories.js](src/memories.js) 更新对应的文件名、标题和说明，再重新构建部署。如果改用 JPG 或 PNG，需同时调整该文件中的扩展名。

默认照片为生成的冬日场景。手势模型来自 [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)，许可证位于 `public/models/LICENSE-MediaPipe.txt`。
