# -*- coding: utf-8 -*-
"""对比 Downloads/public 与仓库 public 的素材格式与尺寸。"""
import os
from PIL import Image

REPO = r"I:\app\public"
SRC = r"C:\Users\ZhangHan\Downloads\public"

def describe(path):
    with Image.open(path) as im:
        return im.format, im.size, im.mode, os.path.getsize(path)

def walk(root, sub):
    d = os.path.join(root, sub)
    if not os.path.isdir(d):
        return {}
    out = {}
    for name in sorted(os.listdir(d)):
        p = os.path.join(d, name)
        if os.path.isfile(p) and not name.startswith('.'):
            out[name] = describe(p)
    return out

for sub in ("materials", "planet-landscape"):
    print(f"===== {sub} =====")
    a = walk(REPO, sub)
    b = walk(SRC, sub)
    print(f"{'file':28} {'repo format':10} {'repo size':12} {'KB':>6}   | {'src format':10} {'src size':12} {'KB':>6}")
    for name in sorted(set(a) | set(b)):
        ra = a.get(name)
        rb = b.get(name)
        left = f"{ra[0]:10} {str(ra[1]):12} {ra[3]/1024:6.0f}" if ra else f"{'-':10} {'-':12} {'-':>6}"
        right = f"{rb[0]:10} {str(rb[1]):12} {rb[3]/1024:6.0f}" if rb else f"{'-':10} {'-':12} {'-':>6}"
        flag = "" if (ra and rb) else ("  <-- 仅仓库" if ra else "  <-- 仅新素材")
        print(f"{name:28} {left}   | {right}{flag}")
    print()
