import { useState, memo } from 'react';
import type { Mothership } from '@/types/game';
import { MODULE_DEFINITIONS, canAffordModule, isModuleInstalled } from '@/data/modules';
import { firstMissing } from '@/lib/turn/resourceCost';
import { getMaterialName } from '@/data/materialNames';
import { getModuleArtPath, getModuleArtThumbPath } from '@/lib/moduleArt';
import { Wrench, Check, X, Clock, Zap, Sparkles } from 'lucide-react';

interface ModulePanelProps {
  ship: Mothership;
  onInstallModule: (moduleId: string) => { success: boolean; message: string };
  onUseManualModule: (moduleId: string) => { success: boolean; message: string };
}

const TYPE_TABS = [
  { id: 'all', label: '全部' },
  { id: 'per_turn', label: '每回合' },
  { id: 'passive', label: '被动' },
  { id: 'manual', label: '操作' },
];

function ModulePanel({ ship, onInstallModule, onUseManualModule }: ModulePanelProps) {
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState<'success' | 'error'>('success');
  const [activeType, setActiveType] = useState<string>('all');

  const handleInstall = (moduleId: string) => {
    const result = onInstallModule(moduleId);
    setMessage(result.message);
    setMessageType(result.success ? 'success' : 'error');
    setTimeout(() => setMessage(''), 5000);
  };

  const handleUse = (moduleId: string) => {
    try {
      const result = onUseManualModule(moduleId);
      if (!result) {
        setMessage('操作失败：无返回结果');
        setMessageType('error');
        return;
      }
      setMessage(result.message || '操作完成');
      setMessageType(result.success ? 'success' : 'error');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '未知错误';
      setMessage(`操作失败: ${msg}`);
      setMessageType('error');
    }
    setTimeout(() => setMessage(''), 5000);
  };

  const getEffectIcon = (type: string) => {
    switch (type) {
      case 'per_turn': return <Zap size={14} className="text-yellow-400" />;
      case 'passive': return <Sparkles size={14} className="text-cyan-400" />;
      case 'manual': return <Clock size={14} className="text-orange-400" />;
      default: return null;
    }
  };

  const getEffectLabel = (type: string) => {
    switch (type) {
      case 'per_turn': return '每回合';
      case 'passive': return '被动';
      case 'manual': return '操作';
      default: return '';
    }
  };

  return (
    <div>
      <h2 className="text-xl md:text-2xl font-bold text-white mb-3 md:mb-4 flex items-center gap-2">
        <Wrench size={22} className="text-cyan-400" />
        母舰改造
      </h2>
      <p className="text-xs md:text-sm text-slate-400 mb-3 md:mb-4">
        花费资源安装装置来强化你的母舰。每种装置只能安装一次。
      </p>

      {/* 资源显示 */}
      <div className="grid grid-cols-3 gap-2 md:gap-4 mb-4 md:mb-6">
        <div className="bg-slate-900/60 border border-amber-700/30 rounded-xl p-3 text-center">
          <p className="text-[10px] text-amber-400 mb-1">食物</p>
          <p className="text-lg md:text-xl font-bold text-amber-300">{ship.food}</p>
        </div>
        <div className="bg-slate-900/60 border border-slate-600/30 rounded-xl p-3 text-center">
          <p className="text-[10px] text-slate-400 mb-1">合金</p>
          <p className="text-lg md:text-xl font-bold text-slate-300">{ship.alloy}</p>
        </div>
        <div className="bg-slate-900/60 border border-purple-700/30 rounded-xl p-3 text-center">
          <p className="text-[10px] text-purple-400 mb-1">星尘</p>
          <p className="text-lg md:text-xl font-bold text-purple-300">{ship.stardust}</p>
        </div>
      </div>

      {/* 已安装装置 */}
      {ship.modules.length > 0 && (
        <div className="mb-4 md:mb-6">
          <h3 className="text-sm font-bold text-slate-300 mb-2">已安装 ({ship.modules.length}/{MODULE_DEFINITIONS.length})</h3>
          <div className="space-y-2">
            {ship.modules.map((mod) => {
              const def = MODULE_DEFINITIONS.find((d) => d.id === mod.id);
              if (!def) return null;
              const onCooldown = mod.cooldown > 0;
              return (
                <div
                  key={mod.id}
                  className="relative flex min-h-[96px] items-center justify-between overflow-hidden rounded-lg border border-green-700/30 bg-slate-800/60 p-3 md:h-[112px]"
                >
                  {/* 配图：整幅铺满 + 左侧压暗（手机走 960 缩略图，桌面读 1440 原图；只下载命中的那一张） */}
                  <picture className="pointer-events-none absolute inset-0 block">
                    <source media="(max-width: 767px)" srcSet={getModuleArtThumbPath(def.id)} />
                    <img
                      src={getModuleArtPath(def.id)}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      decoding="async"
                      onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                      className="h-full w-full select-none object-cover object-center"
                    />
                  </picture>
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-slate-950 from-10% via-slate-950/80 via-55% to-transparent to-95%" />

                  <div className="relative z-10 flex items-center gap-2">
                    {getEffectIcon(def.effectType)}
                    <div>
                      <span className="text-sm font-bold text-slate-200">{def.name}</span>
                      <span className="text-[10px] text-green-400 ml-2">已安装</span>
                      <p className="text-[10px] text-slate-400">{def.effectDescription}</p>
                    </div>
                  </div>
                  {def.effectType === 'manual' && (
                    (() => {
                      // 资源是否足够：读装置数据 manualCost（唯一真值），与结算 useManualModule 同源，
                      // 不再各自硬编码 500/50/30
                      const missing = firstMissing(ship, undefined, def.manualCost || {});
                      const canUse = !onCooldown && !missing;
                      const reason = missing || '';
                      return (
                        <button
                          onClick={() => canUse && handleUse(mod.id)}
                          disabled={!canUse}
                          className={`relative z-10 px-3 py-1.5 rounded text-xs font-bold transition-colors ${
                            onCooldown
                              ? 'bg-slate-700 text-slate-500 cursor-not-allowed'
                              : canUse
                                ? 'bg-orange-600 hover:bg-orange-500 text-white'
                                : 'bg-red-900/40 text-red-400 cursor-not-allowed'
                          }`}
                        >
                          {onCooldown ? `冷却 ${mod.cooldown} 回合` : canUse ? '使用' : reason || '资源不足'}
                        </button>
                      );
                    })()
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 可用装置列表 */}
      <h3 className="text-sm font-bold text-slate-300 mb-2">可用装置</h3>

      {/* 类型筛选 - 横向滚动 */}
      <div className="flex gap-1.5 mb-3 overflow-x-auto pb-1 scrollbar-hide">
        {TYPE_TABS.map((tab) => {
          const count = tab.id === 'all'
            ? MODULE_DEFINITIONS.filter((d) => !isModuleInstalled(ship, d.id)).length
            : MODULE_DEFINITIONS.filter((d) => !isModuleInstalled(ship, d.id) && d.effectType === tab.id).length;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveType(tab.id)}
              className={`flex-shrink-0 px-2.5 py-1 rounded-md text-xs font-bold border transition-all ${
                activeType === tab.id
                  ? 'bg-cyan-600/30 text-cyan-400 border-cyan-500/60'
                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:border-slate-500'
              }`}
            >
              {tab.label}
              <span className="ml-1 text-slate-500">({count})</span>
            </button>
          );
        })}
      </div>

      <div className="space-y-2 md:space-y-3">
        {MODULE_DEFINITIONS
          .filter((def) => !isModuleInstalled(ship, def.id))
          .filter((def) => activeType === 'all' || def.effectType === activeType)
          .sort((a, b) => {
            const affordA = canAffordModule(ship, a);
            const affordB = canAffordModule(ship, b);
            if (affordA && !affordB) return -1;
            if (!affordA && affordB) return 1;
            return 0;
          })
          .map((def) => {
          const affordable = canAffordModule(ship, def);

          return (
            <div key={def.id} className={`relative overflow-hidden rounded-xl border bg-slate-900/60 p-3 md:min-h-[148px] md:p-4 ${affordable ? 'border-slate-700' : 'border-slate-800 opacity-50'}`}>
              {/* 配图只挂桌面：手机端这张卡有 4 行文字 + 消耗标签 + 整宽按钮，叠图会打架 */}
              <picture className="pointer-events-none absolute inset-0 hidden md:block">
                <img
                  src={getModuleArtPath(def.id)}
                  alt=""
                  aria-hidden="true"
                  loading="lazy"
                  decoding="async"
                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                  className="h-full w-full select-none object-cover object-center"
                />
              </picture>
              <div className="pointer-events-none absolute inset-0 hidden bg-gradient-to-r from-slate-950 from-10% via-slate-950/80 via-55% to-transparent to-95% md:block" />

              <div className="relative z-10 flex items-start justify-between mb-2">
                <div className="flex items-center gap-2">
                  {getEffectIcon(def.effectType)}
                  <h4 className="font-bold text-slate-100 text-sm md:text-base">{def.name}</h4>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">{getEffectLabel(def.effectType)}</span>
                </div>
              </div>
              <p className="relative z-10 text-xs text-slate-400 mb-2">{def.description}</p>

              {/* 消耗 */}
              <div className="relative z-10 flex flex-wrap gap-2 mb-3">
                {def.costFood > 0 && <span className="text-[10px] bg-amber-900/30 text-amber-400 px-2 py-0.5 rounded">食物 {def.costFood}</span>}
                {def.costAlloy > 0 && <span className="text-[10px] bg-slate-700/50 text-slate-300 px-2 py-0.5 rounded">合金 {def.costAlloy}</span>}
                {def.costStardust > 0 && <span className="text-[10px] bg-purple-900/30 text-purple-400 px-2 py-0.5 rounded">星尘 {def.costStardust}</span>}
                {def.costGold && def.costGold > 0 && <span className="text-[10px] bg-yellow-900/30 text-yellow-400 px-2 py-0.5 rounded">金币 {def.costGold}</span>}
                {def.costMaterials && Object.entries(def.costMaterials).map(([matId, cost]) => (
                  <span key={matId} className="text-[10px] bg-blue-900/30 text-blue-400 px-2 py-0.5 rounded">
                    {getMaterialName(matId)} {cost}
                  </span>
                ))}
              </div>

              <button
                onClick={() => handleInstall(def.id)}
                disabled={!affordable}
                className={`relative z-10 w-full py-2 rounded-lg text-sm font-bold transition-colors flex items-center justify-center gap-1 md:w-[200px] ${
                  affordable
                    ? 'bg-cyan-600 hover:bg-cyan-500 text-white'
                    : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                }`}
              >
                {affordable ? (
                  <><Check size={14} /> 安装</>
                ) : (
                  <><X size={14} /> 资源不足</>
                )}
              </button>
            </div>
          );
        })}
      </div>

      {message && (
        <div className={`mt-4 p-3 rounded-lg text-sm text-center ${messageType === 'success' ? 'bg-green-900/20 text-green-400' : 'bg-red-900/20 text-red-400'}`}>
          {message}
        </div>
      )}
    </div>
  );
}


export default memo(ModulePanel);
