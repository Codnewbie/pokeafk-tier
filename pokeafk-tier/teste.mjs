// Autoteste: node teste.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const Calc = createRequire(import.meta.url)('./calc.js');
const txt = readFileSync(new URL('./dados.js', import.meta.url), 'utf8');
const D = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
const id = nome => Object.keys(D.especies).find(k => D.especies[k].name === nome);

// Drops do Charizard conferidos na página dele: 18,8% / 10% / 8,8% / 6,3% / 0,65% / 0,35%.
const z = Calc.lucroPorAbate(D, id('Charizard'));
assert.deepEqual(z.itens.map(i => +(i.chance * 100).toFixed(2)).sort((a, b) => b - a), [18.75, 10, 8.75, 6.25, 0.65, 0.35]);
assert.ok(Math.abs(z.total - 96.6) < 0.01, 'lucro Charizard ' + z.total);

assert.equal(Calc.efetividade(D, 'water', ['fire']), 2);
assert.equal(Calc.efetividade(D, 'electric', ['ground']), 0);
assert.equal(Calc.efetividade(D, 'ice', ['grass', 'flying']), 4);

const t0 = Date.now();
const A = Calc.analisar(D);
console.log('análise em', Date.now() - t0, 'ms');
const { confronto, lutador, golpesNaturais, escolher4 } = Calc._interno;
const todos = Object.keys(D.especies).map(i => lutador(i, 100, []));
const pronto = nome => { const l = lutador(id(nome), 100, []); l.golpes = escolher4(l, golpesNaturais(l.id), todos); return l; };
assert.ok(confronto(pronto('Blastoise'), pronto('Charizard')) > 0.5, 'Blastoise deve vencer Charizard');
assert.ok(confronto(pronto('Golem'), pronto('Raichu')) > 0.5, 'Golem deve vencer Raichu');
assert.ok(confronto(pronto('Mewtwo'), pronto('Rattata')) > 0.8, 'Mewtwo deve atropelar Rattata');
assert.ok(A.res[id('Mewtwo')].notas.geral > A.res[id('Caterpie')].notas.geral);

const tiers = Calc.tiers(Object.values(A.res), r => r.notas.geral);
assert.equal(Object.values(tiers).reduce((s, l) => s + l.length, 0), 386);
console.log('S:', tiers.S.map(r => D.especies[r.id].name).join(', '));
console.log('Moveset Charizard:', A.res[id('Charizard')].golpes.map(g => D.golpes[g].name).join(', '));
const topFarm = Object.keys(D.especies).map(k => [D.especies[k].name, Calc.lucroPorAbate(D, k).total]).sort((a, b) => b[1] - a[1]).slice(0, 5);
console.log('Top farm (₽/abate):', topFarm.map(([n, v]) => n + ' ' + v.toFixed(0)).join(', '));
assert.equal(A.melhoresCaca.length, D.cacas.length);
const farmers = Object.values(A.res).sort((a, b) => b.notas.farm - a.notas.farm).slice(0, 8);
console.log('Melhores para farmar:', farmers.map(r => D.especies[r.id].name + ' ' + Math.round(r.notas.farm * 100) + '%').join(', '));
console.log('Golpes de farm:', farmers.slice(0, 4).map(r => D.especies[r.id].name + ' [' + r.golpesFarm.map(g => D.golpes[g].name + '/' + D.golpes[g].shape).join(', ') + ']').join(' | '));
assert.ok(Object.values(A.res).every(r => r.golpesFarm && r.notas.farm >= 0 && r.notas.farm <= 1));
const iMaw =D.cacas.findIndex(c => c.name.startsWith('Mawile'));
console.log('Melhores na caça', D.cacas[iMaw].name, ':', A.melhoresCaca[iMaw].slice(0, 5).map(([i, v]) => D.especies[i].name + ' ' + Math.round(v * 100) + '%').join(', '));
// farmPorCaca (usado na tela) tem de bater com o que a análise guardou em melhoresCaca.
const chz = id('Charizard');
const porCaca = Calc.farmPorCaca(D, chz, A.res[chz].golpesFarm, d => A.res[d].golpes);
const naLista = A.melhoresCaca[iMaw].find(([i]) => i === +chz);
assert.ok(naLista && Math.abs(porCaca[iMaw] - naLista[1]) < 1e-9, 'farmPorCaca difere da análise');
assert.equal(porCaca.length, D.cacas.length);

// Modos de golpes: natural só por nível; loja soma as HMs de Celadon; tm soma tudo.
const { golpesDisponiveis, usarModo } = Calc._interno;
const nomes = m => { usarModo(m); return golpesDisponiveis(id('Charizard')).map(g => D.golpes[g].name); };
assert.ok(!nomes('natural').includes('Fly') && !nomes('natural').includes('Earthquake'));
assert.ok(nomes('loja').includes('Fly') && nomes('loja').includes('Strength') && !nomes('loja').includes('Earthquake'));
assert.ok(nomes('tm').includes('Earthquake') && nomes('tm').includes('Dragon Claw'));
assert.equal(Object.values(D.tms).filter(t => t.fonte === 'loja').length, 7);
const t1 = Date.now();
const T = Calc.analisar(D, () => {}, 'tm');
console.log('análise com TM em', Date.now() - t1, 'ms');
const topTM = Object.values(T.res).sort((a, b) => b.notas.geral - a.notas.geral).slice(0, 8);
console.log('Top geral com TM:', topTM.map(r => D.especies[r.id].name + ' ' + Math.round(r.notas.geral * 100) + '%').join(', '));
console.log('Charizard com TM:', T.res[id('Charizard')].golpes.map(g => D.golpes[g].name).join(', '), '| farm', T.res[id('Charizard')].golpesFarm.map(g => D.golpes[g].name).join(', '));
console.log('ok');
