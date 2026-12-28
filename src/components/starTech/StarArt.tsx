import { memo, useState } from 'react';
import type { StarBuildingId, StarRecipeId, StarTechId, StarTier } from '@/types/starTech';
import { STAR_BUILDING_BY_ID, STAR_RECIPE_BY_ID, STAR_TECH_BY_ID } from '@/data/starTech/index';
import { getStarArtSrc } from '@/lib/starTech/art';

export type StarArtKind = 'building' | 'product' | 'input' | 'warehouse' | 'codex' | 'hero' | 'tech';

interface StarArtProps {
  kind: StarArtKind;
  /** 内部 id：仅用于查询/键，不直接渲染给玩家 */
  id: string;
  /** 32px 投入 chip 的中文短标（省略时留空，不显示内部 id） */
  code?: string;
  /** 阶位色：一阶青蓝、二阶紫、三阶金；建筑/原料等不传时用一阶色 */
  tier?: StarTier;
  /** 未解锁 / 未收录等低强调状态（不隐藏占位块） */
  muted?: boolean;
  /** 可选：按宿主页面覆盖占位方块尺寸（如殖民建筑卡沿用旧建筑 250/80、旧科技卡 200） */
  sizeClass?: string;
  /** 紧凑列表头像：只显示建筑名首字，不显示完整名称与“立绘位”说明。 */
  compact?: boolean;
  /** 建筑列表小卡：使用 /buildings/thumbs/<id>.webp（160×160，gen-thumbs.py 生成） */
  thumb?: boolean;
}

/**
 * 星工制造的统一美术占位（阶段 5A；5B1 增加科技图标位）。
 * 全部尺寸在这里收口：默认建筑 96/112、产物 80/88、投入 chip 32、仓库 56/64、图谱小卡 48、主视觉 16:9、科技图标 64。
 * 产线重排：紧凑头像用 compact＋60/54，抽屉/右侧详情覆盖为建筑 112/144、产物 112；默认值仍供其他宿主沿用。
 * 真实美术已到位：路径统一走 lib/starTech/art.getStarArtSrc；图片加载失败时只撤掉 img，
 * 回退到原来带中文名/阶位的斜纹占位块（**不向玩家显示内部编号、不隐藏整张卡**）。
 */
const SIZE_CLASS: Record<StarArtKind, string> = {
  building: 'w-24 h-24 md:w-28 md:h-28',
  product: 'w-20 h-20 md:w-[88px] md:h-[88px]',
  input: 'w-8 h-8',
  warehouse: 'w-14 h-14 md:w-16 md:h-16',
  codex: 'w-12 h-12',
  hero: 'aspect-video w-full',
  tech: 'w-[200px] h-[200px]',
};

const TIER_CLASS: Record<StarTier, { border: string; bg: string; id: string; ring: string }> = {
  1: {
    border: 'border-cyan-500/40',
    bg: 'bg-cyan-950/40',
    id: 'text-cyan-200',
    ring: 'border-cyan-400/15',
  },
  2: {
    border: 'border-violet-500/40',
    bg: 'bg-violet-950/40',
    id: 'text-violet-200',
    ring: 'border-violet-400/15',
  },
  3: {
    border: 'border-amber-500/40',
    bg: 'bg-amber-950/40',
    id: 'text-amber-200',
    ring: 'border-amber-400/15',
  },
};

const ROLE_LABEL: Record<StarArtKind, string> = {
  building: '立绘位',
  product: '产物位',
  input: '',
  warehouse: '物品位',
  codex: '图标位',
  hero: '主视觉位',
  tech: '科技图标位',
};

const NAME_CLASS: Record<StarArtKind, string> = {
  building: 'text-[11px] md:text-xs',
  product: 'text-[10px] md:text-[11px]',
  input: 'text-[11px]',
  warehouse: 'text-[10px] md:text-[11px]',
  codex: 'text-[9px]',
  hero: 'text-sm md:text-base',
  tech: 'text-base md:text-lg',
};

const STRIPE_BG = 'repeating-linear-gradient(135deg, rgba(148,163,184,0.09) 0px, rgba(148,163,184,0.09) 1px, transparent 1px, transparent 7px)';

function StarArtBase({ kind, id, code, tier = 1, muted = false, sizeClass, compact = false, thumb = false }: StarArtProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const tone = TIER_CLASS[tier];
  const role = ROLE_LABEL[kind];
  const recipeName = STAR_RECIPE_BY_ID[id as StarRecipeId]?.name;
  const buildingName = STAR_BUILDING_BY_ID[id as StarBuildingId]?.name;
  const techName = STAR_TECH_BY_ID[id as StarTechId]?.name;
  const shown = kind === 'input'
    ? (code ?? '')
    : kind === 'building'
      ? (buildingName ?? '')
      : kind === 'tech'
        ? (techName ?? '')
        : kind === 'hero'
          ? ''
          : (recipeName ?? '');
  const src = getStarArtSrc(kind, id, { thumb });
  const imageSrc = src !== null && failedSrc !== src ? src : null;
  const alt = kind === 'building' ? (buildingName ?? '') : kind === 'tech' ? (techName ?? '') : (recipeName ?? '');
  const dashed = kind === 'building' || kind === 'hero' || kind === 'tech' ? 'border-dashed' : 'border-solid';

  return (
    <span
      aria-hidden={imageSrc ? undefined : true}
      className={`relative flex shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border ${dashed} ${sizeClass ?? SIZE_CLASS[kind]} ${tone.border} ${tone.bg} ${muted ? 'opacity-60 saturate-50' : ''}`}
      style={imageSrc ? undefined : { backgroundImage: STRIPE_BG }}
    >
      {imageSrc ? (
        <img
          src={imageSrc}
          alt={alt}
          draggable={false}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(imageSrc)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : kind === 'hero' ? (
        <>
          <span className={`pointer-events-none absolute -right-10 -top-14 h-56 w-56 rounded-full border ${tone.ring}`} />
          <span className={`pointer-events-none absolute -right-2 top-2 h-32 w-32 rounded-full border ${tone.ring}`} />
          <span className={`pointer-events-none absolute right-6 top-10 h-12 w-12 rounded-full border ${tone.ring}`} />
        </>
      ) : null}
      {!imageSrc && shown && (
        compact ? (
          <span className={`relative text-[26px] font-bold leading-none ${tone.id}`}>{shown.slice(0, 1)}</span>
        ) : (
          <span className={`relative max-w-full px-1 text-center font-bold leading-tight ${tone.id} ${NAME_CLASS[kind]}`}>
            {shown}
          </span>
        )
      )}
      {!imageSrc && role && !compact && (
        <span className={`relative mt-1 text-[8px] leading-none tracking-wide text-slate-500 ${kind === 'warehouse' ? 'md:text-[9px]' : ''}`}>
          {kind === 'hero' ? `${role} · 16:9` : role}
        </span>
      )}
    </span>
  );
}

export default memo(StarArtBase);
