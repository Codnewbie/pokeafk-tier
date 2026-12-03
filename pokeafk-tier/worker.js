// Roda a análise (≈10 s) fora da tela, avisando o progresso, para a página não travar.
// A página manda o modo de golpes (natural, loja ou tm) e recebe o resultado.
importScripts('dados.js', 'calc.js');
onmessage = e => {
  const modo = e.data.modo;
  let ultimo = -1;
  const res = Calc.analisar(self.DADOS, p => {
    const pc = Math.floor(p * 100);
    if (pc !== ultimo) { ultimo = pc; postMessage({ modo, progresso: p }); }
  }, modo);
  postMessage({ modo, res });
};
