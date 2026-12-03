// ATUALIZAR OS DADOS DO APP
// 1. Abra https://pokeafk.io/pokepedia/pokemon no navegador.
// 2. Aperte F12, vá na aba Console, cole este arquivo inteiro e aperte Enter.
// 3. O navegador baixa um "dados.js": coloque-o na pasta do app, substituindo o antigo.
async function extrairDadosPokeAFK() {
  // Segue os imports a partir dos bundles da página para achar todos os módulos.
  const fila = [...document.querySelectorAll('script[src*="/assets/"]')].map(s => new URL(s.src).pathname.split('/').pop());
  const vistos = new Set();
  while (fila.length) {
    const f = fila.pop();
    if (vistos.has(f)) continue;
    vistos.add(f);
    const src = await (await fetch('/assets/' + f)).text();
    for (const m of src.matchAll(/["'`]\.\/([\w.-]+\.js)["'`]/g)) fila.push(m[1]);
  }
  const mods = [];
  for (const f of vistos) { try { mods.push(await import('/assets/' + f)); } catch (e) { console.warn('não carregou', f, e); } }

  // Acha cada tabela pelo formato, não pelo nome minificado (que muda a cada atualização do site).
  const achar = (teste, nome) => {
    for (const m of mods) for (const v of Object.values(m)) { try { if (v && typeof v === 'object' && teste(v)) return v; } catch {} }
    throw new Error('Não achei a tabela de ' + nome + ' — o site mudou de formato.');
  };
  const especies = achar(v => v[6]?.key === 'charizard' && v[6]?.learnset, 'espécies');
  const golpes = achar(v => v[1]?.key === 'POUND' && v[1]?.category, 'golpes');
  const formas = achar(v => v[1]?.key === 'POUND' && 'cd' in v[1], 'recarga dos golpes');
  const tipos = achar(v => v.normal?.ghost === 0 && v.fire, 'tabela de tipos');
  const itens = achar(v => v['poke-ball']?.sell !== undefined && v.charcoal, 'itens');
  const drops = achar(v => Object.keys(v).length >= 380 && Array.isArray(v[6]) && Array.isArray(v[6][0]) && typeof v[6][0][1] === 'number', 'drops');
  const treinadores = achar(v => v.TRAINER_KANTO_LEADER_BROCK?.party, 'treinadores');
  const cacas = achar(v => Array.isArray(v.default?.hunts), 'caças').default.hunts;
  const tabTM = achar(v => v['hm-surf']?.dex && v['tm-ember']?.dex, 'TMs e HMs');
  const precos = achar(v => v['hm-surf']?.price !== undefined && v['poke-ball'], 'preços');

  // De onde vem cada TM: as listas da TM Box e da Mini TM Box só existem no texto do bundle.
  let fonteTM = '';
  for (const f of vistos) fonteTM += await (await fetch('/assets/' + f)).text();
  const box = new Set([...fonteTM.matchAll(/\{item:"(tm-[\w-]+)",move:"\w+",name:"[^"]*",tm:"TM\d+"/g)].map(x => x[1]));
  const mini = new Set([...fonteTM.matchAll(/\{item:"(tm-[\w-]+)",move:"\w+",name:"[^"]*",icon:"TM\d+"/g)].map(x => x[1]));
  const DOJO = ['tm-fire-punch', 'tm-ice-punch', 'tm-thunder-punch'];
  const tms = Object.fromEntries(Object.entries(tabTM).map(([k, v]) => [k, { move: v.move, dex: v.dex, preco: precos[k]?.price || 0,
    fonte: k.startsWith('hm-') ? 'loja' : DOJO.includes(k) ? 'dojo' : box.has(k) ? 'box' : mini.has(k) ? 'mini' : 'tm' }]));

  // Só a 1ª luta de líderes, Elite dos Quatro e Campeão (sem revanches nem chefes de equipe vilã).
  const liga = {};
  for (const [k, t] of Object.entries(treinadores)) {
    if (['LEADER', 'ELITE FOUR', 'CHAMPION'].includes(t.cls) && !/_2$|REMATCH/.test(k)) liga[k] = { name: t.name, cls: t.cls, region: t.region || 'hoenn', party: t.party.map(p => ({ dex: p.dex, lv: p.lv, moves: p.moves })) };
  }

  const n = o => Object.keys(o).length;
  if (n(especies) < 380 || n(golpes) < 300 || n(tipos) < 18 || n(liga) < 20) throw new Error('Dados incompletos: ' + JSON.stringify({ especies: n(especies), golpes: n(golpes), tipos: n(tipos), liga: n(liga) }));

  const dados = {
    geradoEm: new Date().toISOString(),
    especies: Object.fromEntries(Object.entries(especies).map(([id, s]) => [id, { key: s.key, name: s.name, types: s.types, base: s.base, learnset: s.learnset }])),
    golpes: Object.fromEntries(Object.entries(golpes).map(([id, g]) => [id, { name: g.name, type: g.type, power: g.power, accuracy: g.accuracy, category: g.category, effect: g.effect, cd: formas[id]?.cd, cast: formas[id]?.cast, shape: formas[id]?.shape }])),
    tipos,
    itens: Object.fromEntries(Object.entries(itens).map(([k, i]) => [k, { name: i.name, sell: i.sell, cat: i.cat }])),
    drops,
    liga,
    tms,
    cacas: cacas.map(h => ({ name: h.name, region: h.region, levels: h.levels, slots: h.slots.map(s => [s.dex, s.w, s.fm || '']) })),
  };
  return 'self.DADOS = ' + JSON.stringify(dados) + ';\n';
}

extrairDadosPokeAFK().then(txt => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/javascript' }));
  a.download = 'dados.js';
  a.click();
  console.log('dados.js baixado (' + Math.round(txt.length / 1024) + ' KB)');
}, e => console.error(e));
