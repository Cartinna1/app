/** 产品图标路径的**唯一真值**。约定：`public/products/<productId>.webp`。
 *
 *  素材规格：1024×1024 原图 → 256×256 WebP（无 alpha，深色底烘进图里，与原料图标同一套贴片样式）。
 *  出口最大 48px 级，按 AGENTS 第五节「只有 64px 级出口的图直接用原图」⇒ **不出缩略图**，
 *  组件也不许套 `getThumbPath`（那会 404 → `onError` 把整块静默隐藏）。
 *
 *  组件里不要自己拼字符串（与 `lib/moduleArt.ts`、`lib/galaxy/nodeImage.ts` 同一纪律）。
 */
export function getProductArtPath(productId: string): string {
  return `/products/${productId}.webp`;
}
