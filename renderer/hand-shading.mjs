import { Uint8BufferAttribute } from "three";

// RGB 分别记录手部覆盖率、手指权重、指尖权重。腕部按蒙皮权重逐渐过渡到原肤色。
export function handMask(mesh, vertices) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const mask = new Uint8Array(3 * position.count);
  const codes = mesh.skeleton.bones.map(({ name }) => {
    if (/^[左右]手(首D?|先)$/.test(name)) return 1;
    if (!/^[左右][親人中薬小]指/.test(name)) return 0;
    return /親指２|指３|指先/.test(name) ? 3 : 2;
  });
  for (const i of vertices) {
    let palm = 0, finger = 0, tip = 0;
    for (let j = 0; j < 4; j++) {
      const k = i * 4 + j;
      const part = codes[skinIndex.array[k]];
      const w = skinWeight.array[k];
      if (part >= 1) palm += w;
      if (part >= 2) finger += w;
      if (part >= 3) tip += w;
    }
    // 外圈仍为前臂原材质，在腕骨到掌根之间过渡。
    const u = Math.min(1, Math.max(0, (palm - 0.16) / 0.84));
    mask[i * 3] = Math.round(255 * u * u * (3 - 2 * u));
    mask[i * 3 + 1] = Math.round(255 * Math.min(1, finger));
    mask[i * 3 + 2] = Math.round(255 * Math.min(1, tip));
  }
  return new Uint8BufferAttribute(mask, 3, true);
}

// Toon 原材质的高光容易把相邻指头照成一片。用变形后的法线压低指侧亮度，
// 在指尖加少量暖色。仅对有手部网格的皮肤材质生效，保留原来的光照与贴图。
const shading = `
  if (vHandDetail.r > 0.001) {
    float handFacing = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
    float handEdge = 1.0 - smoothstep(0.04, 0.92, handFacing);
    float softShade = 0.5 - 0.5 * dot(normal, vec3(-0.37, 0.78, 0.50));
    vec3 warmShadow = vec3(0.075, 0.245, 0.255) * handEdge * (0.61 + 0.39 * vHandDetail.g)
                    + vec3(0.014, 0.096, 0.103) * softShade
                    + vec3(0.0, 0.070, 0.054) * vHandDetail.b;
    outgoingLight *= vec3(1.0) - warmShadow * vHandDetail.r;
  }
  #include <opaque_fragment>
`;

export function shadeHands(mesh, vertices) {
  const skin = mesh.material.find(m => m.name === "Body" && m.isMMDToonMaterial);
  if (!skin || !skin.vertexShader.includes("#include <begin_vertex>") ||
      !skin.fragmentShader.includes("#include <opaque_fragment>") || mesh.geometry.hasAttribute("handDetail")) return;
  mesh.geometry.setAttribute("handDetail", handMask(mesh, vertices));
  skin.vertexShader = "attribute vec3 handDetail; varying vec3 vHandDetail;\n" +
    skin.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vHandDetail = handDetail;");
  skin.fragmentShader = "varying vec3 vHandDetail;\n" +
    skin.fragmentShader.replace("#include <opaque_fragment>", shading);
  skin.needsUpdate = true;
}
