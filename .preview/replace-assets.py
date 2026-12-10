# -*- coding: utf-8 -*-
"""把 Downloads/public 的新素材替换进仓库 public/，格式与尺寸对齐原图。

- materials/*.png      原图 119~142 × 126（实为 JPEG 误标 .png）→ 输出真 PNG，尺寸逐张对齐原图
- planet-landscape/*  原图 1424×800 WebP → 新图 2736×1536 PNG → 1424×800 WebP
"""
import os
import shutil
from PIL import Image

REPO = r"I:\app\public"
SRC = r"C:\Users\ZhangHan\Downloads\public"
BACKUP = r"I:\app\.preview\backup-assets"

def cover(im, tw, th):
    iw, ih = im.size
    scale = max(tw / iw, th / ih)
    nw, nh = max(tw, round(iw * scale)), max(th, round(ih * scale))
    im = im.resize((nw, nh), Image.LANCZOS)
    left = (nw - tw) // 2
    top = (nh - th) // 2
    return im.crop((left, top, left + tw, top + th))

def backup(path):
    rel = os.path.relpath(path, REPO)
    dst = os.path.join(BACKUP, rel)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if not os.path.exists(dst):
        shutil.copy2(path, dst)

def do_materials():
    print("===== materials =====")
    for name in sorted(os.listdir(os.path.join(SRC, "materials"))):
        src = os.path.join(SRC, "materials", name)
        dst = os.path.join(REPO, "materials", name)
        if not os.path.exists(dst):
            print(f"跳过（仓库无同名文件）: {name}")
            continue
        with Image.open(dst) as old:
            tw, th = old.size
        with Image.open(src) as im:
            had_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
            out = cover(im.convert("RGBA" if had_alpha else "RGB"), tw, th)
        backup(dst)
        out.save(dst, "PNG", optimize=True)
        print(f"{name:16} {tw}x{th}  alpha={had_alpha}  {os.path.getsize(dst)/1024:.1f}KB")

def do_planets():
    print("===== planet-landscape =====")
    src_dir = os.path.join(SRC, "planet-landscape")
    for name in sorted(os.listdir(src_dir)):
        if not name.lower().endswith(".png"):
            continue
        stem = os.path.splitext(name)[0]
        dst = os.path.join(REPO, "planet-landscape", stem + ".webp")
        if not os.path.exists(dst):
            print(f"跳过（仓库无对应 webp）: {stem}")
            continue
        with Image.open(dst) as old:
            tw, th = old.size
        with Image.open(os.path.join(src_dir, name)) as im:
            out = im.convert("RGB").resize((tw, th), Image.LANCZOS)
        backup(dst)
        out.save(dst, "WEBP", quality=82, method=6)
        print(f"{stem:12} {tw}x{th}  {os.path.getsize(dst)/1024:.0f}KB  (原 "
              f"{os.path.getsize(os.path.join(BACKUP, 'planet-landscape', stem + '.webp'))/1024:.0f}KB)")

do_materials()
print()
do_planets()
