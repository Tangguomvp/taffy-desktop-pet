import test from "node:test";
import assert from "node:assert/strict";
import {
  Scene, Color, Mesh, MeshBasicMaterial, PerspectiveCamera, CustomBlending, SrcAlphaFactor,
  OneFactor, DstAlphaFactor, OneMinusSrcAlphaFactor,
} from "three";
import { capturePet, preparePortrait } from "../renderer/pet-camera.mjs";

test("按真实轮廓取景，保留细发半透明边缘，忽略透明区颜色", () => {
  const pixels = new Uint8Array(4 * 6 * 8);
  pixels.set([250, 0, 12, 0]);
  const offset = (2 * 6 + 1) * 4;
  pixels.set([128, 32, 0, 128], offset);
  pixels.set([231, 15, 67, 255], (5 * 6 + 4) * 4);
  assert.deepEqual(preparePortrait(pixels, 6, 8), {left:1, top:2, width:4, height:4, clipped:false});
  assert.deepEqual([...pixels.slice(offset,offset+4)], [255,64,0,128]);
});

test("拒绝空白照片，四边触边时触发缩小重拍", () => {
  assert.throws(() => preparePortrait(new Uint8Array(16),2,2), /没看到/);
  for (const i of [1, 3, 5, 7]) {
    const pixels = new Uint8Array(4 * 3 * 3);
    pixels[i*4+3]=1;
    assert.equal(preparePortrait(pixels,3,3).clipped,true);
  }
});

function fakeCamera() {
  const scene = new Scene(), lens = new PerspectiveCamera(28,.53,.1,1000);
  const material = new MeshBasicMaterial({
    blending:CustomBlending, blendSrcAlpha:SrcAlphaFactor, blendDstAlpha:DstAlphaFactor,
  });
  scene.add(new Mesh(undefined, [material, material]));
  const state = { target:"pet", color:0x00ff01, alpha:1, buffer:null };
  const gl = {
    getParameter:()=>state.buffer,
    bindBuffer:(_,value)=>{state.buffer=value;},
  };
  const renderer = {
    getRenderTarget:()=>state.target,
    getClearColor:c=>c.set(state.color),
    getClearAlpha:()=>state.alpha,
    setRenderTarget:t=>{state.target=t;},
    setClearColor:(color,alpha)=>{ state.color=color instanceof Color?color.getHex():color; state.alpha=alpha; },
    getContext:()=>gl,
    clear(){},
    render(s,c){
      assert.notEqual(c,lens);
      assert.equal(s,scene);
      assert.equal(state.alpha,0);
      assert.equal(material.blendSrcAlpha,OneFactor);
      assert.equal(material.blendDstAlpha,OneMinusSrcAlphaFactor);
    },
  };
  function restored() {
    assert.deepEqual(state,{target:"pet", color:0x00ff01, alpha:1, buffer:null});
    assert.equal(lens.view,null);
    assert.equal(lens.aspect,.53);
    assert.equal(material.blendSrcAlpha,SrcAlphaFactor);
    assert.equal(material.blendDstAlpha,DstAlphaFactor);
  }
  return {renderer,scene,lens,state,restored};
}

test("GPU 读回等待期间主画面、取景器和蒙版均已复原，失败也释放高清缓冲", async () => {
  const {renderer,scene,lens,restored,state} = fakeCamera();
  let rejectGPU, disposed=false;
  renderer.readRenderTargetPixelsAsync = target=>{
    target.addEventListener("dispose",()=>{disposed=true;});
    state.buffer="temporary";
    return new Promise((_,reject)=>{rejectGPU=reject;});
  };
  const png = capturePet(renderer,scene,lens,{photoStyle:"clear"});
  restored();
  assert.equal(disposed,false);
  rejectGPU(new Error("测试读回失败"));
  await assert.rejects(png,/测试读回失败/);
  assert.equal(disposed,true);
  restored();
});

test("若三次取景仍有裁切则不生成损坏的 PNG", async () => {
  const {renderer,scene,lens,restored} = fakeCamera();
  let attempts = 0;
  renderer.readRenderTargetPixelsAsync = async (_target,x,y,w,h,pixels)=>{
    attempts++;
    pixels[3]=255;
  };
  await assert.rejects(capturePet(renderer,scene,lens), /拍到全身/);
  assert.equal(attempts,3);
  restored();
});
