'use strict';
(async () => {
  const G = await import('@/data/gameData');
  const M = await import('@/data/materialNames');
  const P = await import('@/data/planetGoods');
  const X = await import('@/data/exchangeRates');

  const matPrice = Object.fromEntries(G.INITIAL_MATERIALS.map((m) => [m.id, m.basePrice]));
  const goodPrice = Object.fromEntries(P.PLANET_GOODS.map((g) => [g.id, g.basePrice]));
  const STARDUST_GOLD = 2500; // 星尘集市 gold5000：2 星尘 → 5,000 金币

  const codes = Object.keys(G.REDEEM_CODES);
  const bad = [];
  const unknown = [];
  for (const code of codes) {
    const r = G.REDEEM_CODES[code];
    let v = 0;
    if (r.gold) v += r.gold;
    if (r.stardust) v += r.stardust * STARDUST_GOLD;
    if (r.food) v += r.food * X.FOOD_GOLD_PRICE;
    for (const [id, n] of Object.entries(r.materials || {})) {
      if (!(id in matPrice)) unknown.push(`${code}: material ${id}`);
      v += n * (matPrice[id] || 0);
    }
    for (const [id, n] of Object.entries(r.planetGoods || {})) {
      if (!(id in goodPrice)) unknown.push(`${code}: planetGood ${id}`);
      v += n * (goodPrice[id] || 0);
    }
    if (v !== 20000) bad.push(`${code}: ${v}`);
    if (r.gold && (r.stardust || r.food || r.materials || r.planetGoods)) bad.push(`${code}: gold mixed with others`);
  }
  console.log('codes:', codes.length);
  console.log('bad value:', bad.length ? bad : 'none');
  console.log('unknown ids:', unknown.length ? unknown : 'none');
  console.log('gold codes:', codes.filter((c) => G.REDEEM_CODES[c].gold === 20000));
  console.log('stardust codes:', codes.filter((c) => G.REDEEM_CODES[c].stardust));
  console.log('food codes:', codes.filter((c) => G.REDEEM_CODES[c].food));
  console.log('planetGoods codes:', codes.filter((c) => G.REDEEM_CODES[c].planetGoods));
  console.log('all values 20000:', codes.length === 30 && bad.length === 0 && unknown.length === 0);
})();
