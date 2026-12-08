import { getThumbPath } from '@/lib/assetThumb';

/** 装置配图路径的**唯一真值**。约定：`public/modules/<moduleId>.webp`。
 *
 *  素材规格：21:9 母版（2520×1080 或 1568×672）→ 缩到 1440 宽、取中间 300px 横带 → 1440×300 WebP。
 *  版式（方案 B）：卡片整幅铺满 + 左侧压暗渐变，文字压在左侧深色区；
 *  桌面卡片 112px（图区 1008px，用原图），手机 96px（整卡 366px，用 960 宽缩略图）。
 *
 *  组件里**不要自己拼字符串**（与 `lib/galaxy/nodeImage.ts` 同一纪律）。
 */
export function getModuleArtPath(moduleId: string): string {
  return `/modules/${moduleId}.webp`;
}

/** 装置配图的缩略图路径（手机端 `<source>` 用）。
 *  命名规则不在这里，走 `lib/assetThumb.getThumbPath`；由 `scripts/gen-thumbs.py --dir modules --width 960` 生成。 */
export function getModuleArtThumbPath(moduleId: string): string {
  return getThumbPath(getModuleArtPath(moduleId));
}
