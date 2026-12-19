# 渲染与交互优化记录（对照《Saltline》的做法）

这里记的是桌宠渲染层做过的一轮优化，思路参考了那个「一句话生成、单文件 1.4MB」
的浏览器 FPS《Saltline》：**画面能省的省、该准的准，把每一帧里最贵的操作挑出来干掉**。

改动只发生在 `renderer/pet.js`，模型、动作、聊天、主进程逻辑都没动。

## 1. 去掉了 preserveDrawingBuffer

原来：

```js
new THREE.WebGLRenderer({ ..., preserveDrawingBuffer: true })
```

它存在的唯一理由是「pointermove 时要 `gl.readPixels` 读屏幕上那一个像素」。
代价是浏览器每帧都不能丢弃绘图缓冲，得额外拷贝一份——桌宠是常驻程序，
这一项是纯浪费。

现在：

- `preserveDrawingBuffer: false`
- 每帧把抠像结果**额外画一遍到 256×256 的 mask 缓冲**（一个全屏 quad，成本可忽略）
- 命中检测改成 `renderer.readRenderTargetPixels(maskTarget, ...)` 读这张小图

## 2. 命中检测不再跟着 pointermove 跑

pointermove 一秒能来上百次，每次都做一次 GPU 回读 = 每次一次管线同步。

- 事件里只记下最新坐标，**每帧最多判定一次**（`flushPendingIgnore`）
- 同一个 4px 格子内 60ms 内不重复回读
- 读的是 256² 小图，而不是整块 drawingBuffer

实测（380×680 窗口，2 秒内 250 次 pointermove）：

| 项目 | 改前 | 改后 |
| --- | --- | --- |
| 回读次数 | 250 | 114 |
| 回读总耗时 | 415.7 ms | 165.7 ms |

## 3. 待机降帧，隐藏时完全停手

```
拖动 / 悬停 / 菜单 / 聊天 / 动作 / 走路 / 眨眼 / 说话 / 加载  → 60fps
纯待机（只剩呼吸）                                        → 30fps
窗口最小化或页面 hidden                                   → 不渲染（并把时钟吃掉，回来不跳帧）
```

实测静置 3 秒的 GPU 提交量：4525 → 2418 次绘制调用（约 -47%）。

## 4. 抠像质量：MSAA + 反解绿幕

原来离屏 target 没有 MSAA，边缘是硬切；现在 `samples: 4`。

但 MSAA 会让边缘像素变成「角色色 + 绿幕色」的混合，原来的
`distance(color, chroma)` 判据会把这种像素判成「实心」，于是出现一圈绿边/暗边。
现在改成：

1. 用绿色分量估覆盖率：`key = c.g - max(c.r, c.b)`，`a = 1 - smoothstep(0.10, 0.52, key)`
2. 用已知的绿幕颜色把混进去的绿反解掉：`f = (c - (1-a)*chroma) / a`
3. 片元输出预乘色，材质设 `premultipliedAlpha: true`，混合按预乘来（否则半透明边缘会被再压暗一圈）

效果：头发/裙边没有绿边、没有暗边，边缘更顺滑，整体颜色不变（逐像素平均差 1.5%）。

## 5. WebGL 上下文丢失

显卡驱动重置、远程桌面切换、休眠唤醒都可能丢上下文，丢了之后就是一片透明的窗口。
现在监听 `webglcontextlost`：阻止默认行为 → 2.5 秒后整页重载（60 秒内只重载一次，
避免驱动反复丢上下文时无限刷新）。

## 怎么验

```bash
npm test                                    # 动作/走路的单测（42 个）
node ./node_modules/electron/cli.js tools/qa-pet.js   # 抓 6 个动作 × 3 帧，检查有没有控制台报错
```

命中检测可以用合成 pointermove 验：鼠标落在身上时 `ignoreMouse(false)`（可点），
落在空白处是 `ignoreMouse(true)`（穿透）。注意坐标要用 CSS 像素，
不要用窗口坐标（无边框窗口才会一致）。

## 已知取舍

- mask 是 256²，相当于 1.5px 的判定精度（380px 宽窗口），边缘处可能差 1~2px；
  想更准可以调大 `MASK_SIZE`，代价是每帧多一点点填充率。
- 待机 30fps 对呼吸、眨眼这种慢动作看不出差别；如果以后加了高速待机动画，
  记得把对应状态加进 `isBusyFrame`。
