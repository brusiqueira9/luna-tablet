/* Cada gesto percorre seu repertorio antes de repetir uma expressao. */
const repertorio = {
  toque: ['curiosa', 'piscadela', 'surpresa', 'radiante', 'travessa'],
  carinho: ['apaixonada', 'encantada', 'serena', 'beijinho'],
  sequencia: ['espantada', 'tonta', 'emburrada', 'gargalhada'],
};

export function ligarCarinho(botao) {
  const rosto = botao.matches('.rosto-luna') ? botao : botao.querySelector('.rosto-luna');
  rosto.innerHTML = `<svg class="visor-luna" aria-hidden="true" viewBox="0 0 100 66"><g class="pose-repouso"><g class="olhos"><path d="M22 28Q31 22 42 27Q40 35 32 35Q24 35 22 28Z"/><path transform="translate(100 0) scale(-1 1)" d="M22 28Q31 22 42 27Q40 35 32 35Q24 35 22 28Z"/></g><path class="boca" d="M41 40Q50 46 60 39Q54 52 44 46Z"/></g><g class="pose-descanso"><g class="olhos"><path d="M19 31Q32 31 44 26Q41 35 28 35Q22 35 19 31Z"/><path transform="translate(100 0) scale(-1 1)" d="M19 31Q32 31 44 26Q41 35 28 35Q22 35 19 31Z"/></g><path class="boca" d="M50 40a2.6 2.6 0 1 0 .1 0"/></g><g class="pose-ouvindo"><g class="olhos"><path d="M32 20a8 9 0 1 0 .1 0"/><path transform="translate(100 0) scale(-1 1)" d="M32 20a8 9 0 1 0 .1 0"/></g><path class="boca" d="M50 40a2.6 2.6 0 1 0 .1 0"/></g><g class="pose-respondendo"><g class="olhos"><path d="M22 28Q31 22 42 27Q40 35 32 35Q24 35 22 28Z"/><path transform="translate(100 0) scale(-1 1)" d="M22 28Q31 22 42 27Q40 35 32 35Q24 35 22 28Z"/></g><path class="boca" d="M38 40Q42 36 48 39Q52 41 56 38Q64 35 63 45Q63 51 55 49Q49 46 44 49Q35 51 38 40Z"/></g><g class="pose-erro"><g class="olhos"><path d="M20 24L43 29Q42 37 30 35Q25 35 24 33Q20 36 20 31Z"/><path transform="translate(100 0) scale(-1 1)" d="M20 24L43 29Q42 37 30 35Q25 35 24 33Q20 36 20 31Z"/></g><path class="boca" d="M40 42h20v2H40Z"/></g><g class="pose-curiosa"><g class="olhos"><path d="M22 28Q31 22 42 27Q40 35 32 35Q24 35 22 28Z"/><path transform="translate(100 0) scale(-1 1)" d="M32 19a7 8 0 1 0 .1 0M32 23a3 4 0 1 1 -.1 0"/></g><path class="boca" d="M50 40a2.6 2.6 0 1 0 .1 0"/></g><g class="pose-piscadela"><g class="olhos"><path d="M23 22L42 31L22 32L22 30L35 29L22 24Z"/><path transform="translate(100 0) scale(-1 1)" d="M22 28Q31 22 42 27Q40 35 32 35Q24 35 22 28Z"/></g><path class="boca" d="M41 40Q50 46 60 39Q54 52 44 46Z"/></g><g class="pose-surpresa"><g class="olhos"><path d="M32 19a7 8 0 1 0 .1 0M32 23a3 4 0 1 1 -.1 0"/><path transform="translate(100 0) scale(-1 1)" d="M32 19a7 8 0 1 0 .1 0M32 23a3 4 0 1 1 -.1 0"/></g><path class="boca" d="M44 37h12v13H44Z"/></g><g class="pose-travessa"><g class="olhos"><path d="M19 23Q31 24 44 31Q40 36 28 34Q22 33 19 23Z"/><path transform="translate(100 0) scale(-1 1)" d="M23 22L42 31L22 32L22 30L35 29L22 24Z"/></g><path class="boca" d="M39 41Q40 37 47 37H57Q63 37 62 42Q61 46 56 46H43Q37 46 39 41ZM46 38v7h1v-7ZM52 38v7h1v-7ZM57 38v7h1v-7Z"/></g><g class="pose-apaixonada"><g class="olhos"><path d="M32 36Q16 26 24 21Q29 18 32 24Q37 17 42 22Q47 28 32 36Z"/><path transform="translate(100 0) scale(-1 1)" d="M32 36Q16 26 24 21Q29 18 32 24Q37 17 42 22Q47 28 32 36Z"/></g><path class="boca" d="M41 40Q50 46 60 39Q54 52 44 46Z"/></g><g class="pose-encantada"><g class="olhos"><path d="M21 32Q30 16 42 31Q31 25 21 33Z"/><path transform="translate(100 0) scale(-1 1)" d="M21 32Q30 16 42 31Q31 25 21 33Z"/></g><path class="boca" d="M50 40a2.6 2.6 0 1 0 .1 0"/></g><g class="pose-serena"><g class="olhos"><path d="M19 31Q32 31 44 26Q41 35 28 35Q22 35 19 31Z"/><path transform="translate(100 0) scale(-1 1)" d="M19 31Q32 31 44 26Q41 35 28 35Q22 35 19 31Z"/></g><path class="boca" d="M41 40Q50 46 60 39Q54 52 44 46Z"/></g><g class="pose-beijinho"><g class="olhos"><path d="M19 31Q32 31 44 26Q41 35 28 35Q22 35 19 31Z"/><path transform="translate(100 0) scale(-1 1)" d="M21 32Q30 16 42 31Q31 25 21 33Z"/></g><path class="boca" d="M46 40q8 -3 10 1l-5 2 4 2q-4 4 -10 0l4 -2Z"/></g><g class="pose-espantada"><g class="olhos"><path d="M23 22L42 31L22 32L22 30L35 29L22 24Z"/><path transform="translate(100 0) scale(-1 1)" d="M23 22L42 31L22 32L22 30L35 29L22 24Z"/></g><path class="boca" d="M39 41Q40 37 47 37H57Q63 37 62 42Q61 46 56 46H43Q37 46 39 41ZM46 38v7h1v-7ZM52 38v7h1v-7ZM57 38v7h1v-7Z"/></g><g class="pose-tonta"><g class="olhos"><path d="M32 19a7 8 0 1 0 .1 0M32 23a3 4 0 1 1 -.1 0"/><path transform="translate(100 0) scale(-1 1)" d="M19 31Q32 31 44 26Q41 35 28 35Q22 35 19 31Z"/></g><path class="boca" d="M38 40Q42 36 48 39Q52 41 56 38Q64 35 63 45Q63 51 55 49Q49 46 44 49Q35 51 38 40Z"/></g><g class="pose-emburrada"><g class="olhos"><path d="M19 23Q31 24 44 31Q40 36 28 34Q22 33 19 23Z"/><path transform="translate(100 0) scale(-1 1)" d="M19 23Q31 24 44 31Q40 36 28 34Q22 33 19 23Z"/></g><path class="boca" d="M39 41Q40 37 47 37H57Q63 37 62 42Q61 46 56 46H43Q37 46 39 41ZM46 38v7h1v-7ZM52 38v7h1v-7ZM57 38v7h1v-7Z"/></g><g class="pose-gargalhada"><g class="olhos"><path d="M23 22L42 31L22 32L22 30L35 29L22 24Z"/><path transform="translate(100 0) scale(-1 1)" d="M23 22L42 31L22 32L22 30L35 29L22 24Z"/></g><path class="boca" d="M38 40Q42 36 48 39Q52 41 56 38Q64 35 63 45Q63 51 55 49Q49 46 44 49Q35 51 38 40Z"/></g><g class="pose-ideia"><path fill="none" stroke="currentColor" stroke-width="2.2" d="M45 40Q44 36 41 32A10 10 0 1 1 59 32Q56 36 55 40ZM46 43h8l-2 4h-4Z"/></g></svg>`;
  const indices = { toque: 0, carinho: 0, sequencia: 0 };
  let inicio = null;
  let ultimo = -Infinity;
  let gesto = 'toque';
  let retorno;

  function reagir(tipo) {
    const lista = repertorio[tipo];
    rosto.dataset.reacao = lista[indices[tipo]++ % lista.length];
    clearTimeout(retorno);
    retorno = setTimeout(() => delete rosto.dataset.reacao, 1900);
  }
  function pressionar(e) {
    if (!e.isPrimary || e.button !== 0) return;
    inicio = { x: e.clientX, y: e.clientY, tempo: performance.now() };
    gesto = 'toque';
    botao.setPointerCapture(e.pointerId);
  }
  function mover(e) {
    if (inicio && Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) > 12) gesto = 'carinho';
  }
  function soltar() {
    if (inicio && performance.now() - inicio.tempo > 430) gesto = 'carinho';
    inicio = null;
  }
  function cancelar() { inicio = null; gesto = 'toque'; }
  function clicar(e) {
    const agora = performance.now();
    const tipo = e.detail === 0 ? 'toque' : gesto;
    reagir(tipo === 'toque' && agora - ultimo < 420 ? 'sequencia' : tipo);
    ultimo = agora;
    gesto = 'toque';
  }
  const eventos = {pointerdown: pressionar, pointermove: mover, pointerup: soltar, pointercancel: cancelar, click: clicar};
  for (const [nome, acao] of Object.entries(eventos)) botao.addEventListener(nome, acao);
  return () => {
    clearTimeout(retorno);
    for (const [nome, acao] of Object.entries(eventos)) botao.removeEventListener(nome, acao);
    delete rosto.dataset.reacao;
  };
}
