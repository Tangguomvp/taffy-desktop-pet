"""把 models 里的大 PNG 贴图压成 WebP，并同步改写 PMX 里的贴图文件名。

用法：
    python tools/optimize_textures.py --dry-run     # 只统计，不动文件
    python tools/optimize_textures.py               # 真的转换
    python tools/optimize_textures.py --max 2048 --quality 90

规则：
  * 只处理「被引用」的贴图（PMX 贴图表 + pet.js/studio.js 里的换装贴图）
  * 最长边超过 --max 的先等比缩小
  * 转成 WebP 之后如果没比原 PNG 小 10% 以上，就保留 PNG
  * 转换成功后删掉原 PNG；PMX 文件名改成 .webp
"""
from pathlib import Path
from PIL import Image
import argparse
import sys

sys.path.insert(0, str(Path(__file__).parent))
import pmx_tex

ROOT = Path(__file__).resolve().parent.parent
MODELS = ROOT / "models"
# 运行时按文件名换装的贴图（不在 PMX 贴图表里）
EXTRA = [
    MODELS / "taffy1883" / "tex" / "outfits" / n
    for n in ("green.png", "sky.png", "mist.png", "white.png")
]


def referenced_pngs():
    refs = set()
    for pmx in MODELS.rglob("*.pmx"):
        _, h, _, _, names = pmx_tex.read_textures(pmx)
        for n in names:
            if not n.lower().endswith(".png"):
                continue
            p = (pmx.parent / n).resolve()
            if p.exists():
                refs.add(p)
    for p in EXTRA:
        if p.exists():
            refs.add(p.resolve())
    return refs


def convert(p, max_dim, quality, dry):
    im = Image.open(p)
    w, h = im.size
    scale = min(1.0, max_dim / max(w, h))
    if scale < 1.0:
        im = im.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
    out = p.with_suffix(".webp")
    if dry:
        return out, (w, h), im.size, None
    im.save(out, "WEBP", quality=quality, method=6, alpha_quality=100)
    return out, (w, h), im.size, out.stat().st_size


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max", type=int, default=2048)
    ap.add_argument("--quality", type=int, default=90)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    refs = sorted(referenced_pngs())
    before = sum(p.stat().st_size for p in refs)
    print("referenced textures: %d files, %.1f MB" % (len(refs), before / 1048576))

    converted, kept = [], []
    after = 0
    for p in refs:
        out, old_dim, new_dim, size = convert(p, args.max, args.quality, args.dry_run)
        if args.dry_run:
            print("  %-46s %8.2f MB %s -> %s" % (p.relative_to(MODELS), p.stat().st_size / 1048576,
                                                  "%dx%d" % old_dim, "%dx%d" % new_dim))
            continue
        ratio = size / p.stat().st_size if p.stat().st_size else 1
        if ratio > 0.9:
            out.unlink(missing_ok=True)
            kept.append(p)
            after += p.stat().st_size
            continue
        p.unlink()
        converted.append((p, out, size))
        after += size

    if args.dry_run:
        return

    print("converted %d, kept %d" % (len(converted), len(kept)))
    print("textures: %.1f MB -> %.1f MB" % (before / 1048576, after / 1048576))

    # 改写 PMX 贴图表
    for pmx in sorted(MODELS.rglob("*.pmx")):
        data, h, start, end, names = pmx_tex.read_textures(pmx)
        mapping = {}
        for n in names:
            if n.lower().endswith(".png"):
                cand = (pmx.parent / n).with_suffix(".webp")
                if cand.exists():
                    mapping[n] = n[:-4] + ".webp"
        if mapping:
            changed = pmx_tex.rewrite(pmx, mapping)
            print("patched", pmx.relative_to(MODELS), changed, "entries")


if __name__ == "__main__":
    main()
