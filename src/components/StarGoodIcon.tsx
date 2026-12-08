import { memo } from 'react';

/**
 * 星产图标（唯一渲染口：矿点行 + 贸易「星产」行共用）。
 *
 * 结构 = **色块 + 星产名首字占位**，上面覆盖透明底 WebP。
 * ⚠ 缺图时**不许隐藏整块**（docs/04 §12.8 H8）：`onError` 只把 `<img>` 自己藏掉，首字占位保留。
 * 尺寸：`sm` = 20px（贸易行）/ `md` = 24px（矿点行）；源图 120×120，不生成缩略图。
 */
interface StarGoodIconProps {
  /** 唯一来源 = `getPlanetGoodIcon(goodId)`（UI 不许自己拼路径） */
  iconSrc: string;
  /** 星产显示名（取首字做占位） */
  name: string;
  size?: 'sm' | 'md';
}

function StarGoodIconBase({ iconSrc, name, size = 'sm' }: StarGoodIconProps) {
  const boxClass = size === 'md' ? 'h-6 w-6 text-[11px]' : 'h-5 w-5 text-[10px]';
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[4px] border border-[#2b3550] bg-[#1b2537] font-bold text-slate-500 ${boxClass}`}
    >
      <span>{name.slice(0, 1)}</span>
      <img
        src={iconSrc}
        alt=""
        className="absolute inset-0 h-full w-full object-contain"
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).style.display = 'none';
        }}
      />
    </span>
  );
}

export default memo(StarGoodIconBase);
