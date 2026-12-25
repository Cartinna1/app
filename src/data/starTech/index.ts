/** 星工制造阶段 1 静态数据入口（统一 re-export；数值唯一来源 = V4.1 工作簿）。 */
import type { StarRecipeDef, StarRecipeId } from '@/types/starTech';
import { STAR_MATERIALS } from './materials';
import { STAR_PRODUCTS } from './products';

export * from './materials';
export * from './products';
export * from './techs';
export * from './buildings';
export * from './leaderUpgrades';
export * from './shipCosts';

/** 48 件星工实物的统一查找表（顺序 = M01–M24、SP01–SP24） */
export const STAR_RECIPES: StarRecipeDef[] = [...STAR_MATERIALS, ...STAR_PRODUCTS];
export const STAR_RECIPE_IDS: StarRecipeId[] = STAR_RECIPES.map((def) => def.id);
export const STAR_RECIPE_BY_ID = Object.fromEntries(
  STAR_RECIPES.map((def) => [def.id, def]),
) as Record<StarRecipeId, StarRecipeDef>;
