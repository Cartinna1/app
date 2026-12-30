import { useState, type CSSProperties } from 'react';
import { MOTHERSHIP_TEMPLATES } from '@/data/gameData';
import { ArrowRight, Atom, Check, Crown, Play, Rocket, Shield, Star, Zap } from 'lucide-react';
import './ShipSelection.css';

interface ShipSelectionProps {
  onSelect: (shipId: number) => void;
  onLoad: () => void;
  hasSave: boolean;
}

const shipIcons = [Rocket, Zap, Crown, Star, Atom, Shield];

/** 配色与定位标签只是开始界面的展示映射，顺序与 MOTHERSHIP_TEMPLATES / shipIcons 一一对应 */
const shipThemes = [
  { accent: '56 189 248', role: '资源运营' },
  { accent: '167 139 250', role: '高速机动' },
  { accent: '251 191 36', role: '金融资本' },
  { accent: '52 211 153', role: '星际贸易' },
  { accent: '129 140 248', role: '科研探索' },
  { accent: '244 114 182', role: '事件掌控' },
];

interface StarDot {
  left: string;
  top: string;
  size: string;
  opacity: number;
  bright: boolean;
}

/** 固定种子的星点布局，让每次打开开始界面都一致（也不需在组件内反复生成随机数） */
function buildStars(): StarDot[] {
  let seed = 20261230;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const stars: StarDot[] = [];
  for (let i = 0; i < 150; i++) {
    const size = 0.8 + rand() * 1.8;
    const left = `${(rand() * 100).toFixed(2)}%`;
    const top = `${(rand() * 100).toFixed(2)}%`;
    const opacity = Number((0.22 + rand() * 0.55).toFixed(2));
    stars.push({ left, top, size: `${size.toFixed(2)}px`, opacity, bright: size > 2.05 });
  }
  return stars;
}

const STAR_FIELD = buildStars();

export default function ShipSelection({ onSelect, onLoad, hasSave }: ShipSelectionProps) {
  const [selectedShipId, setSelectedShipId] = useState<number | null>(null);
  const selectedShip = selectedShipId === null
    ? null
    : MOTHERSHIP_TEMPLATES.find((ship) => ship.id === selectedShipId) ?? null;

  const handleStart = () => {
    if (selectedShipId === null) return;
    onSelect(selectedShipId);
  };

  return (
    <div className="ship-selection">
      <div className="cosmos" aria-hidden="true">
        <div className="nebula nebula-a" />
        <div className="nebula nebula-b" />
        <div className="nebula nebula-c" />
        <div className="orbit orbit-1" />
        <div className="orbit orbit-2" />
        <div className="orbit orbit-3" />
        <div id="stars">
          {STAR_FIELD.map((star, index) => (
            <span
              key={index}
              className={star.bright ? 'star bright' : 'star'}
              style={{
                left: star.left,
                top: star.top,
                width: star.size,
                height: star.size,
                opacity: star.opacity,
              }}
            />
          ))}
        </div>
        <div className="shooting" />
        <div className="grid-floor" />
      </div>

      <main className="shell">
        <header className="hero">
          <div className="eyebrow"><span className="spark">✦</span><span>星际金融远征</span></div>
          <h1>航空生涯之旅</h1>
          <p className="subtitle">选择你的母舰，开启星际金融征程</p>
        </header>

        <section aria-label="选择起始母舰">
          <div className="picker-head">
            <div className="section-title"><span className="step">STEP 01</span><span>选择你的起始母舰</span></div>
            <div className="helper">每艘母舰都拥有独特的专属技能</div>
          </div>

          <div className="ship-grid">
            {MOTHERSHIP_TEMPLATES.map((ship, index) => {
              const Icon = shipIcons[index];
              const theme = shipThemes[index];
              const isSelected = selectedShipId === ship.id;

              return (
                <button
                  key={ship.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedShipId(ship.id)}
                  className={`ship-card${isSelected ? ' is-selected' : ''}`}
                  style={{ '--accent': theme.accent } as CSSProperties}
                >
                  <div className="card-top">
                    <div className="ship-heading">
                      <span className="icon-box"><Icon size={20} aria-hidden="true" /></span>
                      <span className="name-wrap">
                        <h3 className="ship-name">{ship.name}</h3>
                        <span className="role">{theme.role}</span>
                      </span>
                    </div>
                    <span className="ship-art">
                      <img src={`/motherships/${ship.id}.png`} alt="" width={128} height={128} />
                      <span className="sel-badge" aria-hidden="true"><Check size={13} strokeWidth={3.2} /></span>
                    </span>
                  </div>

                  <p className="ship-desc">{ship.description}</p>

                  <div className="skill-box">
                    <div className="skill-head">
                      <span className="diamond" aria-hidden="true" />
                      <span>专属技能</span>
                      <span>·</span>
                      <span className="skill-name">{ship.skill.name}</span>
                    </div>
                    <p className="skill-desc">{ship.skill.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <footer className="action-dock">
          <div className="action-status" aria-live="polite">
            <span className={`status-dot${selectedShip ? '' : ' is-idle'}`} />
            {selectedShip ? (
              <>
                <span>已选择 <strong>{selectedShip.name}</strong></span>
                <span className="sep">/</span>
                <span>{selectedShip.skill.name}</span>
              </>
            ) : (
              <span>尚未选择母舰</span>
            )}
          </div>
          <div className="actions">
            <button
              type="button"
              className={`btn ${hasSave ? 'btn-ghost' : 'btn-primary'}`}
              disabled={selectedShip === null}
              onClick={handleStart}
            >
              <span>{selectedShip ? `以「${selectedShip.name}」启航` : '请先选择母舰'}</span>
              <ArrowRight size={17} aria-hidden="true" />
            </button>
            {hasSave && (
              <button type="button" className="btn btn-primary" onClick={onLoad}>
                <Play size={17} aria-hidden="true" />
                继续游戏
              </button>
            )}
          </div>
        </footer>
      </main>
    </div>
  );
}
