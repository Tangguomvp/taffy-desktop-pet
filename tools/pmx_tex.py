"""PMX 贴图表改写工具：把 .png 纹理换成 .webp 时，需要同步改 PMX 里的文件名。

PMX 的贴图表在顶点/面之后、材质之前，字符串是「int32 长度 + 字节」，
所以只要在原位置换掉表内容、把后面的字节原样接上就行，没有偏移量要修。
"""
from pathlib import Path
import struct
import sys


def read_text(data, i, utf8):
    n = struct.unpack_from("<i", data, i)[0]
    i += 4
    raw = data[i:i + n]
    return raw.decode("utf-8" if utf8 else "utf-16le", errors="replace"), i + n


def parse_header(data):
    assert data[:4] == b"PMX ", "not a PMX file"
    i = 4
    version = struct.unpack_from("<f", data, i)[0]
    i += 4
    n = data[i]
    i += 1
    gl = list(data[i:i + n])
    i += n
    utf8 = gl[0] == 1
    add_uv = gl[1]
    idx_size = gl[2]
    tex_idx_size = gl[3]
    mat_idx_size = gl[4]
    bone_idx_size = gl[5]
    morph_idx_size = gl[6]
    rigid_idx_size = gl[7]
    for _ in range(4):
        _, i = read_text(data, i, utf8)
    return i, dict(utf8=utf8, add_uv=add_uv, idx_size=idx_size,
                   tex_idx_size=tex_idx_size, mat_idx_size=mat_idx_size,
                   bone_idx_size=bone_idx_size, morph_idx_size=morph_idx_size,
                   rigid_idx_size=rigid_idx_size, version=version)


def skip_vertices(data, i, h):
    nv = struct.unpack_from("<i", data, i)[0]
    i += 4
    base = 12 + 12 + 8 + 16 * h["add_uv"]
    for _ in range(nv):
        i += base
        wt = data[i]
        i += 1
        if wt == 0:          # BDEF1：只有骨骼索引，没有权重值
            i += h["bone_idx_size"]
        elif wt == 1:
            i += h["bone_idx_size"] * 2 + 4
        elif wt == 2:
            i += h["bone_idx_size"] * 4 + 16
        elif wt == 3:
            i += h["bone_idx_size"] * 2 + 4 + 36
        elif wt == 4:
            i += h["bone_idx_size"] * 4 + 16
        else:
            raise ValueError("unknown weight type %d" % wt)
        i += 4  # edge scale
    return i


def read_textures(path):
    data = path.read_bytes()
    i, h = parse_header(data)
    i = skip_vertices(data, i, h)
    nf = struct.unpack_from("<i", data, i)[0]
    i += 4
    i += nf * h["idx_size"]
    table_start = i
    ntex = struct.unpack_from("<i", data, i)[0]
    i += 4
    names = []
    for _ in range(ntex):
        t, i = read_text(data, i, h["utf8"])
        names.append(t)
    table_end = i
    return data, h, table_start, table_end, names


def rewrite(path, mapping, dry=False):
    data, h, start, end, names = read_textures(path)
    changed = [n for n in names if n in mapping]
    if not changed:
        return 0
    out = bytearray(data[:start])
    out += struct.pack("<i", len(names))
    for n in names:
        new = mapping.get(n, n)
        raw = new.encode("utf-8" if h["utf8"] else "utf-16le")
        out += struct.pack("<i", len(raw))
        out += raw
    out += data[end:]
    if not dry:
        path.write_bytes(bytes(out))
    return len(changed)


if __name__ == "__main__":
    root = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "models")
    for pmx in sorted(root.rglob("*.pmx")):
        _, h, s, e, names = read_textures(pmx)
        print("==", pmx.relative_to(root), "utf8" if h["utf8"] else "utf16", len(names), "textures")
        for n in names:
            print("   ", n)
