// 贴图自检
//
// 换装 / 导入模型时，贴图路径对不上会得到**白模**（或者透明/黑块）——不报错，
// 就是"看起来不对"。这类问题最难查，因为控制台是干净的。
//
// 这里做两件事：
//   1. materialInfo：把每个材质的贴图状态抽成纯数据（可测）
//   2. textureReport：汇总成"有没有坏贴图"的结论
// 另外加载器那一路的失败 URL 由调用方收集（LoadingManager.onError），两边一起看。

// three 的材质 → 纯数据。img 可能是 ImageBitmap / HTMLImageElement 等，
// 尺寸字段名不完全一致，所以都试一遍。
export function materialInfo(material) {
  const map = material && material.map;
  const image = map && map.image;
  const width = Number((image && (image.width || image.naturalWidth || image.videoWidth)) || 0);
  const height = Number((image && (image.height || image.naturalHeight || image.videoHeight)) || 0);
  return {
    name: (material && material.name) || "(未命名材质)",
    // 材质参数：只收"能判对错"的那几个，别假装能验证观感
    // 缺省按 1 处理，和 three 的行为一致（没写 opacity 就是不透明）
    opacity: material && material.opacity != null ? Number(material.opacity) : 1,
    transparent: Boolean(material && material.transparent),
    visible: material ? material.visible !== false : true,
    hasMap: Boolean(map),
    // 判"贴图到底有没有拿到"，看的是 image 是否存在。
    // **不要**看 width/height：图还没解码完时 naturalWidth 就是 0，
    // 但它其实已经加载成功了（第一版就是在这里把 31/31 个材质全误判成坏贴图）。
    hasImage: Boolean(image),
    width,
    height,
  };
}

// materials: materialInfo 的结果数组
// broken  = 声明了贴图但 image 是空的（请求失败 / 路径不对）—— 这是真的坏
// untextured = 本来就没有贴图的材质（MMD 里合法，比如纯色材质）—— 只做提示
export function textureReport(materials) {
  const list = materials || [];
  const broken = [];
  const untextured = [];
  for (const item of list) {
    if (!item.hasMap) {
      untextured.push(item.name);
      continue;
    }
    if (!item.hasImage) broken.push(item.name);
  }
  return {
    ok: broken.length === 0,
    total: list.length,
    textured: list.length - untextured.length,
    broken,
    untextured,
  };
}

// 材质参数自检。只判两件**无歧义**的事：
//   unreadable = opacity 不是 0..1 的有限数（渲染会直接坏）
//   invisible  = visible:false，或者 opacity 低到等于看不见
// 透明度/描边/发光"好不好看"这种没有客观判据的，不做检查——那要靠出图对比。
export function materialReport(materials) {
  const list = materials || [];
  const unreadable = [];
  const invisible = [];
  for (const item of list) {
    const opacity = Number(item.opacity);
    if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
      unreadable.push(item.name + "（opacity=" + item.opacity + "）");
      continue;
    }
    if (item.visible === false) invisible.push(item.name + "（visible=false）");
    else if (opacity < 0.02) invisible.push(item.name + "（opacity≈0）");
  }
  return { ok: unreadable.length === 0, total: list.length, unreadable, invisible };
}

// 贴图是不是都到齐了。模型 load 回调触发时，图片请求**可能还在飞**
// （MMDLoader 的材质先建好、图后到），所以判定之前要先等这个变 true。
export function texturesSettled(materials) {
  return !(materials || []).some((m) => m.map && !m.map.image);
}

// 收集失败 URL 的小工具，桌宠和探针页共用
export function trackLoadErrors(manager) {
  const failed = [];
  const previous = manager.onError;
  manager.onError = (url) => {
    failed.push(String(url));
    if (typeof previous === "function") previous(url);
  };
  return {
    failed,
    clear() {
      failed.length = 0;
    },
    report() {
      // 去掉重复（同一个贴图可能被多个材质引用）
      const unique = [...new Set(failed)];
      return { ok: unique.length === 0, failed: unique };
    },
  };
}
