import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info, X } from 'lucide-react';
import type { StarRecipeId, StarRecipeInput, StarTechId } from '@/types/starTech';
import type { StarItemRequirementLine } from '@/lib/starTech/inventory';
import { getStarItemTierLabel, getStarRecipeName } from '@/lib/starTech/inventory';
import { getStarRecipeRequiredTech } from '@/lib/starTech/gates';
import { STAR_BUILDING_BY_ID, STAR_RECIPE_BY_ID, STAR_TECH_BY_ID } from '@/data/starTech/index';
import { getMaterialName } from '@/data/materialNames';
import { getPlanetGoodName } from '@/data/planetGoods';
import StarArt from './StarArt';

function inputName(input: StarRecipeInput): string {
  if (input.source === 'raw') return getMaterialName(input.id);
  if (input.source === 'starMaterial') return getStarRecipeName(input.id);
  return getPlanetGoodName(input.id);
}

function inputTone(input: StarRecipeInput): string {
  if (input.source === 'raw') return 'border-slate-700/70 bg-slate-900/50 text-slate-300';
  if (input.source === 'starMaterial') return 'border-cyan-500/25 bg-cyan-500/[0.06] text-cyan-100/90';
  return 'border-amber-500/20 bg-amber-500/[0.05] text-amber-100/85';
}

function StarItemGuideDialog({ line, onClose }: { line: StarItemRequirementLine; onClose: () => void }) {
  const titleId = useId();
  const def = STAR_RECIPE_BY_ID[line.id as StarRecipeId];
  const building = def ? STAR_BUILDING_BY_ID[def.buildingId] : undefined;
  const requiredTechId = def ? getStarRecipeRequiredTech(def.id) : '';
  const requiredTech = requiredTechId ? STAR_TECH_BY_ID[requiredTechId as StarTechId] : undefined;
  const missing = line.missing > 0;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  if (!def || !building) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/75 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-cyan-400/20 bg-slate-950 shadow-[0_-20px_60px_-20px_rgba(34,211,238,0.28)] sm:rounded-2xl sm:shadow-[0_28px_80px_-22px_rgba(34,211,238,0.34)]"
      >
        <div className="h-[2px] shrink-0 bg-gradient-to-r from-cyan-400 via-sky-400 to-violet-400" aria-hidden="true" />
        <div className="flex items-start gap-3 border-b border-slate-800/80 px-4 pb-3 pt-4 md:px-5">
          <span className="shrink-0" aria-hidden="true">
            <StarArt kind="warehouse" id={def.id} tier={def.tier} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-md border border-cyan-400/25 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-cyan-200">
                {getStarItemTierLabel(def.id)}
              </span>
              <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                missing
                  ? 'border-red-400/30 bg-red-500/10 text-red-300'
                  : 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
              }`}>
                {missing ? `还差 ${line.missing}` : '库存充足'}
              </span>
            </div>
            <h3 id={titleId} className="mt-1.5 truncate text-base font-bold tracking-wide text-slate-50 md:text-lg">
              {getStarRecipeName(def.id)} · 获取指引
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{def.description}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭指引"
            autoFocus
            className="-mr-1 -mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3.5 md:px-5">
          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded-lg border border-slate-800 bg-slate-900/55 px-2.5 py-2">
              <div className="text-[9.5px] tracking-wide text-slate-500">当前库存</div>
              <div className="mt-0.5 font-mono text-lg font-bold leading-none text-slate-100">{line.have}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/55 px-2.5 py-2">
              <div className="text-[9.5px] tracking-wide text-slate-500">本次需要</div>
              <div className="mt-0.5 font-mono text-lg font-bold leading-none text-slate-100">{line.need}</div>
            </div>
            <div className={`rounded-lg border px-2.5 py-2 ${
              missing ? 'border-red-500/25 bg-red-500/[0.07]' : 'border-emerald-500/20 bg-emerald-500/[0.05]'
            }`}>
              <div className="text-[9.5px] tracking-wide text-slate-500">{missing ? '还差' : '状态'}</div>
              <div className={`mt-0.5 font-mono text-lg font-bold leading-none ${missing ? 'text-red-300' : 'text-emerald-300'}`}>
                {missing ? line.missing : '齐备'}
              </div>
            </div>
          </div>

          <section className="rounded-xl border border-slate-800 bg-slate-900/55 px-3 py-2.5">
            <div className="text-[10px] font-bold tracking-[0.16em] text-slate-500">获取方式</div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sm font-bold text-slate-100">{building.name}</span>
              <span className="rounded-md border border-slate-700/70 bg-slate-950/60 px-1.5 py-0.5 text-[10px] text-slate-400">
                {def.turns} 回合/批 · 产出 1 件
              </span>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
              解锁科技：<span className="text-slate-200">{requiredTech ? requiredTech.name : '未知'}</span>
            </p>
          </section>

          <section>
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-bold tracking-wide text-slate-300">配方 · 每批消耗</h4>
              <span className="text-[10px] text-slate-500">共 {def.inputs.length} 项</span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {def.inputs.map((input) => (
                <span
                  key={`${input.source}-${input.id}`}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] leading-tight ${inputTone(input)}`}
                >
                  <span>{inputName(input)}</span>
                  <span className="font-mono text-slate-400">×{input.amount}</span>
                </span>
              ))}
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
              上方材料足量且对应建筑有空闲产线时，才能开工生产。
            </p>
          </section>
        </div>

        <div className="shrink-0 border-t border-slate-800/80 bg-slate-950/95 px-4 py-3 md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[40px] w-full items-center justify-center rounded-lg border border-cyan-400/30 bg-cyan-500/10 text-sm font-bold text-cyan-100 transition-colors hover:bg-cyan-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
          >
            知道了
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** 星工实物需求小标签：点击打开获取指引（建筑 / 科技样件 / 领袖升级 / 奇观 / 造舰共用） */
export function StarItemNeedChip({ line, className = '' }: { line: StarItemRequirementLine; className?: string }) {
  const [open, setOpen] = useState(false);
  const missing = line.missing > 0;
  const name = getStarRecipeName(line.id);
  return (
    <>
      <button
        type="button"
        onClick={(event) => { event.stopPropagation(); setOpen(true); }}
        aria-haspopup="dialog"
        aria-label={`${name}，现有 ${line.have}，需要 ${line.need}${missing ? `，还差 ${line.missing}` : ''}。点击查看获取指引`}
        className={`group inline-flex min-h-[25px] items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 ${
          missing
            ? 'border-red-500/35 bg-red-500/10 text-red-300 hover:border-red-400/60 hover:bg-red-500/15'
            : 'border-slate-700/70 bg-slate-900/45 text-slate-300 hover:border-cyan-400/45 hover:bg-cyan-500/10 hover:text-cyan-100'
        } ${className}`}
      >
        <span>{name}</span>
        <span className="font-mono tabular-nums opacity-95">{line.have}/{line.need}</span>
        {missing ? <span>(不足)</span> : <span aria-hidden="true" className="text-cyan-400/80">✓</span>}
        <Info size={11} className="opacity-55 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      </button>
      {open && <StarItemGuideDialog line={line} onClose={() => setOpen(false)} />}
    </>
  );
}

export default StarItemNeedChip;
