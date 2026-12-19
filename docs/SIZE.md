# 体积优化记录

目标：把一个 Electron 桌宠的安装包和安装后体积压下来，画面不降级。

## 结果

| 项目 | 之前 | 现在 | 变化 |
| --- | --- | --- | --- |
| 安装包（Setup .exe） | 142.7 MB | **85.4 MB** | −57.3 MB（−40%） |
| 安装后目录（win-unpacked） | 348.5 MB | **282.5 MB** | −66.0 MB |
| 其中 models/ | 92.3 MB | **35.9 MB** | −56.4 MB |
| 其中 app.asar | 13.0 MB | **3.5 MB** | −9.5 MB |
| 其中 Electron 运行时 | 约 243 MB | 243 MB | 不动 |

剩下的体积基本就是 Electron 本体（约 243 MB），要再往下砍只能换运行时
（Tauri / WebView2 / 原生），跟这次优化不是一回事。

## 做了什么

### 1. 贴图：PNG → WebP，长边 4096 → 2048

模型贴图原本是 37 张 PNG、60.9 MB，其中 `cloth.png` 单张 8 MB、`hair.png` 5.6 MB，
全是 4096×4096。桌宠窗口最大也就 460×720，2× DPR 下 920px 宽，4096 是 4 倍以上的浪费。

用 `tools/optimize_textures.py`：

- 只处理**被引用**的贴图（PMX 贴图表 + 换装贴图），25 张
- 长边超过 2048 的等比缩小，存成 WebP（quality 90，alpha 质量 100）
- 转完如果没小 10% 以上就保留 PNG
- 成功后删掉原 PNG，并**改写 PMX 贴图表里的文件名**（工具在 `tools/pmx_tex.py`）

60.9 MB → 3.6 MB（−94%），画面上看不出来：2048 在 380px 窗口里仍是 3 倍超采样。

换装贴图（`outfits/green|sky|mist|white`）不在 PMX 里，改的是
`renderer/pet.js` 和 `renderer/studio.js` 里的字符串。

### 2. 删掉没人用的素材

`models/taffy1883/tex/outfits/` 里有 11 张配色（red/purple/pink/black/summer/
detective/outing/xmas/berserk/nurse/maid）在代码里**没有任何引用**，共 17.9 MB。
它们是早期生成、后来没接进 `BUILTIN_OUTFITS` 的中间产物。

已挪到备份目录（见下方「怎么回退」），没有直接删除。

> `models/pmx/_shared/extra.png` 是 `tools/build_outfit_pmx.py` 的**构建源**（4×4 图集），
> 虽然运行时不用，但保留着，不然重新生成衣服会报错。

### 3. 打包只带需要的 three

原来 `files` 里写了 `node_modules/three/examples/**`，而且 electron-builder 会把
整个 three 依赖塞进 asar：748 个文件、含 examples、three.cjs、three.webgpu.*。

渲染层实际只用 `node_modules/three/build/three.module.js`
（MMDLoader 等在 `renderer/vendor/jsm/`，只有 0.2 MB）。

改成排除：

```json
"!node_modules/three/examples/**",
"!node_modules/three/src/**",
"!node_modules/three/build/*.cjs",
"!node_modules/three/build/three.webgpu*",
```

asar 从 13 MB 降到 3.5 MB，three 相关条目 748 → 6。

### 4. NSIS 最高压缩

`"compression": "maximum"`，安装包再省一截（构建慢一点，出包一次的事）。

## 怎么回退

原始素材整份备份在：

```
%TEMP%\taffy-png-backup-<时间戳>\models        # 转换前的完整 models
%TEMP%\taffy-png-backup-<时间戳>\orphans       # 挪出去的 12 张没被引用的贴图
```

回退某张图：把备份里的 PNG 拷回原位，再跑一次
`python tools/pmx_tex.py` 确认贴图表还指着它（PMX 已被改成 .webp，需要把名字改回 .png，
可以用 `pmx_tex.rewrite` 写个小脚本，或者整份 models 直接覆盖回去）。

## 重新生成衣服之后

`tools/build_outfit_pmx.py` 已经兼容 WebP 源（`src_tex()` 优先 PNG、其次 WebP，
复制时统一转回 PNG），所以重新生成不会报错。但生成出来的衣服贴图又是 PNG，
跑一次 `python tools/optimize_textures.py` 再压回 WebP 即可。

## 还能再小吗

- **PMX 本体**：5 个模型共约 30 MB（基础 5.7 MB + 四套衣服各 6.6~6.8 MB）。
  它们是完整模型而不是"只差衣服"，要再省只能做成可下载素材包。
- **素材包方案**：参考 `MerZlin/dsh-pet-indesktop` 的做法——安装包只带基础模型，
  四套衣服（约 28 MB）放成 release 资源，用到了再下。需要加下载/校验/进度 UI，
  属于新功能，这次没动。
- **换运行时**：Electron 的 243 MB 是硬成本；真要小一个数量级得换 WebView2/Tauri。

## 验收

```bash
npm test                                        # 42 项单测
node ./node_modules/electron/cli.js tools/qa-pet.js   # 动作抓图 + 控制台检查
npm run dist                                    # 出包
```

这次额外验了：把 `dist/win-unpacked/resources/app.asar` 解出来、用同一份渲染层加载，
loader 正常结束、控制台无报错、9 套衣服逐套切换截图正常（`tools/qa-outfits/`）。
