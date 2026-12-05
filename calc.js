// Cálculos do app: dano, confrontos 1x1, notas de ginásio/liga e lucro de farm.
// Modelo aproximado do combate em tempo real do pokeAFK (guia "Combate e golpes"):
// dano da 3ª geração, STAB 1,5×, tipos, recarga de cada golpe e intervalo geral entre golpes.
const Calc = (() => {
  const NIVEL_PADRAO = 100;
  const MULTI = { EFFECT_MULTI_HIT: 3, EFFECT_DOUBLE_HIT: 2, EFFECT_TWINEEDLE: 2, EFFECT_TRIPLE_KICK: 6, EFFECT_RAMPAGE: 3 };
  const IGNORAR = new Set(['EFFECT_EXPLOSION', 'EFFECT_COUNTER', 'EFFECT_MIRROR_COAT', 'EFFECT_BIDE', 'EFFECT_ENDEAVOR', 'EFFECT_PAIN_SPLIT', 'EFFECT_PERISH_SONG', 'EFFECT_FUTURE_SIGHT', 'EFFECT_DREAM_EATER', 'EFFECT_SNORE', 'EFFECT_SPIT_UP']);

  let D = null;

  function status(base, nivel) {
    const f = b => Math.floor((2 * b + 15) * nivel / 100);
    return { hp: f(base.hp) + nivel + 10, atk: f(base.atk) + 5, def: f(base.def) + 5, spa: f(base.spa) + 5, spd: f(base.spd) + 5, spe: base.spe };
  }

  function efetividade(tipo, tiposAlvo) {
    let m = 1;
    for (const t of tiposAlvo) m *= D.tipos[tipo]?.[t] ?? 1;
    return m;
  }

  // Intervalo geral entre golpes: 2 s (lento) a 0,7 s (rápido); a fórmula exata do jogo não é pública.
  const intervalo = velBase => 2 - 1.3 * Math.min(1, Math.max(0, (velBase - 20) / 130));

  function golpeCausaDano(id) {
    const g = D.golpes[id];
    if (!g || g.category === 'status' || IGNORAR.has(g.effect)) return false;
    if (g.power > 1) return true;
    return ['EFFECT_OHKO', 'EFFECT_LEVEL_DAMAGE', 'EFFECT_DRAGON_RAGE', 'EFFECT_SONICBOOM', 'EFFECT_SUPER_FANG', 'EFFECT_PSYWAVE'].includes(g.effect);
  }

  // Dano esperado de um uso do golpe (já com precisão).
  function dano(id, atacante, alvo) {
    const g = D.golpes[id];
    const ef = efetividade(g.type, alvo.types);
    if (ef === 0) return 0;
    const prec = g.accuracy > 0 ? Math.min(g.accuracy, 100) / 100 : 1;
    const L = atacante.nivel;
    let d;
    if (g.power <= 1) {
      d = { EFFECT_OHKO: alvo.st.hp / 4, EFFECT_SUPER_FANG: alvo.st.hp / 4, EFFECT_LEVEL_DAMAGE: L, EFFECT_PSYWAVE: L, EFFECT_DRAGON_RAGE: 40, EFFECT_SONICBOOM: 20 }[g.effect] ?? 0;
      return d * prec * (atacante.fator ? atacante.fator(id) : 1);
    }
    const fisico = g.category === 'physical';
    const a = fisico ? atacante.st.atk : atacante.st.spa;
    const def = fisico ? alvo.st.def : alvo.st.spd;
    d = ((2 * L / 5 + 2) * g.power * a / def / 50 + 2);
    if (atacante.types.includes(g.type)) d *= 1.5;
    // Focus Punch falha se o usuário apanhar durante a concentração: chance de o alvo não atacar nesse tempo.
    if (g.effect === 'EFFECT_FOCUS_PUNCH') d *= Math.exp(-(g.cast || 1) / (alvo.gcd || 1));
    return d * ef * prec * (MULTI[g.effect] ?? 1) * (atacante.fator ? atacante.fator(id) : 1);
  }

  // Faixas das caças (guia "Caça"): bando médio, esquiva dos selvagens e dano de cada um.
  // Faixas 1–3 soltam um selvagem por vez; 4–6 em bandos de 2 ou 3 (contamos 2,5).
  const FAIXAS = [null, [1, 0, 1], [1, 0, 0.5], [1, 0, 0.33], [2.5, 0.3, 0.25], [2.5, 0.4, 0.2], [2.5, 0.5, 0.17]];
  const faixaDoNivel = lv => lv <= 15 ? 1 : lv <= 25 ? 2 : lv <= 35 ? 3 : lv <= 45 ? 4 : lv <= 55 ? 5 : 6;
  const ESQUIVAVEL = new Set(['projectile', 'beam', 'dash', 'cone', 'circle', 'area', 'leap']);
  const VARIOS = { cone: 1, circle: 1, area: 1, leap: 1, beam: 0.6 }; // feixe: a linha pega menos do bando
  // Quanto um golpe rende na caça em relação ao 1x1: acerta mais do bando, mas pode ser esquivado.
  function fatorCaca(faixa) {
    const [bando, esq] = FAIXAS[faixa];
    return id => {
      const s = D.golpes[id].shape;
      const alvos = VARIOS[s] ? 1 + (bando - 1) * VARIOS[s] : 1;
      return (alvos > 1 ? alvos * 0.75 : 1) * (ESQUIVAVEL.has(s) ? 1 - esq : 1);
    };
  }

  // Dano por segundo usando até 4 golpes: os mais fortes primeiro, cada um limitado pela própria recarga
  // e todos juntos pelo intervalo geral.
  function dpsDeDanos(danos, golpes, gcd) {
    const ordem = danos.map((d, i) => i).sort((x, y) => danos[y] - danos[x]);
    let sobra = 1 / gcd, total = 0;
    for (const i of ordem) {
      if (sobra <= 0 || danos[i] <= 0) break;
      const g = D.golpes[golpes[i]];
      const custo = g.effect === 'EFFECT_RECHARGE' ? (gcd + 1.5) / gcd : 1;
      const taxa = Math.min(1 / Math.max(g.cd || 1, gcd), sobra / custo);
      total += taxa * danos[i];
      sobra -= taxa * custo;
    }
    return total;
  }

  function lutador(id, nivel, golpes) {
    const s = D.especies[id];
    return { id: +id, name: s.name, types: s.types, nivel, st: status(s.base, nivel), gcd: intervalo(s.base.spe), golpes };
  }

  // Golpes que a espécie aprende subindo de nível (o moveset "natural").
  function golpesNaturais(id) {
    return [...new Set(D.especies[id].learnset.map(([, g]) => g))].filter(golpeCausaDano);
  }

  // Golpes disponíveis em cada modo: só por nível; + HMs da Loja de Celadon (compra garantida com ₽);
  // + todos os TMs (TM Box, Mini TM Box e Dojo de Saffron, que dependem de sorteio ou missão).
  const MODOS = { natural: [], loja: ['loja'], tm: ['loja', 'box', 'mini', 'dojo', 'tm'] };
  let modo = 'natural';
  function golpesDisponiveis(id) {
    const fontes = MODOS[modo];
    const extra = Object.values(D.tms || {}).filter(t => fontes.includes(t.fonte) && t.dex.includes(+id)).map(t => t.move);
    return [...new Set([...golpesNaturais(id), ...extra.filter(golpeCausaDano)])];
  }

  function dps(atacante, alvo, golpes = atacante.golpes) {
    return dpsDeDanos(golpes.map(g => dano(g, atacante, alvo)), golpes, atacante.gcd);
  }

  // Escolhe 4 golpes, um de cada vez, o que mais aumenta o dano contra o conjunto de alvos.
  function escolher4(atacante, candidatos, alvos) {
    const mat = candidatos.map(g => alvos.map(a => dano(g, atacante, a) / a.st.hp));
    const escolhidos = [];
    while (escolhidos.length < 4 && escolhidos.length < candidatos.length) {
      let melhor = -1, nota = -1;
      for (let c = 0; c < candidatos.length; c++) {
        if (escolhidos.includes(c)) continue;
        const set = [...escolhidos, c];
        let soma = 0;
        for (let t = 0; t < alvos.length; t++) soma += dpsDeDanos(set.map(i => mat[i][t]), set.map(i => candidatos[i]), atacante.gcd);
        if (soma > nota) { nota = soma; melhor = c; }
      }
      escolhidos.push(melhor);
    }
    return escolhidos.map(i => candidatos[i]);
  }

  // Fração de vitória de A contra B (0 a 1): quanto antes A derruba B do que B derruba A.
  function confronto(A, B) {
    const da = dps(A, B), db = dps(B, A);
    const tA = da > 0 ? B.st.hp / da : Infinity, tB = db > 0 ? A.st.hp / db : Infinity;
    if (tA === Infinity && tB === Infinity) return 0.5;
    if (tA === Infinity) return 0;
    if (tB === Infinity) return 1;
    return tB / (tA + tB);
  }

  // Fração de vitórias de um Pokémon (já com os golpes de farm) numa caça, contra o bando de cada faixa.
  // selvagem(dex, faixa) devolve o lutador selvagem daquela espécie.
  function vitoriaNaCaca(eu, caca, selvagem) {
    const faixa = faixaDoNivel(caca.levels[0]);
    const slots = caca.slots.filter(([d]) => D.especies[d]);
    const w = slots.reduce((s, [, p]) => s + p, 0);
    if (!w) return null;
    const meu = { ...eu, fator: fatorCaca(faixa) };
    return slots.reduce((s, [d, p]) => s + p * confronto(meu, selvagem(d, faixa)), 0) / w;
  }

  // Para a tela: vitórias de um Pokémon em todas as caças, com os golpes de farm dele e os golpes de cada selvagem.
  function farmPorCaca(dados, id, golpesFarm, golpesDe) {
    D = dados;
    const eu = lutador(id, NIVEL_PADRAO, golpesFarm);
    const base = {};
    const selvagem = (d, f) => ({ ...(base[d] ||= lutador(d, NIVEL_PADRAO, golpesDe(d))), fator: () => FAIXAS[f][2] * FAIXAS[f][0] });
    return D.cacas.map(c => vitoriaNaCaca(eu, c, selvagem));
  }

  // Treinadores da Liga agrupados (o Campeão de Kanto tem 3 times, um por inicial).
  function grupoTreinadores() {
    const g = new Map();
    for (const [k, t] of Object.entries(D.liga)) {
      const id = t.region + ':' + t.cls + ':' + t.name;
      if (!g.has(id)) g.set(id, { id, name: t.name, cls: t.cls, region: t.region, times: [], ordem: Math.max(...t.party.map(p => p.lv)) });
      g.get(id).times.push(t.party);
    }
    return [...g.values()].sort((a, b) => a.ordem - b.ordem);
  }

  // progresso(fração de 0 a 1) é chamado durante o cálculo, para a tela mostrar quanto falta.
  function analisar(dados, progresso = () => {}, modoGolpes = 'natural') {
    D = dados;
    modo = modoGolpes;
    const ids = Object.keys(D.especies);
    // 1) moveset recomendado (no modo de golpes escolhido) contra todas as espécies, no nível 100.
    const alvos100 = ids.map(id => lutador(id, NIVEL_PADRAO, []));
    const porId = {};
    let passo = 0;
    for (const a of alvos100) {
      progresso(0.35 * passo++ / alvos100.length);
      a.golpes = escolher4(a, golpesDisponiveis(a.id), alvos100);
      porId[a.id] = a;
    }
    // 2) % de counter: contra quantas espécies vence no 1x1 (mesmo nível).
    const res = {};
    passo = 0;
    for (const A of alvos100) {
      progresso(0.35 + 0.1 * passo++ / alvos100.length);
      let vence = 0;
      const lista = [];
      for (const B of alvos100) {
        if (B === A) continue;
        const f = confronto(A, B);
        if (f > 0.5) vence++;
        lista.push([B.id, f]);
      }
      lista.sort((x, y) => y[1] - x[1]);
      res[A.id] = { id: A.id, golpes: A.golpes, counter: vence / (alvos100.length - 1), vence: lista.slice(0, 8), perde: lista.slice(-8).reverse(), treinadores: {} };
    }
    // 3) ginásios e liga: para cada treinador, o melhor moveset natural contra o time dele.
    const treinadores = grupoTreinadores();
    passo = 0;
    for (const t of treinadores) {
      progresso(0.45 + 0.35 * passo++ / treinadores.length);
      for (const id of ids) {
        let somaFrac = 0, somaMargem = 0, golpesMelhor = null, venceMelhor = -1;
        for (const time of t.times) {
          const rivais = time.map(p => lutador(p.dex, p.lv, p.moves.filter(golpeCausaDano)));
          const nivelMedio = Math.round(rivais.reduce((s, r) => s + r.nivel, 0) / rivais.length);
          const eu = lutador(id, nivelMedio, []);
          eu.golpes = escolher4(eu, golpesDisponiveis(id), rivais);
          let v = 0;
          for (const r of rivais) {
            const meu = { ...eu, nivel: r.nivel, st: status(D.especies[id].base, r.nivel) };
            const f = confronto(meu, r);
            if (f > 0.5) v++;
            somaMargem += f / rivais.length;
          }
          somaFrac += v / rivais.length;
          if (v > venceMelhor) { venceMelhor = v; golpesMelhor = eu.golpes; }
        }
        res[id].treinadores[t.id] = { frac: somaFrac / t.times.length, margem: somaMargem / t.times.length, vence: venceMelhor, total: t.times[0].length, golpes: golpesMelhor };
      }
    }
    // 3b) farm: quem vence as caças que mais rendem. Cada caça pesa pelo ₽/abate dela.
    // Na caça o seu Pokémon enfrenta bandos: golpes em área acertam vários, mas os selvagens esquivam
    // e cada um bate mais fraco (o bando todo ataca junto).
    const cacas = (D.cacas || []).map(c => ({ ...c, lucro: lucroPorCaca(D, c) }));
    const pesoFarm = cacas.reduce((s, c) => s + c.lucro, 0) || 1;
    const melhoresCaca = cacas.map(() => []);
    const selvagens = {};
    for (let f = 1; f <= 6; f++) {
      const [bando, , forca] = FAIXAS[f];
      selvagens[f] = {};
      for (const B of alvos100) selvagens[f][B.id] = { ...B, fator: () => forca * bando };
    }
    passo = 0;
    for (const A of alvos100) {
      progresso(0.8 + 0.2 * passo++ / alvos100.length);
      // Moveset de farm: os 4 golpes que mais rendem na faixa 6, onde ficam quase todas as caças.
      const golpesFarm = escolher4({ ...A, fator: fatorCaca(6) }, golpesDisponiveis(A.id), alvos100);
      const eu = { ...A, golpes: golpesFarm };
      let soma = 0;
      cacas.forEach((c, i) => {
        const v = vitoriaNaCaca(eu, c, (d, f) => selvagens[f][d]);
        if (v == null) return;
        soma += c.lucro * v;
        melhoresCaca[i].push([A.id, v]);
      });
      res[A.id].farm = soma / pesoFarm;
      res[A.id].golpesFarm = golpesFarm;
    }
    for (const l of melhoresCaca) { l.sort((a, b) => b[1] - a[1]); l.length = Math.min(l.length, 40); }

    // 4) notas por critério.
    const media = (id, filtro) => {
      const ts = treinadores.filter(filtro);
      return ts.reduce((s, t) => s + res[id].treinadores[t.id].frac, 0) / ts.length;
    };
    const regioes = [...new Set(treinadores.map(t => t.region))];
    for (const id of ids) {
      const r = res[id];
      r.notas = { counter: r.counter };
      for (const reg of regioes) {
        r.notas['gin-' + reg] = media(id, t => t.region === reg && t.cls === 'LEADER');
        r.notas['liga-' + reg] = media(id, t => t.region === reg && t.cls !== 'LEADER');
      }
      r.notas.ginasios = media(id, t => t.cls === 'LEADER');
      r.notas.liga = media(id, t => t.cls !== 'LEADER');
      r.notas.geral = 0.4 * r.counter + 0.3 * r.notas.ginasios + 0.3 * r.notas.liga;
      r.notas.farm = r.farm;
    }
    return { res, treinadores, regioes, melhoresCaca };
  }

  // S = 5% melhores, A = 15%, B = 30%, C = 30%, D = resto.
  function tiers(lista, nota) {
    const ord = [...lista].sort((a, b) => nota(b) - nota(a));
    const cortes = [['S', 0.05], ['A', 0.20], ['B', 0.50], ['C', 0.80], ['D', 1]];
    const out = Object.fromEntries(cortes.map(([t]) => [t, []]));
    ord.forEach((x, i) => out[cortes.find(([, c]) => (i + 1) / ord.length <= c + 1e-9)[0]].push(x));
    return out;
  }

  // Lucro esperado por Pokémon derrotado. A chance mostrada no site é a chance da tabela ÷ 4.
  function lucroPorAbate(dados, id) {
    const itens = (dados.drops[id] || []).map(([item, chance]) => {
      const it = dados.itens[item] || { name: item, sell: 0 };
      const p = chance / 4;
      return { item, nome: it.name, chance: p, preco: it.sell, valor: p * it.sell };
    });
    return { total: itens.reduce((s, x) => s + x.valor, 0), itens: itens.sort((a, b) => b.valor - a.valor) };
  }

  function lucroPorCaca(dados, caca) {
    const pesoTotal = caca.slots.reduce((s, [, w]) => s + w, 0);
    return caca.slots.reduce((s, [dex, w]) => s + lucroPorAbate(dados, dex).total * w / pesoTotal, 0);
  }

  // XP de um abate, como no código do jogo: fórmula da 3ª geração × koExpMult, com corte por espécie
  // (Chansey, Blissey) e piso por região.
  function xpPorAbate(dados, dex, nivel, regiao) {
    const k = dados.xp;
    return Math.max(1, Math.round(Math.floor(dados.especies[dex].expYield * (k.cut[dex] ?? 1) * nivel / 7) * k.mult), k.floor[regiao] || 0);
  }

  // XP de abater uma espécie numa caça (no nível do meio da faixa) e, se vier o seu Pokémon com os golpes
  // de farm, XP por minuto = XP ÷ tempo para derrubar esse selvagem com o dano por segundo dele,
  // no meuNivel ou, sem ele, no mesmo nível da caça; shiny tem todos os atributos ×1,5.
  // O tempo não conta andar até o bando nem esperar o próximo aparecer, então o XP/min é um teto.
  function xpNaCaca(dados, caca, dex, id, golpes, meuNivel, shiny) {
    D = dados;
    const nivel = Math.round((caca.levels[0] + caca.levels[1]) / 2);
    const abate = xpPorAbate(D, dex, nivel, caca.region);
    if (id == null) return { abate, porMin: null };
    const eu = { ...lutador(id, meuNivel || nivel, golpes), fator: fatorCaca(faixaDoNivel(caca.levels[0])) };
    if (shiny) eu.st = Object.fromEntries(Object.entries(eu.st).map(([k, v]) => [k, v * 1.5]));
    const alvo = lutador(dex, nivel, []), v = dps(eu, alvo);
    return { abate, porMin: v > 0 ? 60 * abate * v / alvo.st.hp : 0 };
  }

  // Venda ao balconista (código do jogo): o maior entre preço do nível × fator do Tier de captura,
  // o piso regional de Hoenn e o piso da espécie. A curva interpola em escala log entre os pontos e segue além do último.
  function vendaBalconista(dados, dex, nivel) {
    const c = dados.captura, k = c.curve;
    let preco = k[0][1];
    if (nivel > k[0][0]) {
      let i = k.findIndex(([l]) => l >= nivel); if (i < 0) i = k.length - 1;
      const [[l0, p0], [l1, p1]] = [k[i - 1], k[i]];
      preco = p0 * Math.pow(p1 / p0, Math.log(nivel / l0) / Math.log(l1 / l0));
    }
    const arred = x => { const a = x < 100 ? 5 : x < 1e3 ? 10 : x < 1e4 ? 100 : 1e3; return Math.max(a, Math.round(x / a) * a); };
    const tier = Object.keys(c.tier).find(t => c.tier[t].includes(+dex));
    const fator = c.first.includes(+dex) ? c.groups.first : c.groups[tier];
    if (fator === undefined) return 0;
    const [ini, fim] = c.regionSale.dex, piso = c.regionFloor.find(f => dex >= f.dex[0] && dex <= f.dex[1]);
    const pisoRegiao = dex >= ini && dex <= fim && piso ? arred((piso.lines.includes(+dex) ? piso.strong : piso.min) * c.regionSale.share / (1 + c.profitTo)) : 0;
    return Math.max(arred(preco * fator), pisoRegiao, c.speciesSale[dex] ?? 0);
  }

  // Nível de quem você captura numa caça: Johto/Hoenn pelo estágio na linha de evolução, Outland/Orre/Nightmare fixo,
  // o resto 70–80% do nível do selvagem (aqui o meio, 75%), de 5 até o teto.
  function nivelCapturado(dados, dex, regiao, nivelSelvagem) {
    const c = dados.captura, E = dados.especies;
    const pre = {}; for (const id in E) for (const n of E[id].evo || []) pre[n] ??= +id;
    let base = +dex, estagio = 1; while (pre[base] && estagio < 10) { base = pre[base]; estagio++; }
    const comp = (id, n) => n > 0 ? 1 + Math.max(0, ...(E[id]?.evo || []).map(x => comp(x, n - 1))) : 1;
    const nv = c.caughtStageLevel[regiao]?.[comp(base, 5)]?.[estagio - 1];
    if (nv) return Math.min(c.maxLevel, nv);
    if (c.caughtRegionLevel[regiao]) return Math.min(c.maxLevel, c.caughtRegionLevel[regiao]);
    const [a, b] = c.caughtLevel;
    return Math.min(c.caughtMaxLevel, c.maxLevel, Math.max(5, Math.round(nivelSelvagem * (a + b) / 2)));
  }

  // Mude VERSAO sempre que o cálculo mudar: invalida o resultado guardado no navegador.
  return { VERSAO: 6, MODOS, analisar, farmPorCaca, tiers, lucroPorAbate, lucroPorCaca, xpPorAbate, xpNaCaca, vendaBalconista, nivelCapturado, efetividade: (d, t, ts) => { D = d; return efetividade(t, ts); }, _interno: { confronto, lutador, golpesNaturais, golpesDisponiveis, escolher4, usarModo: m => { modo = m; } } };
})();

if (typeof module !== 'undefined') module.exports = Calc;
