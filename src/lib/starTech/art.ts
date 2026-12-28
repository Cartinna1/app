// ==================== 星工制造 · 图片路径唯一出口 ====================
// 资源清单（docs/星工制造美术资源清单.md）的部署路径集中在这里；组件不拼裸路径。
// 路径约定（public 下即站点 URL）：
//   · 建筑主图 /buildings/B45.webp，列表缩略图 /buildings/thumbs/B45.webp（gen-thumbs.py 生成）
//   · 特材 /star-tech/materials/M01.webp；制品 /star-tech/products/SP01.webp
//   · 图谱大图 /star-tech/codex/SP01.webp（960×540）
//   · 星工科技 /techs/T47.webp；投入的旧原料 /materials/<id>.png；星产 /planet-goods/<id>.webp
// 找不到对应实体返回 null → StarArt 回退到占位块，不拼出一个肯定 404 的地址。

import type { StarBuildingId, StarTechId } from '@/types/starTech';
import { STAR_BUILDING_BY_ID, STAR_TECH_BY_ID } from '@/data/starTech/index';
import { ALL_MATERIAL_IDS } from '@/data/materialNames';
import { getPlanetGood, getPlanetGoodIcon } from '@/data/planetGoods';
import { isStarMaterialId, isStarProductId } from './inventory';

export type StarArtAssetKind =
  | 'building'
  | 'product'
  | 'input'
  | 'warehouse'
  | 'codex'
  | 'hero'
  | 'tech';

/**
 * 统一图片路径。`thumb` 只影响建筑：小卡用 gen-thumbs.py 生成的 160px 缩略图，
 * 主图/详情仍用 400px 原图。其余类别没有单独的 thumbs 目录（直接用原图）。
 */
export function getStarArtSrc(
  kind: StarArtAssetKind,
  id: string,
  options: { thumb?: boolean } = {},
): string | null {
  switch (kind) {
    case 'building':
      if (!STAR_BUILDING_BY_ID[id as StarBuildingId]) return null;
      return options.thumb ? `/buildings/thumbs/${id}.webp` : `/buildings/${id}.webp`;
    case 'tech':
      return STAR_TECH_BY_ID[id as StarTechId] ? `/techs/${id}.webp` : null;
    case 'product':
    case 'warehouse':
      if (isStarMaterialId(id)) return `/star-tech/materials/${id}.webp`;
      if (isStarProductId(id)) return `/star-tech/products/${id}.webp`;
      return null;
    case 'codex':
    case 'hero':
      return isStarProductId(id) ? `/star-tech/codex/${id}.webp` : null;
    case 'input':
      if (isStarMaterialId(id)) return `/star-tech/materials/${id}.webp`;
      if ((ALL_MATERIAL_IDS as readonly string[]).includes(id)) return `/materials/${id}.png`;
      if (getPlanetGood(id)) return getPlanetGoodIcon(id);
      return null;
    default:
      return null;
  }
}
