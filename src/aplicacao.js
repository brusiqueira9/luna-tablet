import { VozTablet } from '../../integracoes/aurora_conversa/painel/tablet/fontes/voz-tablet.js';
import {
  agendarDesligamentoDireto,
  criarFaixaDesligamento,
  criarPalcoVoz,
} from '../../integracoes/aurora_conversa/painel/tablet/fontes/melhorias-tablet.js';
import { ClienteKiosk } from './conexao.js';
import { ligarCarinho } from './carinho.js';
import { NucleoLuna2D } from './nucleo-2d.js';

const LIGHT_ENTITY = 'light.quarto_luz_do_quarto';
const KODI_ENTITY = 'media_player.192_168_3_212';
const INATIVIDADE_MS = 3 * 60 * 1000; // 3 minutos sem toque -> descanso noturno
const INATIVIDADE_MADRUGADA_MS = 60 * 1000; // 1 minuto de madrugada -> descanso vermelho

const $ = (id) => document.getElementById(id);

function kelvinParaHex(kelvin) {
  const k = Math.max(2000, Math.min(7500, kelvin)) / 100;
  let r, g, b;
  if (k <= 66) {
    r = 255;
    g = 99.4708 * Math.log(k) - 161.1196;
    b = k <= 19 ? 0 : 138.5177 * Math.log(k - 10) - 305.0448;
  } else {
    r = 329.6987 * Math.pow(k - 60, -0.1332);
    g = 288.1222 * Math.pow(k - 60, -0.0755);
    b = 255;
  }
  const c = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function codigoClima(code) {
  if (code === 0) return 'Céu limpo';
  if (code === 1) return 'Predominantemente limpo';
  if (code === 2) return 'Parcialmente nublado';
  if (code === 3) return 'Encoberto';
  if (code === 45 || code === 48) return 'Neblina';
  if (code >= 51 && code <= 57) return 'Garoa leve';
  if (code >= 61 && code <= 67) return 'Chuva moderada';
  if (code >= 80 && code <= 82) return 'Pancadas de chuva';
  if (code >= 95) return 'Tempestade';
  return 'Estável';
}

function desenharCurvaSvg(svgEl, valores, cor) {
  if (!svgEl || !Array.isArray(valores) || valores.length < 2) return;
  const w = 320;
  const h = 52;
  const max = Math.max(60, ...valores) + 8;
  const pts = valores.map((v, i) => [
    (i / (valores.length - 1)) * w,
    6 + (1 - Math.max(0, v) / max) * (h - 12),
  ]);
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const area = `${d} L${w},${h} L0,${h} Z`;
  let areaPath = svgEl.querySelector('[data-curva-area]');
  let linhaPath = svgEl.querySelector('[data-curva-linha]');
  if (!areaPath || !linhaPath) {
    svgEl.innerHTML = `<path data-curva-area fill="rgba(242,237,228,0.10)"/><path data-curva-linha fill="none" stroke="${cor}" stroke-width="2" stroke-linecap="round"/>`;
    areaPath = svgEl.querySelector('[data-curva-area]');
    linhaPath = svgEl.querySelector('[data-curva-linha]');
  }
  areaPath.setAttribute('d', area);
  linhaPath.setAttribute('d', d);
  linhaPath.setAttribute('stroke', cor);
}

function formatarDuracao(seg) {
  const t = Math.max(0, Math.floor(Number(seg) || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${p(h)}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

// Estado da aplicação Kiosk
const estado = {
  hass: null,
  luzAcesa: false,
  luzBrilho: 0,
  luzUltimoBrilho: 65,
  luzKelvin: 4000,
  luzModoCor: 'color_temp',
  luzRgb: null,
  luzHue: 210,
  luzSat: 100,
  travaArraste: 0,
  cenaAtiva: null,
  climaTemp: null,
  climaDesc: '',
  pcCpuHist: [10, 12, 11, 14, 13, 12],
  hlCpuHist: [3, 4, 3, 5, 4, 3],
  containersAtivos: 0,
  containersTotal: 0,
  tvTitulo: 'Nenhuma reprodução recente na TV do Quarto',
  tvTocando: false,
  tvTipo: 'auto',
  kodiEstadoAnterior: 'idle',
  kodiAtivo: false,
  emDescanso: false,
  ultimoToque: Date.now(),
  controladorVoz: null,
  vozAtiva: false,
  pcOnline: false,
  pcTempTxt: 'Offline',
  hlResumoTxt: '--',
  climaTempNum: null,
  presenca: null,
  sol: null,
  modoCinema: null,
  memorias: [],
  regras: [],
  eventosLista: [],
  backupHa: null,
  logTargets: ['luna-host.service', 'luna-filmes.service'],
};

let nucleo2d = null;
let nucleoStandby = null;
let timerEstrelas = null;

const ESTRELAS_SB = Array.from({ length: 28 }, (_, i) => ({
  x: ((i * 197 + 41) % 580) + 10,
  y: ((i * 131 + 23) % 520) + 14,
  r: i % 3 === 0 ? 1.5 : 1.0,
  fase: i * 0.7,
}));

function modoStandByPorHora(agora = new Date()) {
  const h = agora.getHours();
  if (h < 6) return 'madrugada';
  return h < 19 ? 'dia' : 'noite';
}

function brilhoStandBy(modo) {
  return modo === 'dia' ? 120 : modo === 'madrugada' ? 15 : 25;
}

function brilhoDespertarVoz(agora = new Date()) {
  const modo = modoStandByPorHora(agora);
  return modo === 'dia' ? 180 : modo === 'madrugada' ? 65 : 120;
}

let faixaDesligamento = null;
let palcoVoz = null;
let timerRetornoStandByVoz = null;
let irParaSlideGlobal = null;
let alertaTermicoAtivo = false;

function atualizarCeuStandBy() {
  const cv = $('sb-ceu-canvas');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  const modo = $('kiosk-descanso')?.dataset?.modo;
  if (!estado.emDescanso || modo !== 'noite') {
    ctx.clearRect(0, 0, cv.width, cv.height);
    return;
  }
  const t = Date.now();
  ctx.clearRect(0, 0, cv.width, cv.height);
  for (const e of ESTRELAS_SB) {
    const a = 0.20 + 0.45 * (0.5 + 0.5 * Math.sin(t * 0.0012 + e.fase));
    ctx.fillStyle = `rgba(220, 235, 255, ${a.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function atualizarStatusStandBy() {
  const stLuz = $('sb-st-luz');
  const ledLuz = $('sb-led-luz');
  if (stLuz) stLuz.textContent = estado.luzAcesa ? `${estado.luzBrilho}%` : 'Apagada';
  if (ledLuz) ledLuz.className = estado.luzAcesa ? 'sb-led ambar' : 'sb-led';

  const stHl = $('sb-st-hl');
  if (stHl) {
    stHl.textContent =
      estado.containersTotal > 0 ? `${estado.containersAtivos}/${estado.containersTotal} ok` : 'Online';
  }

  const stSrv = $('sb-st-srv');
  if (stSrv) stSrv.textContent = estado.hlResumoTxt || '--';

  const stPc = $('sb-st-pc');
  const ledPc = $('sb-led-pc');
  if (stPc) stPc.textContent = estado.pcOnline ? estado.pcTempTxt : 'Offline';
  if (ledPc) ledPc.className = estado.pcOnline ? 'sb-led azul' : 'sb-led';

  const stTv = $('sb-st-tv');
  const ledTv = $('sb-led-tv');
  if (stTv) stTv.textContent = estado.tvTocando ? 'Tocando' : 'Pausado';
  if (ledTv) ledTv.className = estado.tvTocando ? 'sb-led ambar' : 'sb-led';

  const stPres = $('sb-st-pres');
  const ledPres = $('sb-led-pres');
  if (stPres) {
    const emCasa = estado.presenca?.em_casa;
    const bat = estado.presenca?.iphone_bateria_pct;
    stPres.textContent = emCasa === true ? `Em casa${bat != null ? ` (${bat}%)` : ''}` : emCasa === false ? 'Fora' : '--';
  }
  if (ledPres) ledPres.className = estado.presenca?.em_casa ? 'sb-led verde' : 'sb-led';

  const mp = $('sb-mini-player');
  if (mp) {
    mp.hidden = !estado.tvTocando;
    if (estado.tvTocando) {
      const mpTitulo = $('sb-mp-titulo');
      const mpProg = $('sb-mp-prog');
      const mpBtn = $('sb-mp-play');
      if (mpTitulo) mpTitulo.textContent = estado.tvTitulo || 'Reproduzindo na TV';
      if (mpProg) mpProg.style.width = $('kiosk-tv-progresso')?.style?.width || '0%';
      if (mpBtn) mpBtn.textContent = estado.tvTocando ? 'Pausar' : 'Continuar';
    }
  }
}

// FULLY KIOSK BROWSER JS API (brilho de hardware nativo no Android 5.1.1)
function ajustarBrilhoTela(valor) {
  try {
    if (window.fully && typeof window.fully.setScreenBrightness === 'function') {
      window.fully.setScreenBrightness(valor);
    }
  } catch {
    /* fora do Fully Kiosk */
  }
}

function entrarDescanso() {
  if (estado.emDescanso) {
    atualizarRelogio();
    return;
  }
  estado.emDescanso = true;
  const el = $('kiosk-descanso');
  const modo = modoStandByPorHora();
  el.dataset.modo = modo;
  el.hidden = false;
  nucleo2d?.definirPausado(true);
  if (nucleoStandby) {
    nucleoStandby.definirCor(modo === 'dia' ? '#7cc4ff' : modo === 'madrugada' ? '#cf4534' : '#ffb340');
    nucleoStandby.definirPausado(false);
  }
  if (!timerEstrelas) timerEstrelas = setInterval(atualizarCeuStandBy, 250);
  ajustarBrilhoTela(brilhoStandBy(modo));
  atualizarStatusStandBy();
  atualizarRelogio();
}

function sairDescanso() {
  estado.ultimoToque = Date.now();
  if (!estado.emDescanso) return;
  estado.emDescanso = false;
  $('kiosk-descanso').hidden = true;
  nucleoStandby?.definirPausado(true);
  nucleo2d?.definirPausado(false);
  if (timerEstrelas) {
    clearInterval(timerEstrelas);
    timerEstrelas = null;
  }
  ajustarBrilhoTela(180);
}

function atualizarRelogio() {
  const agora = new Date();
  const h = agora.getHours();
  const hh = String(h).padStart(2, '0');
  const mm = String(agora.getMinutes()).padStart(2, '0');
  const ss = agora.getSeconds();
  const horaStr = `${hh}:${mm}`;
  const dataRaw = agora.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const dataStr = dataRaw.charAt(0).toUpperCase() + dataRaw.slice(1);

  $('kiosk-relogio').textContent = horaStr;
  $('kiosk-data').textContent = dataStr;

  const sbHora = $('sb-hora');
  const sbMin = $('sb-min');
  if (sbHora) sbHora.textContent = hh;
  if (sbMin) sbMin.textContent = mm;
  const segFill = $('sb-seg-fill');
  const segNum = $('sb-seg-num');
  if (segFill) segFill.style.width = `${((ss / 59) * 100).toFixed(1)}%`;
  if (segNum) segNum.textContent = `${String(ss).padStart(2, '0')}s`;

  const semCurta = agora.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  const diaMes = agora.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
  const sbSem = $('sb-semana');
  if (sbSem) sbSem.textContent = semCurta;
  $('kiosk-descanso-data').textContent = diaMes;

  if (estado.emDescanso) {
    const modo = modoStandByPorHora(agora);
    const el = $('kiosk-descanso');
    if (el.dataset.modo !== modo) {
      el.dataset.modo = modo;
      nucleoStandby?.definirCor(modo === 'dia' ? '#7cc4ff' : modo === 'madrugada' ? '#cf4534' : '#ffb340');
      ajustarBrilhoTela(brilhoStandBy(modo));
    }
    const saud = $('sb-saudacao');
    if (saud) {
      saud.textContent = h < 6 ? 'Boa madrugada' : h < 12 ? 'Bom dia' : h < 19 ? 'Boa tarde' : 'Boa noite';
    }
    const badge = $('sb-badge-txt');
    if (badge) {
      badge.textContent = modo === 'dia' ? 'StandBy · Dia' : modo === 'madrugada' ? 'StandBy · Madrugada' : 'StandBy · Noite';
    }

    // Deslocamento suave anti-burn-in a cada minuto
    const dx = ((agora.getMinutes() % 5) - 2) * 5;
    const dy = (((agora.getMinutes() + 2) % 5) - 2) * 6;
    $('kiosk-descanso-box').style.transform = `translate(${dx}px, ${dy}px)`;
  }

  // Verifica inatividade (60s de madrugada, 3 min nos demais horários)
  const limiteInatividade = modoStandByPorHora(agora) === 'madrugada' ? INATIVIDADE_MADRUGADA_MS : INATIVIDADE_MS;
  if (!estado.emDescanso && !estado.vozAtiva && Date.now() - estado.ultimoToque >= limiteInatividade) {
    entrarDescanso();
  }
}

function renderizarLuz() {
  const tile = $('kiosk-dimmer');
  const fill = $('kiosk-dimmer-fill');
  const pct = estado.luzAcesa ? estado.luzBrilho : 0;

  fill.style.width = `${pct}%`;
  tile.classList.toggle('aceso', pct >= 35);
  tile.setAttribute('aria-valuenow', String(pct));
  $('kiosk-luz-pct').textContent = estado.luzAcesa ? `${pct}%` : 'Off';
  $('kiosk-luz-sub').textContent = estado.luzAcesa
    ? `Elgin T120 · ${pct}% · ${estado.luzKelvin}K`
    : 'Elgin T120 · Apagada';

  const hex = estado.luzAcesa ? kelvinParaHex(estado.luzKelvin) : '#7c8599';
  const aura = $('kiosk-aura');
  if (aura) {
    aura.style.backgroundColor = hex;
    aura.style.opacity = estado.luzAcesa ? String(0.04 + (pct / 100) * 0.12) : '0.02';
  }
  nucleo2d?.definirCor(hex);

  document.querySelectorAll('.tile-cena').forEach((btn) => {
    btn.classList.toggle('ativa', btn.dataset.cena === estado.cenaAtiva && estado.cenaAtiva !== 'dormir');
  });

  atualizarModalLuz();
  atualizarResumoCasa();
  atualizarStatusStandBy();
}

function atualizarModalLuz() {
  const pct = estado.luzAcesa ? estado.luzBrilho : 0;
  const pctEl = $('kiosk-modal-luz-pct');
  const subEl = $('kiosk-modal-luz-sub');
  const fill = $('kiosk-luz-pilar-fill');
  const pilar = $('kiosk-luz-pilar');
  const power = $('kiosk-modal-luz-power');
  if (pctEl) pctEl.textContent = estado.luzAcesa ? `${pct}%` : 'Desligada';
  if (subEl) {
    subEl.textContent = !estado.luzAcesa
      ? 'Apagada'
      : estado.luzModoCor === 'hs' || estado.luzModoCor === 'rgb'
        ? 'Cor RGB'
        : `${estado.luzKelvin}K`;
  }
  const corFill = !estado.luzAcesa
    ? 'rgba(255,255,255,0.2)'
    : estado.luzRgb
      ? `rgb(${estado.luzRgb[0]},${estado.luzRgb[1]},${estado.luzRgb[2]})`
      : kelvinParaHex(estado.luzKelvin);
  if (fill) {
    fill.style.height = `${pct}%`;
    fill.style.backgroundColor = corFill;
  }
  if (pilar) pilar.setAttribute('aria-valuenow', String(pct));
  if (power) power.classList.toggle('power-off', !estado.luzAcesa);
}

function atualizarResumoCasa() {
  const resumo = $('kiosk-resumo-casa');
  if (!resumo) return;
  const luzTxt = estado.luzAcesa
    ? `Quarto em ${estado.luzBrilho}% (${estado.luzKelvin}K)`
    : 'Luz do quarto apagada';
  const dockerTxt =
    estado.containersTotal > 0
      ? `${estado.containersAtivos}/${estado.containersTotal} containers ativos`
      : 'HomeLab conectado';
  resumo.textContent = `${luzTxt} · ${estado.tvTitulo} · ${dockerTxt}.`;
}

async function chamarCentral(acao, dados = {}) {
  if (!estado.hass) return null;
  return estado.hass.callWS({ type: 'aurora_conversa/central', acao, dados });
}

async function chamarPlataforma(acao, dados = {}) {
  if (!estado.hass) return null;
  return estado.hass.callWS({ type: 'aurora_conversa/plataforma', acao, dados });
}

function atualizarHeroMidia(titulo, subtitulo, progressoPct, capaUrl, tipo) {
  estado.tvTitulo = titulo;
  if (tipo) estado.tvTipo = tipo;
  $('kiosk-tv-titulo').textContent = titulo;
  $('kiosk-tv-sub').textContent = subtitulo;
  $('kiosk-tv-progresso').style.width = `${Math.min(100, Math.max(0, Math.round(progressoPct || 0)))}%`;

  const imgCapa = $('kiosk-tv-capa');
  if (imgCapa) {
    const url = typeof capaUrl === 'string' ? capaUrl.trim() : '';
    const valida = Boolean(url && (url.startsWith('/') || url.startsWith('./') || /^https?:\/\//i.test(url)));
    if (valida) {
      imgCapa.onerror = () => {
        imgCapa.hidden = true;
        imgCapa.removeAttribute('src');
      };
      if (imgCapa.getAttribute('src') !== url) {
        imgCapa.src = url;
      }
      imgCapa.hidden = false;
    } else {
      imgCapa.hidden = true;
      imgCapa.removeAttribute('src');
    }
  }
  atualizarResumoCasa();
}

function sincronizarEntidadesLocais() {
  if (!estado.hass?.states) return;

  // Luz do quarto
  if (Date.now() - estado.travaArraste > 2000) {
    const ent = estado.hass.states[LIGHT_ENTITY];
    if (ent) {
      estado.luzAcesa = ent.state === 'on';
      const bri = ent.attributes?.brightness;
      estado.luzBrilho = typeof bri === 'number' ? Math.round((bri / 255) * 100) : estado.luzAcesa ? 100 : 0;
      if (estado.luzAcesa && estado.luzBrilho > 0) estado.luzUltimoBrilho = estado.luzBrilho;
      if (typeof ent.attributes?.color_temp_kelvin === 'number') {
        estado.luzKelvin = Math.round(ent.attributes.color_temp_kelvin);
      }
      estado.luzModoCor = ent.attributes?.color_mode || 'color_temp';
      estado.luzRgb = Array.isArray(ent.attributes?.rgb_color) ? ent.attributes.rgb_color : null;
      if (Array.isArray(ent.attributes?.hs_color)) {
        estado.luzHue = Math.round(ent.attributes.hs_color[0]);
        estado.luzSat = Math.round(ent.attributes.hs_color[1]);
      }
      renderizarLuz();
    }
  }

  // Kodi TV
  const kodi = estado.hass.states[KODI_ENTITY];
  if (kodi) {
    const kEstado = String(kodi.state || 'idle').toLowerCase();
    const prevEstado = estado.kodiEstadoAnterior;
    estado.kodiEstadoAnterior = kEstado;
    const eraAtivo = prevEstado === 'playing' || prevEstado === 'paused' || prevEstado === 'buffering';
    const agoraParado = kEstado === 'idle' || kEstado === 'off' || kEstado === 'standby';

    estado.tvTocando = kEstado === 'playing';
    const ativo = kEstado === 'playing' || kEstado === 'paused' || kEstado === 'buffering';
    const vol = typeof kodi.attributes?.volume_level === 'number' ? Math.round(kodi.attributes.volume_level * 100) : null;
    const titulo = typeof kodi.attributes?.media_title === 'string' ? kodi.attributes.media_title.trim() : '';
    const pos = typeof kodi.attributes?.media_position === 'number' ? kodi.attributes.media_position : 0;
    const dur = typeof kodi.attributes?.media_duration === 'number' ? kodi.attributes.media_duration : 0;
    const serieTitulo = typeof kodi.attributes?.media_series_title === 'string' ? kodi.attributes.media_series_title.trim() : '';
    if (serieTitulo || kodi.attributes?.media_content_type === 'episode') {
      estado.tvTipo = 'serie';
    } else if (kodi.attributes?.media_content_type === 'movie') {
      estado.tvTipo = 'filme';
    }

    estado.kodiAtivo = ativo && Boolean(titulo);
    $('kiosk-tv-status').textContent = estado.kodiAtivo
      ? `TV do Quarto · Kodi · ${estado.tvTocando ? 'Reproduzindo' : 'Pausado'}`
      : 'TV do Quarto · Kodi · Em espera';
    if (vol !== null) $('kiosk-tv-vol').textContent = `Vol ${vol}%`;
    if (estado.kodiAtivo) {
      const sub = serieTitulo
        ? `${serieTitulo} · T${kodi.attributes?.media_season ?? '?'}E${kodi.attributes?.media_episode ?? '?'}`
        : dur > 0
        ? `${formatarDuracao(pos)} / ${formatarDuracao(dur)}`
        : 'Em reprodução no Kodi';
      const pct = dur > 0 ? Math.min(100, Math.round((pos / dur) * 100)) : 0;
      const capaAtual = $('kiosk-tv-capa')?.hidden ? '' : $('kiosk-tv-capa')?.getAttribute('src') || '';
      atualizarHeroMidia(titulo, sub, pct, kodi.attributes?.entity_picture || capaAtual, estado.tvTipo);
    }
    $('kiosk-btn-play').textContent = estado.tvTocando ? 'Pausar' : 'Continuar';
    atualizarResumoCasa();

    if (eraAtivo && agoraParado) {
      estado.kodiAtivo = false;
      void sincronizarHistoricoMidia();
    }
  }
}

function renderizarPresencaECinema() {
  const badge = $('kiosk-presenca-badge');
  if (badge) {
    const parts = [];
    if (estado.presenca?.estado === 'em_casa') parts.push('Em casa');
    else if (estado.presenca?.estado === 'fora') parts.push('Fora');
    if (estado.sol?.estado === 'dia') parts.push('Dia');
    else if (estado.sol?.estado === 'noite') parts.push('Noite');
    if (typeof estado.presenca?.iphone_bateria_pct === 'number') {
      parts.push(`iPhone ${estado.presenca.iphone_bateria_pct}%`);
    }
    badge.textContent = parts.join(' · ');
    badge.hidden = parts.length === 0;
  }
  const btnCinema = $('kiosk-btn-cinema-auto');
  if (btnCinema && estado.modoCinema) {
    const hab = Boolean(estado.modoCinema.habilitado);
    const ativo = Boolean(estado.modoCinema.ativo_agora);
    btnCinema.setAttribute('aria-pressed', String(hab));
    btnCinema.classList.toggle('ativo', hab);
    btnCinema.textContent = ativo ? 'Cinema · Escurecido' : hab ? 'Cinema Auto ✓' : 'Cinema Auto';
  }
  atualizarStatusStandBy();
}

async function sincronizarCentral() {
  try {
    const resp = await chamarCentral('consultar');
    if (!resp || typeof resp !== 'object') return;
    if (resp.casa?.presenca) estado.presenca = resp.casa.presenca;
    if (resp.casa?.sol) estado.sol = resp.casa.sol;
    if (resp.modo_cinema) estado.modoCinema = resp.modo_cinema;
    renderizarPresencaECinema();
  } catch {
    /* falha transitória */
  }
}

function renderizarModalMemoria() {
  const lista = $('kiosk-mem-lista');
  if (!lista) return;
  lista.innerHTML = '';
  if (!estado.memorias.length) {
    const p = document.createElement('p');
    p.className = 'kiosk-sub-msg';
    p.textContent = 'Nenhuma memória salva.';
    lista.appendChild(p);
    return;
  }
  estado.memorias.forEach((m) => {
    const row = document.createElement('div');
    row.className = 'kiosk-item-row';
    const txtDiv = document.createElement('div');
    txtDiv.className = 'kiosk-item-txt';
    const st = document.createElement('strong');
    st.textContent = String(m.texto || '');
    const sp = document.createElement('span');
    sp.textContent = `${m.categoria || 'preferencia'} · ${m.ativa === false ? 'Pausada' : 'Ativa'}`;
    txtDiv.appendChild(st);
    txtDiv.appendChild(sp);
    const ac = document.createElement('div');
    ac.className = 'kiosk-item-acoes';
    const bAlt = document.createElement('button');
    bAlt.type = 'button';
    bAlt.className = `kiosk-btn-sm ${m.ativa === false ? '' : 'ativo'}`;
    bAlt.textContent = m.ativa === false ? 'Inativa' : 'Ativa';
    bAlt.onclick = async () => {
      await chamarPlataforma('memorias', { operacao: 'alternar', id: m.id, ativa: m.ativa === false });
      await sincronizarPlataforma();
    };
    const bDel = document.createElement('button');
    bDel.type = 'button';
    bDel.className = 'kiosk-btn-sm';
    bDel.textContent = 'Excluir';
    bDel.onclick = async () => {
      await chamarPlataforma('memorias', { operacao: 'excluir', id: m.id });
      await sincronizarPlataforma();
    };
    ac.appendChild(bAlt);
    ac.appendChild(bDel);
    row.appendChild(txtDiv);
    row.appendChild(ac);
    lista.appendChild(row);
  });
}

function renderizarModalAuditoria() {
  const evLista = $('kiosk-aud-lista');
  if (evLista) {
    evLista.innerHTML = '';
    estado.eventosLista.slice(0, 25).forEach((ev) => {
      const row = document.createElement('div');
      row.className = 'kiosk-item-row';
      const txtDiv = document.createElement('div');
      txtDiv.className = 'kiosk-item-txt';
      const st = document.createElement('strong');
      st.textContent = String(ev.titulo || '');
      const sp = document.createElement('span');
      sp.textContent = String(ev.detalhe || '');
      txtDiv.appendChild(st);
      txtDiv.appendChild(sp);
      row.appendChild(txtDiv);
      evLista.appendChild(row);
    });
  }
  const rLista = $('kiosk-regras-lista');
  if (rLista) {
    rLista.innerHTML = '';
    estado.regras.forEach((r) => {
      const simOk = r.versao_validada === r.versao;
      const row = document.createElement('div');
      row.className = 'kiosk-item-row';
      const txtDiv = document.createElement('div');
      txtDiv.className = 'kiosk-item-txt';
      const st = document.createElement('strong');
      st.textContent = `${r.nome || 'Regra'} (${r.metrica} > ${r.limiar})`;
      const sp = document.createElement('span');
      sp.textContent = `${r.ativa ? 'Ativa' : simOk ? 'Simulada' : 'Rascunho'} · v${r.versao}`;
      txtDiv.appendChild(st);
      txtDiv.appendChild(sp);
      const ac = document.createElement('div');
      ac.className = 'kiosk-item-acoes';
      const bSim = document.createElement('button');
      bSim.type = 'button';
      bSim.className = 'kiosk-btn-sm';
      bSim.textContent = 'Simular';
      bSim.onclick = async () => {
        const res = await chamarPlataforma('regras', { operacao: 'simular', id: r.id, versao: r.versao });
        $('kiosk-regra-feedback').textContent = res?.simulacao?.valida ? 'Simulação validada.' : 'Simulado.';
        await sincronizarPlataforma();
      };
      const bAtv = document.createElement('button');
      bAtv.type = 'button';
      bAtv.className = `kiosk-btn-sm ${r.ativa ? 'ativo' : ''}`;
      bAtv.textContent = r.ativa ? 'Desativar' : 'Ativar';
      bAtv.disabled = !r.ativa && !simOk;
      bAtv.onclick = async () => {
        await chamarPlataforma('regras', { operacao: r.ativa ? 'desativar' : 'ativar', id: r.id, versao: r.versao });
        await sincronizarPlataforma();
      };
      const bDel = document.createElement('button');
      bDel.type = 'button';
      bDel.className = 'kiosk-btn-sm';
      bDel.textContent = 'Excluir';
      bDel.onclick = async () => {
        await chamarPlataforma('regras', { operacao: 'excluir', id: r.id });
        await sincronizarPlataforma();
      };
      ac.appendChild(bSim);
      ac.appendChild(bAtv);
      ac.appendChild(bDel);
      row.appendChild(txtDiv);
      row.appendChild(ac);
      rLista.appendChild(row);
    });
  }
  const bkBox = $('kiosk-backup-ha-box');
  if (bkBox) {
    const b = estado.backupHa;
    bkBox.textContent = b?.disponivel
      ? `Backup HA verificado: ${b.arquivo || 'arquivo'} (${b.arquivos_incluidos ?? '?'} arq · ${b.sha256_curto || ''})`
      : 'Backup HA: aguardando execução agendada (luna-backup-ha).';
  }
  const sel = $('kiosk-logs-alvo');
  if (sel) {
    const atual = sel.value;
    sel.innerHTML = '';
    estado.logTargets.forEach((t) => {
      const opt = document.createElement('option');
      opt.value = t;
      opt.textContent = t;
      sel.appendChild(opt);
    });
    if (atual && estado.logTargets.includes(atual)) sel.value = atual;
  }
}

async function sincronizarPlataforma() {
  try {
    const snap = await chamarPlataforma('consultar');
    if (!snap) return;

    const host = snap.host || {};
    const pc = snap.computadores?.pc_principal || {};
    const pcMed = pc.medidas || {};
    const disco = Array.isArray(host.discos) ? host.discos.find((d) => d.montagem === '/') || host.discos[0] : null;

    // PC Principal
    const pcOn = pc.estado === 'online';
    estado.pcOnline = pcOn;
    $('kiosk-pc-status').textContent = pcOn ? 'Ativo' : 'Offline';
    $('kiosk-pc-status').classList.toggle('offline', !pcOn);
    if (pcOn) {
      const cpu = typeof pcMed.cpu_pct === 'number' ? Math.round(pcMed.cpu_pct) : null;
      const tempPc = typeof pcMed.temp_cpu_c === 'number' ? Math.round(pcMed.temp_cpu_c) : null;
      estado.pcTempTxt = tempPc !== null ? `${tempPc}°C` : cpu !== null ? `CPU ${cpu}%` : 'Ativo';
      $('kiosk-pc-cpu').textContent = cpu !== null ? `${cpu}%` : '—';
      $('kiosk-pc-ram').textContent = typeof pcMed.ram_pct === 'number' ? `${Math.round(pcMed.ram_pct)}%` : '—';
      $('kiosk-pc-gpu').textContent = typeof pcMed.gpu_pct === 'number' ? `${Math.round(pcMed.gpu_pct)}%` : '—';
      $('kiosk-pc-temp').textContent = tempPc !== null ? `${tempPc}°C` : '—';
      if (cpu !== null) {
        estado.pcCpuHist = [...estado.pcCpuHist.slice(-15), cpu];
        desenharCurvaSvg($('kiosk-pc-curva'), estado.pcCpuHist, '#409cff');
      }
      const cop = pc.copiloto || {};
      const med = cop.medidas || {};
      const alertas = Array.isArray(cop.alertas_termicos) ? cop.alertas_termicos : [];
      const badgeAl = $('kiosk-pc-alerta');
      alertaTermicoAtivo = alertas.length > 0;
      if (badgeAl) badgeAl.hidden = alertas.length === 0;
      const btnWol = $('kiosk-btn-wol-pc');
      if (btnWol) btnWol.hidden = true;
      const btnDeslPc = $('kiosk-btn-desligar-pc');
      if (btnDeslPc) btnDeslPc.hidden = false;
      const copEl = $('kiosk-pc-copiloto');
      if (copEl) {
        const partes = [];
        if (typeof pcMed.temp_gpu_c === 'number') partes.push(`GPU ${Math.round(pcMed.temp_gpu_c)}°C`);
        if (typeof med.gpu_hotspot_c === 'number') partes.push(`HotSpot ${Math.round(med.gpu_hotspot_c)}°C`);
        if (typeof med.cpu_power_w === 'number') partes.push(`CPU ${Math.round(med.cpu_power_w)}W`);
        if (typeof med.gpu_fan_pct === 'number') partes.push(`Cooler ${Math.round(med.gpu_fan_pct)}%`);
        copEl.textContent = partes.join(' · ');
        copEl.hidden = partes.length === 0;
      }
    } else {
      estado.pcTempTxt = 'Offline';
      const badgeAl = $('kiosk-pc-alerta');
      alertaTermicoAtivo = false;
      if (badgeAl) badgeAl.hidden = true;
      const copEl = $('kiosk-pc-copiloto');
      if (copEl) copEl.hidden = true;
      const btnWol = $('kiosk-btn-wol-pc');
      if (btnWol) btnWol.hidden = false;
      const btnDeslPc = $('kiosk-btn-desligar-pc');
      if (btnDeslPc) btnDeslPc.hidden = true;
    }

    // Servidor HomeLab
    const hlOn = snap.disponivel === true;
    $('kiosk-hl-status').textContent = hlOn ? 'Ativo' : 'Sem coleta';
    $('kiosk-hl-status').classList.toggle('offline', !hlOn);
    if (hlOn) {
      const cpu = typeof host.cpu_pct === 'number' ? Math.round(host.cpu_pct) : null;
      const tempHl = typeof host.temp_cpu_c === 'number' ? Math.round(host.temp_cpu_c) : null;
      estado.hlResumoTxt =
        cpu !== null && tempHl !== null
          ? `${cpu}% · ${tempHl}°C`
          : tempHl !== null
          ? `${tempHl}°C`
          : cpu !== null
          ? `CPU ${cpu}%`
          : 'Ativo';
      $('kiosk-hl-cpu').textContent = cpu !== null ? `${cpu}%` : '—';
      $('kiosk-hl-ram').textContent = typeof host.ram_pct === 'number' ? `${Math.round(host.ram_pct)}%` : '—';
      $('kiosk-hl-disco').textContent = typeof disco?.uso_pct === 'number' ? `${Math.round(disco.uso_pct)}%` : '—';
      $('kiosk-hl-temp').textContent = tempHl !== null ? `${tempHl}°C` : '—';
      if (cpu !== null) {
        estado.hlCpuHist = [...estado.hlCpuHist.slice(-15), cpu];
        desenharCurvaSvg($('kiosk-hl-curva'), estado.hlCpuHist, '#32c98e');
      }
    }

    // Ecossistema
    const containers = Array.isArray(host.containers) ? host.containers : [];
    estado.containersTotal = containers.length;
    estado.containersAtivos = containers.filter((c) => c.estado === 'running').length;
    $('kiosk-eco-docker').textContent = `${estado.containersAtivos}/${estado.containersTotal} ativos`;

    const op = snap.operacional || {};
    const tarefas = Array.isArray(op.tarefas) ? op.tarefas : [];
    const pendentes = tarefas.filter((t) => t.estado === 'pendente').length;
    $('kiosk-eco-agenda').textContent = `${pendentes} pendentes`;

    const memorias = Array.isArray(op.memorias) ? op.memorias : [];
    estado.memorias = memorias;
    const memAtivas = memorias.filter((m) => m.ativa !== false).length;
    $('kiosk-eco-memoria').textContent = `${memAtivas} ativas`;

    estado.regras = Array.isArray(op.regras) ? op.regras : [];
    estado.backupHa = host.backup_ha || null;
    if (Array.isArray(snap.permissoes?.logs) && snap.permissoes.logs.length) {
      estado.logTargets = snap.permissoes.logs;
    }
    const aud = Array.isArray(op.auditoria) ? op.auditoria : [];
    const inc = Array.isArray(op.incidentes) ? op.incidentes : [];
    const evs = Array.isArray(snap.eventos) ? snap.eventos : [];
    estado.eventosLista = [
      ...inc.map((x) => ({ titulo: x.codigo || 'Incidente', detalhe: x.detalhe || '' })),
      ...aud.map((x) => ({ titulo: x.acao || 'Auditoria', detalhe: `${x.alvo || ''} · ${x.resultado || ''}` })),
      ...evs.map((x) => ({ titulo: x.tipo || 'Evento', detalhe: x.origem || '' })),
    ];
    const totalEv = aud.length + evs.length + inc.length;
    $('kiosk-eco-eventos').textContent = `${totalEv} registros`;
    if ($('kiosk-modal-memoria') && !$('kiosk-modal-memoria').hidden) renderizarModalMemoria();
    if ($('kiosk-modal-auditoria') && !$('kiosk-modal-auditoria').hidden) renderizarModalAuditoria();

    faixaDesligamento?.atualizar(snap.energia);
    if ((faixaDesligamento?.temAgendamento() || alertaTermicoAtivo) && !estado.emDescanso) {
      irParaSlideGlobal?.(2);
    }

    atualizarResumoCasa();
    atualizarStatusStandBy();
  } catch {
    /* falha transitória */
  }
}

async function sincronizarHistoricoMidia() {
  try {
    const resp = await chamarCentral('midia', { operacao: 'historico' });
    const itens = Array.isArray(resp?.itens) ? resp.itens : [];

    if (!estado.kodiAtivo) {
      if (itens.length > 0) {
        const item0 = itens[0];
        const tipo0 = item0.tipo === 'serie' ? 'serie' : 'filme';
        const pos0 = typeof item0.posicao_segundos === 'number' ? item0.posicao_segundos : 0;
        const dur0 = typeof item0.duracao_segundos === 'number' && item0.duracao_segundos > 0 ? item0.duracao_segundos : 0;
        const pct0 = dur0 > 0 ? Math.min(100, Math.round((pos0 / dur0) * 100)) : 0;
        const epTit0 = typeof item0.episodio_titulo === 'string' && item0.episodio_titulo.trim() ? ` · ${item0.episodio_titulo.trim()}` : '';
        const sub0 = tipo0 === 'serie'
          ? `T${item0.temporada ?? '?'}E${item0.episodio ?? '?'}${epTit0} · ${formatarDuracao(pos0)}`
          : `Filme · Retomada em ${formatarDuracao(pos0)}`;
        const fonteLabel = item0.fonte === 'jellyfin' ? 'Jellyfin' : item0.fonte === 'brazuca' ? 'BrazucaPlay' : 'Kodi';
        $('kiosk-tv-status').textContent = `TV do Quarto · ${fonteLabel} · Retomar`;
        atualizarHeroMidia(item0.titulo || 'Mídia recente', sub0, pct0, item0.capa_url || item0.capa || '', tipo0);
      } else {
        $('kiosk-tv-status').textContent = 'TV do Quarto · Kodi · Em espera';
        atualizarHeroMidia('Nenhuma reprodução recente na TV do Quarto', 'Toque para escolher ou aguarde o Kodi', 0, '', 'auto');
      }
    } else if ($('kiosk-tv-capa')?.hidden) {
      const capaExtra = resp?.reproducao_atual?.capa_url ||
        (itens[0]?.titulo && itens[0].titulo.toLowerCase() === estado.tvTitulo.toLowerCase() ? (itens[0].capa_url || itens[0].capa || '') : '');
      if (capaExtra) {
        atualizarHeroMidia(
          estado.tvTitulo,
          $('kiosk-tv-sub').textContent,
          parseFloat($('kiosk-tv-progresso').style.width) || 0,
          capaExtra,
          estado.tvTipo
        );
      }
    }

    const lista = $('kiosk-retomar-lista');
    if (!lista) return;
    const retomadas = itens.slice(1, 3);
    lista.innerHTML = '';
    if (retomadas.length === 0) {
      lista.hidden = true;
      lista.style.gridTemplateColumns = '';
      return;
    }

    lista.hidden = false;
    lista.style.gridTemplateColumns = retomadas.length === 1 ? '1fr' : '';

    retomadas.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'card-retomar';
      const urlCapa = typeof (item.capa_url || item.capa) === 'string' ? (item.capa_url || item.capa).trim() : '';
      const capaValida = Boolean(urlCapa && (urlCapa.startsWith('/') || urlCapa.startsWith('./') || /^https?:\/\//i.test(urlCapa)));
      if (capaValida) {
        const img = document.createElement('img');
        img.className = 'card-retomar-img';
        img.src = urlCapa;
        img.alt = '';
        img.onerror = () => img.remove();
        btn.appendChild(img);
      }
      const scrim = document.createElement('div');
      scrim.className = 'card-retomar-scrim';
      const sub = document.createElement('span');
      const fonteCard = item.fonte === 'jellyfin' ? 'Jellyfin' : item.fonte === 'brazuca' ? 'BrazucaPlay' : '';
      const prefixo = item.tipo === 'serie' ? `Retomar · T${item.temporada ?? '?'}E${item.episodio ?? '?'}` : 'Retomar filme';
      sub.textContent = fonteCard ? `${prefixo} · ${fonteCard}` : prefixo;
      const tit = document.createElement('strong');
      tit.textContent = item.titulo || 'Mídia';
      btn.append(scrim, sub, tit);
      btn.onclick = async () => {
        const prep = await chamarCentral(
          'midia',
          item.tipo === 'serie'
            ? { operacao: 'preparar_serie', acao: 'selecionar', titulo: item.titulo }
            : { operacao: 'preparar_filme', mensagem: item.titulo }
        );
        if (prep?.revisao?.id) {
          await chamarCentral('midia', { operacao: 'executar', revisao_id: prep.revisao.id });
        }
      };
      lista.appendChild(btn);
    });
  } catch {
    /* histórico indisponível */
  }
}

function traduzirCondicaoHA(cond) {
  const mapa = {
    sunny: 'Céu limpo',
    'clear-night': 'Noite limpa',
    partlycloudy: 'Parcialmente nublado',
    cloudy: 'Nublado',
    rainy: 'Chuva',
    pouring: 'Chuva forte',
    lightning: 'Trovoadas',
    'lightning-rainy': 'Tempestade',
    fog: 'Neblina',
    windy: 'Ventando',
    'windy-variant': 'Vento forte',
    hail: 'Granizo',
    snowy: 'Neve',
    exceptional: 'Alerta',
  };
  return mapa[String(cond || '').toLowerCase()] || 'Estável';
}

async function sincronizarClima() {
  const nomesDia = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const lista = $('kiosk-clima-lista');

  // 1. Preferencial: lê direto das entidades nativas do Home Assistant (zero SSL externo no Android 5.1.1)
  if (estado.hass?.states) {
    const weatherId = estado.hass.states['weather.casa']
      ? 'weather.casa'
      : estado.hass.states['weather.forecast_casa']
      ? 'weather.forecast_casa'
      : Object.keys(estado.hass.states).find((id) => id.startsWith('weather.'));

    if (weatherId) {
      const ent = estado.hass.states[weatherId];
      const a = ent?.attributes || {};
      const temp = typeof a.temperature === 'number' ? a.temperature : null;
      const desc = traduzirCondicaoHA(ent?.state);
      if (temp !== null) {
        const tCurta = `${Math.round(temp)}°`;
        const tStr = `${temp.toFixed(1).replace('.', ',')}°C`;
        estado.climaTemp = tStr;
        estado.climaTempNum = temp;
        estado.climaDesc = desc;
        $('kiosk-clima-temp').textContent = tCurta;
        $('kiosk-clima-desc').innerHTML = `Santana da Vargem<br/>${desc}`;
        const sbTemp = $('sb-clima-temp');
        if (sbTemp) sbTemp.textContent = tCurta;
        $('kiosk-descanso-clima').textContent = desc;
      }
      if (typeof a.humidity === 'number') {
        $('kiosk-clima-umidade').textContent = `Umidade ${Math.round(a.humidity)}%`;
      } else if (typeof a.wind_speed === 'number') {
        $('kiosk-clima-umidade').textContent = `Vento ${Math.round(a.wind_speed)} km/h`;
      }

      // Previsão de 5 dias via WebSocket do Home Assistant (tenta weather.casa e fallback weather.forecast_casa)
      for (const candidato of [weatherId, 'weather.forecast_casa', 'weather.casa']) {
        if (!candidato || !estado.hass.states[candidato]) continue;
        try {
          const resp = await estado.hass.callWS({
            type: 'call_service',
            domain: 'weather',
            service: 'get_forecasts',
            target: { entity_id: candidato },
            service_data: { type: 'daily' },
            return_response: true,
          });
          const previsoes = resp?.response?.[candidato]?.forecast || [];
          if (Array.isArray(previsoes) && previsoes.length > 0) {
            lista.innerHTML = '';
            previsoes.slice(0, 5).forEach((item, i) => {
              const dt = new Date(item.datetime);
              const rotulo = i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : nomesDia[dt.getDay()];
              const max = typeof item.temperature === 'number' ? Math.round(item.temperature) : '—';
              const min = typeof item.templow === 'number' ? Math.round(item.templow) : '—';
              const chuva =
                typeof item.precipitation_probability === 'number'
                  ? `${Math.round(item.precipitation_probability)}% chuva`
                  : traduzirCondicaoHA(item.condition);
              const row = document.createElement('div');
              row.className = 'dia-linha';
              row.innerHTML = `<span>${rotulo}</span><span class="mono-sm">${chuva}</span><strong class="mono-sm">${min}° / ${max}°</strong>`;
              lista.appendChild(row);
              if (i === 0) {
                const sbMin = $('sb-clima-min');
                const sbMax = $('sb-clima-max');
                const sbPonto = $('sb-range-ponto');
                if (sbMin) sbMin.textContent = `${min}°`;
                if (sbMax) sbMax.textContent = `${max}°`;
                if (sbPonto && typeof estado.climaTempNum === 'number' && typeof min === 'number' && typeof max === 'number' && max > min) {
                  const p = Math.max(8, Math.min(92, Math.round(((estado.climaTempNum - min) / (max - min)) * 100)));
                  sbPonto.style.left = `${p}%`;
                }
              }
            });
            return;
          }
        } catch {
          /* tenta próximo candidato */
        }
      }
      return;
    }
  }

  // 2. Fallback direto Open-Meteo (apenas se não houver entidade weather.* no HA)
  try {
    const url =
      'https://api.open-meteo.com/v1/forecast?latitude=-21.2478&longitude=-45.5122&current=temperature_2m,relative_humidity_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=America%2FSao_Paulo&forecast_days=5';
    const resp = await fetch(url);
    if (!resp.ok) return;
    const data = await resp.json();
    const cur = data.current || {};
    const temp = typeof cur.temperature_2m === 'number' ? cur.temperature_2m : null;
    const desc = codigoClima(cur.weather_code);
    if (temp !== null) {
      const tStr = `${temp.toFixed(1).replace('.', ',')}°C`;
      estado.climaTemp = tStr;
      estado.climaDesc = desc;
      $('kiosk-clima-temp').textContent = tStr;
      $('kiosk-clima-desc').textContent = `Santana da Vargem · ${desc}`;
      $('kiosk-descanso-clima').textContent = `Santana da Vargem · ${tStr} · ${desc}`;
      if (typeof cur.relative_humidity_2m === 'number') {
        $('kiosk-clima-umidade').textContent = `Umidade ${Math.round(cur.relative_humidity_2m)}%`;
      }
    }

    const dias = data.daily?.time || [];
    lista.innerHTML = '';
    dias.slice(0, 5).forEach((dStr, i) => {
      const dt = new Date(`${dStr}T12:00:00`);
      const rotulo = i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : nomesDia[dt.getDay()];
      const max = Math.round(data.daily.temperature_2m_max[i]);
      const min = Math.round(data.daily.temperature_2m_min[i]);
      const chuva = Math.round(data.daily.precipitation_probability_max[i] || 0);
      const row = document.createElement('div');
      row.className = 'dia-linha';
      row.innerHTML = `<span>${rotulo}</span><span class="mono-sm">${chuva}% chuva</span><strong class="mono-sm">${min}° / ${max}°</strong>`;
      lista.appendChild(row);
    });
  } catch {
    /* mantém estado anterior */
  }
}

// VOZ GEMINI LIVE REAL + CHAT TEXTO
async function garantirControladorVoz() {
  if (!estado.hass) return null;
  if (!estado.controladorVoz) {
    const mod = await import('/luna-painel/central/voz.js');
    estado.controladorVoz = new mod.ControladorVoz({
      aoEstado: (st, detalhe) => {
        const ativo = st === 'conectando' || st === 'ouvindo' || st === 'processando' || st === 'respondendo' || st === 'ferramenta';
        estado.vozAtiva = ativo;
        document.querySelectorAll('.rosto-luna').forEach(rosto => {
          rosto.dataset.expressao = ativo || st === 'erro' ? st : 'repouso';
        });
        const txtVoz =
          st === 'conectando'
            ? 'Conectando voz…'
            : st === 'ouvindo'
            ? 'Ouvindo você…'
            : st === 'respondendo'
            ? 'Luna falando…'
            : 'Falar com a Luna';
        $('kiosk-btn-voz').parentElement.classList.toggle('ativo', ativo);
        $('kiosk-btn-voz-txt').textContent = txtVoz;
        const sbBtn = $('sb-btn-luna');
        const sbTxt = $('sb-luna-txt');
        if (sbBtn) sbBtn.parentElement.classList.toggle('ativo', ativo);
        if (sbTxt) sbTxt.textContent = txtVoz;
        $('kiosk-luna-estado').textContent =
          st === 'ouvindo' ? 'Luna · Ouvindo' : st === 'respondendo' ? 'Luna · Falando' : st === 'erro' ? 'Luna · Erro' : 'Luna · Pronta';
        if (detalhe && st === 'erro') adicionarMensagemChat('luna', detalhe);
      },
      aoMensagens: (msgs) => {
        const log = $('kiosk-chat-log');
        log.innerHTML = '';
        msgs.slice(-20).forEach((m) => adicionarMensagemChat(m.autor === 'usuario' ? 'user' : 'luna', m.texto));
      },
      aoEvento: () => {},
    });
    setInterval(() => {
      if (!estado.controladorVoz) return;
      const nivel = estado.controladorVoz.nivelAudio?.();
      const energia = typeof nivel === 'number' ? nivel : estado.vozAtiva ? 0.35 : 0;
      if (estado.emDescanso) nucleoStandby?.definirEnergia(energia);
      else nucleo2d?.definirEnergia(energia);
    }, 80);
  }
  estado.controladorVoz.atualizar(estado.hass);
  return estado.controladorVoz;
}

function adicionarMensagemChat(autor, texto) {
  const log = $('kiosk-chat-log');
  const div = document.createElement('div');
  div.className = `chat-msg ${autor === 'user' ? 'user' : 'luna'}`;
  div.textContent = texto;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

// INTERAÇÕES DE TOQUE DO KIOSK
function ligarInteracoes() {
  document.querySelectorAll('.carinho-luna').forEach(ligarCarinho);
  // Qualquer toque reseta o timer de descanso
  const registrarToque = () => {
    estado.ultimoToque = Date.now();
  };
  document.addEventListener('pointerdown', registrarToque, { passive: true });
  $('kiosk-descanso').addEventListener('pointerdown', (e) => {
    if (e.target.closest('.sb-btn-luna, [data-alternar-escuta], #sb-mini-player')) return;
    sairDescanso();
  });
  const sbMpPlay = $('sb-mp-play');
  if (sbMpPlay) {
    sbMpPlay.onclick = (e) => {
      e.stopPropagation();
      const retomar = !estado.tvTocando;
      void chamarCentral('midia', { operacao: 'controlar', tipo: estado.tvTipo || 'auto', acao: retomar ? 'retomar' : 'pausar' });
    };
  }
  $('kiosk-btn-descanso').onclick = () => entrarDescanso();

  // Carrossel automático inteligente (Quarto -> Cinema -> PCs -> Casa & Clima)
  const INTERVALO_CARROSSEL_MS = 8000;
  const abas = Array.from(document.querySelectorAll('.aba'));
  const trilho = $('kiosk-trilho');
  let slideIdx = 0;
  let carrosselAuto = true;
  let inicioSlide = Date.now();
  let toqueManualAbaEm = 0;

  const irParaSlide = (novoIdx, manual = false) => {
    slideIdx = ((novoIdx % abas.length) + abas.length) % abas.length;
    inicioSlide = Date.now();
    if (manual) toqueManualAbaEm = Date.now();
    if (trilho) trilho.style.transform = `translateX(-${slideIdx * 100}%)`;
    abas.forEach((b, i) => {
      b.classList.toggle('ativa', i === slideIdx);
      const prog = b.querySelector('.prog');
      if (prog) prog.style.width = carrosselAuto ? '0%' : i === slideIdx ? '100%' : '0%';
    });
  };
  irParaSlideGlobal = (idx) => {
    if (Date.now() - toqueManualAbaEm < 15000) return;
    if (slideIdx !== idx) irParaSlide(idx, false);
  };

  abas.forEach((btn, i) => {
    btn.onclick = () => irParaSlide(i, true);
  });
  const btnProx = $('kiosk-btn-prox');
  if (btnProx) btnProx.onclick = () => irParaSlide(slideIdx + 1, true);
  const btnAuto = $('kiosk-btn-auto');
  if (btnAuto) {
    btnAuto.onclick = () => {
      carrosselAuto = !carrosselAuto;
      inicioSlide = Date.now();
      btnAuto.classList.toggle('ativo', carrosselAuto);
      btnAuto.textContent = carrosselAuto ? 'Auto · 8s' : 'Pausado';
      const prog = abas[slideIdx]?.querySelector('.prog');
      if (prog && !carrosselAuto) prog.style.width = '100%';
    };
  }

  // Swipe horizontal no palco do carrossel
  const viewport = $('kiosk-viewport');
  let swipeX = 0;
  if (viewport) {
    viewport.addEventListener('pointerdown', (e) => {
      if (e.target.closest('#kiosk-dimmer')) return;
      swipeX = e.clientX;
    });
    viewport.addEventListener('pointerup', (e) => {
      if (!swipeX) return;
      const dx = e.clientX - swipeX;
      swipeX = 0;
      if (Math.abs(dx) > 55) irParaSlide(dx < 0 ? slideIdx + 1 : slideIdx - 1);
    });
  }

  // Loop de progresso do carrossel (inteligente por contexto: fixa Cinema quando Kodi toca / PCs em alerta)
  setInterval(() => {
    if (!carrosselAuto) return;
    const modalAberto = !$('kiosk-modal-luz').hidden || !$('kiosk-modal-chat').hidden;
    if (estado.emDescanso || estado.vozAtiva || modalAberto || Date.now() - estado.travaArraste < 4000) {
      inicioSlide = Date.now();
      return;
    }
    if (estado.tvTocando && Date.now() - toqueManualAbaEm > 15000) {
      if (slideIdx !== 1) irParaSlide(1, false);
      inicioSlide = Date.now();
      return;
    }
    if ((faixaDesligamento?.temAgendamento() || alertaTermicoAtivo) && Date.now() - toqueManualAbaEm > 15000) {
      if (slideIdx !== 2) irParaSlide(2, false);
      inicioSlide = Date.now();
      return;
    }
    const decorrido = Date.now() - inicioSlide;
    const pct = Math.min(100, (decorrido / INTERVALO_CARROSSEL_MS) * 100);
    const prog = abas[slideIdx]?.querySelector('.prog');
    if (prog) prog.style.width = `${pct.toFixed(1)}%`;
    if (decorrido >= INTERVALO_CARROSSEL_MS) irParaSlide(slideIdx + 1);
  }, 200);

  // Dimmer físico horizontal por arraste
  const dimmer = $('kiosk-dimmer');
  let arrastando = false;
  let moveu = false;
  let xInicial = 0;

  dimmer.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#kiosk-btn-luz-modal')) return;
    arrastando = true;
    moveu = false;
    xInicial = e.clientX;
    estado.travaArraste = Date.now();
    dimmer.classList.add('arrastando');
    dimmer.setPointerCapture(e.pointerId);
  });

  dimmer.addEventListener('pointermove', (e) => {
    if (!arrastando) return;
    if (Math.abs(e.clientX - xInicial) > 8) moveu = true;
    if (moveu) {
      const rect = dimmer.getBoundingClientRect();
      const pct = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100)));
      estado.luzAcesa = pct > 0;
      estado.luzBrilho = pct;
      if (pct > 0) estado.luzUltimoBrilho = pct;
      estado.cenaAtiva = pct === 0 ? 'dormir' : null;
      renderizarLuz();
    }
  });

  const finalizarArraste = () => {
    if (!arrastando) return;
    arrastando = false;
    dimmer.classList.remove('arrastando');
    estado.travaArraste = Date.now();
    if (moveu) {
      if (estado.luzBrilho <= 0) {
        void chamarCentral('luz', { operacao: 'desligar' });
      } else {
        void chamarCentral('luz', { operacao: 'brilho_absoluto', brilho_pct: estado.luzBrilho });
      }
    } else {
      const ligar = !estado.luzAcesa;
      estado.luzAcesa = ligar;
      estado.luzBrilho = ligar ? Math.max(10, estado.luzUltimoBrilho || 65) : 0;
      estado.cenaAtiva = ligar ? null : 'dormir';
      renderizarLuz();
      void chamarCentral('luz', { operacao: ligar ? 'ligar' : 'desligar' });
    }
  };
  dimmer.addEventListener('pointerup', finalizarArraste);
  dimmer.addEventListener('pointercancel', finalizarArraste);

  // 4 Cenas reais
  document.querySelectorAll('.tile-cena').forEach((btn) => {
    btn.onclick = () => {
      const cena = btn.dataset.cena;
      estado.cenaAtiva = cena;
      estado.travaArraste = Date.now();
      if (cena === 'dormir') {
        estado.luzAcesa = false;
        estado.luzBrilho = 0;
        renderizarLuz();
        void chamarCentral('luz', { operacao: 'desligar' });
        const alvos = estado.pcOnline ? ['pc_principal', 'homelab'] : ['homelab'];
        void Promise.all(alvos.map((alvo) => agendarDesligamentoDireto(estado.hass, alvo).catch(() => null)))
          .then(() => sincronizarPlataforma());
        palcoVoz?.mostrarMensagem(
          'Boa noite',
          estado.pcOnline
            ? 'Apaguei a luz do quarto e agendei o desligamento do PC Principal e do HomeLab em 60 segundos. Bom descanso!'
            : 'Apaguei a luz do quarto e agendei o desligamento do Servidor HomeLab em 60 segundos. Bom descanso!',
          { expressao: 'serena', duracaoMs: 7000, acao: 'Rotina Dormir · 60s para cancelar' }
        );
        setTimeout(() => entrarDescanso(), 2600);
      } else {
        const mapa = { cinema: [20, 3000], relaxar: [40, 3000], leitura: [85, 4500] };
        const [bri, kel] = mapa[cena] || [65, 4000];
        estado.luzAcesa = true;
        estado.luzBrilho = bri;
        estado.luzKelvin = kel;
        renderizarLuz();
        void chamarCentral('luz', { operacao: 'cena', cena });
      }
    };
  });

  // Modal Luz do Quarto (Tuya online: Brilho vertical, Cor RGB, Temperatura Kelvin e 8 favoritos)
  const selecionarModoLuz = (modo) => {
    document.querySelectorAll('[data-luz-modo]').forEach((b) => {
      b.classList.toggle('ativo', b.dataset.luzModo === modo);
    });
    document.querySelectorAll('[data-luz-painel]').forEach((p) => {
      p.hidden = p.dataset.luzPainel !== modo;
    });
  };
  const atualizarPreviaCor = () => {
    const h = Number($('kiosk-hue-range')?.value ?? estado.luzHue);
    const s = Number($('kiosk-sat-range')?.value ?? estado.luzSat);
    if ($('kiosk-hue-val')) $('kiosk-hue-val').textContent = `${h}°`;
    if ($('kiosk-sat-val')) $('kiosk-sat-val').textContent = `${s}%`;
    const prev = $('kiosk-cor-previa');
    if (prev) prev.style.backgroundColor = `hsl(${h}, ${s}%, 55%)`;
  };
  $('kiosk-btn-luz-modal').onclick = (e) => {
    e.stopPropagation();
    selecionarModoLuz('brilho');
    if ($('kiosk-kelvin-range')) $('kiosk-kelvin-range').value = String(estado.luzKelvin);
    if ($('kiosk-kelvin-val')) $('kiosk-kelvin-val').textContent = `${estado.luzKelvin}K`;
    if ($('kiosk-hue-range')) $('kiosk-hue-range').value = String(estado.luzHue);
    if ($('kiosk-sat-range')) $('kiosk-sat-range').value = String(estado.luzSat);
    atualizarPreviaCor();
    atualizarModalLuz();
    $('kiosk-modal-luz').hidden = false;
  };
  document.querySelectorAll('[data-luz-modo]').forEach((b) => {
    b.onclick = () => selecionarModoLuz(b.dataset.luzModo);
  });
  const btnPowerModal = $('kiosk-modal-luz-power');
  if (btnPowerModal) {
    btnPowerModal.onclick = () => {
      const ligar = !estado.luzAcesa;
      estado.travaArraste = Date.now();
      estado.luzAcesa = ligar;
      estado.luzBrilho = ligar ? Math.max(10, estado.luzUltimoBrilho || 65) : 0;
      renderizarLuz();
      void chamarCentral('luz', { operacao: ligar ? 'ligar' : 'desligar' });
    };
  }
  const pilar = $('kiosk-luz-pilar');
  if (pilar) {
    let arrastandoPilar = false;
    const aplicarY = (clientY) => {
      const rect = pilar.getBoundingClientRect();
      const ratio = 1 - (clientY - rect.top) / rect.height;
      const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
      estado.luzAcesa = pct > 0;
      estado.luzBrilho = pct;
      if (pct > 0) estado.luzUltimoBrilho = pct;
      renderizarLuz();
    };
    pilar.addEventListener('pointerdown', (e) => {
      arrastandoPilar = true;
      pilar.classList.add('arrastando');
      pilar.setPointerCapture?.(e.pointerId);
      aplicarY(e.clientY);
    });
    pilar.addEventListener('pointermove', (e) => {
      if (!arrastandoPilar) return;
      aplicarY(e.clientY);
    });
    const finalizarPilar = () => {
      if (!arrastandoPilar) return;
      arrastandoPilar = false;
      pilar.classList.remove('arrastando');
      estado.travaArraste = Date.now();
      if (estado.luzBrilho <= 0) void chamarCentral('luz', { operacao: 'desligar' });
      else void chamarCentral('luz', { operacao: 'brilho_absoluto', brilho_pct: estado.luzBrilho });
    };
    pilar.addEventListener('pointerup', finalizarPilar);
    pilar.addEventListener('pointercancel', finalizarPilar);
  }
  const enviarCorHs = () => {
    const h = Number($('kiosk-hue-range').value);
    const s = Number($('kiosk-sat-range').value);
    estado.luzHue = h;
    estado.luzSat = s;
    estado.luzModoCor = 'hs';
    estado.luzAcesa = true;
    estado.travaArraste = Date.now();
    renderizarLuz();
    void estado.hass?.callService('light', 'turn_on', { entity_id: LIGHT_ENTITY, hs_color: [h, s] });
  };
  if ($('kiosk-hue-range')) {
    $('kiosk-hue-range').oninput = atualizarPreviaCor;
    $('kiosk-hue-range').onchange = enviarCorHs;
  }
  if ($('kiosk-sat-range')) {
    $('kiosk-sat-range').oninput = atualizarPreviaCor;
    $('kiosk-sat-range').onchange = enviarCorHs;
  }
  $('kiosk-kelvin-range').oninput = (e) => {
    $('kiosk-kelvin-val').textContent = `${e.target.value}K`;
  };
  $('kiosk-kelvin-range').onchange = (e) => {
    const k = Number(e.target.value);
    estado.luzKelvin = k;
    estado.luzModoCor = 'color_temp';
    estado.luzRgb = null;
    estado.luzAcesa = true;
    estado.travaArraste = Date.now();
    renderizarLuz();
    void chamarCentral('luz', { operacao: 'temperatura', temperatura_kelvin: k });
  };
  document.querySelectorAll('[data-kelvin]').forEach((b) => {
    b.onclick = () => {
      const k = Number(b.dataset.kelvin);
      estado.luzKelvin = k;
      estado.luzModoCor = 'color_temp';
      estado.luzRgb = null;
      estado.luzAcesa = true;
      estado.travaArraste = Date.now();
      $('kiosk-kelvin-range').value = String(k);
      $('kiosk-kelvin-val').textContent = `${k}K`;
      renderizarLuz();
      void chamarCentral('luz', { operacao: 'temperatura', temperatura_kelvin: k });
    };
  });
  document.querySelectorAll('[data-rgb]').forEach((b) => {
    b.onclick = () => {
      const rgb = b.dataset.rgb.split(',').map(Number);
      estado.luzRgb = rgb;
      estado.luzModoCor = 'rgb';
      estado.luzAcesa = true;
      estado.travaArraste = Date.now();
      renderizarLuz();
      void estado.hass?.callService('light', 'turn_on', { entity_id: LIGHT_ENTITY, rgb_color: rgb });
    };
  });

  // Cinema controles
  $('kiosk-btn-play').onclick = () => {
    const retomar = !estado.tvTocando;
    void chamarCentral('midia', { operacao: 'controlar', tipo: estado.tvTipo || 'auto', acao: retomar ? 'retomar' : 'pausar' });
  };
  const btnStop = $('kiosk-btn-stop');
  if (btnStop) {
    btnStop.onclick = () => {
      estado.tvTocando = false;
      $('kiosk-btn-play').textContent = 'Continuar';
      void chamarCentral('midia', { operacao: 'controlar', tipo: estado.tvTipo || 'auto', acao: 'parar' });
    };
  }
  $('kiosk-btn-prev').onclick = async () => {
    const p = await chamarCentral('midia', { operacao: 'preparar_serie', acao: 'anterior' });
    if (p?.revisao?.id) await chamarCentral('midia', { operacao: 'executar', revisao_id: p.revisao.id });
  };
  $('kiosk-btn-next').onclick = async () => {
    const p = await chamarCentral('midia', { operacao: 'preparar_serie', acao: 'proximo' });
    if (p?.revisao?.id) await chamarCentral('midia', { operacao: 'executar', revisao_id: p.revisao.id });
  };
  $('kiosk-btn-vdown').onclick = () => void chamarCentral('midia', { operacao: 'volume', acao: 'diminuir', passos: 1 });
  $('kiosk-btn-vup').onclick = () => void chamarCentral('midia', { operacao: 'volume', acao: 'aumentar', passos: 1 });

  // Faixa de contagem regressiva (60s) + Palco de Conversa Flutuante
  faixaDesligamento = criarFaixaDesligamento({
    obterHass: () => estado.hass,
    aoAtualizar: () => sincronizarPlataforma(),
  });
  let escuta;
  const garantirVoz = () => {
    if (!escuta && estado.hass?.connection) {
      escuta = new VozTablet(estado.hass);
      escuta.assinar(atualizarEscuta);
    }
    return escuta;
  };
  palcoVoz = criarPalcoVoz({
    aoInterromper: () => { if (escuta?.conversaAtiva) void escuta.alternarConversa(); },
  });

  // Botões silenciosos de desligar PC Principal e HomeLab
  const btnDeslPc = $('kiosk-btn-desligar-pc');
  if (btnDeslPc) {
    btnDeslPc.onclick = async () => {
      btnDeslPc.disabled = true;
      try {
        await agendarDesligamentoDireto(estado.hass, 'pc_principal');
        await sincronizarPlataforma();
      } finally { btnDeslPc.disabled = false; }
    };
  }
  const btnDeslHl = $('kiosk-btn-desligar-hl');
  if (btnDeslHl) {
    btnDeslHl.onclick = async () => {
      btnDeslHl.disabled = true;
      try {
        await agendarDesligamentoDireto(estado.hass, 'homelab');
        await sincronizarPlataforma();
      } finally { btnDeslHl.disabled = false; }
    };
  }

  // Voz & Chat (100% unificado em VozTablet)
  let alternandoEscuta = false;
  let vozAtivaAnterior = false;
  const controlesEscuta = [...document.querySelectorAll('[data-alternar-escuta]')];
  const atualizarEscuta = resumo => {
    const titulo = resumo.habilitada ? 'Desativar Ei, Luna' : 'Ativar Ei, Luna';
    controlesEscuta.forEach(botao => {
      botao.textContent = 'Ei, Luna';
      botao.setAttribute('aria-pressed', String(resumo.habilitada));
      botao.setAttribute('aria-label', titulo);
      botao.title = titulo;
    });
    const emConversa = Boolean(resumo.conversaAtiva || resumo.modo === 'detectando');
    if (emConversa && !vozAtivaAnterior) {
      clearTimeout(timerRetornoStandByVoz);
      if (estado.emDescanso) ajustarBrilhoTela(brilhoDespertarVoz());
    } else if (!emConversa && vozAtivaAnterior && estado.emDescanso) {
      clearTimeout(timerRetornoStandByVoz);
      timerRetornoStandByVoz = setTimeout(() => {
        if (estado.emDescanso && !estado.vozAtiva) ajustarBrilhoTela(brilhoStandBy(modoStandByPorHora()));
      }, 15000);
    }
    vozAtivaAnterior = emConversa;
    palcoVoz?.atualizarVoz(resumo);
    if (resumo.habilitada || resumo.conversaAtiva || resumo.modo === 'erro') {
      estado.vozAtiva = resumo.conversaAtiva;
      $('kiosk-luna-estado').textContent = resumo.estado;
      $('sb-luna-txt').textContent = resumo.estado;
      document.querySelectorAll('.rosto-luna').forEach(rosto => {
        if (!rosto.closest('.luna-palco-voz')) {
          rosto.dataset.expressao = resumo.conversaAtiva ? resumo.modo : 'repouso';
        }
      });
    } else {
      estado.vozAtiva = false;
      $('kiosk-luna-estado').textContent = 'Luna · Pronta';
      $('sb-luna-txt').textContent = 'Falar com a Luna';
    }
  };
  controlesEscuta.forEach(botao => {
    botao.onclick = async () => {
      if (alternandoEscuta || !estado.hass?.connection) return;
      alternandoEscuta = true;
      controlesEscuta.forEach(b => b.disabled = true);
      try {
        const v = garantirVoz();
        if (v.habilitada && v.conversaAtiva) v.sessaoGemini?.interromper();
        await v.habilitar(!v.habilitada);
      } finally {
        alternandoEscuta = false;
        controlesEscuta.forEach(b => b.disabled = false);
      }
    };
  });
  const acionarVoz = async () => {
    if (alternandoEscuta) return;
    const v = garantirVoz();
    if (!v) return;
    await v.alternarConversa();
  };
  $('kiosk-btn-voz').onclick = () => void acionarVoz();
  const sbBtnLuna = $('sb-btn-luna');
  if (sbBtnLuna) {
    sbBtnLuna.onclick = (e) => {
      e.stopPropagation();
      void acionarVoz();
    };
  }
  $('kiosk-btn-chat').onclick = () => {
    $('kiosk-modal-chat').hidden = false;
    $('kiosk-chat-input').focus();
  };
  $('kiosk-chat-form').onsubmit = async (e) => {
    e.preventDefault();
    const campo = $('kiosk-chat-input');
    const txt = campo.value.trim();
    if (!txt) return;
    campo.value = '';
    const ctrl = await garantirControladorVoz();
    if (ctrl) await ctrl.enviarTexto(txt);
  };

  // Onda 4: Modo Cinema Auto, WoL PC, Memórias & Auditoria/Regras/Logs
  const btnCinema = $('kiosk-btn-cinema-auto');
  if (btnCinema) {
    btnCinema.onclick = async () => {
      const prox = !estado.modoCinema?.habilitado;
      const res = await chamarCentral('modo_cinema', { habilitado: prox });
      if (res?.modo_cinema) estado.modoCinema = res.modo_cinema;
      renderizarPresencaECinema();
      void sincronizarCentral();
    };
  }
  const btnWol = $('kiosk-btn-wol-pc');
  if (btnWol) {
    btnWol.onclick = async () => {
      btnWol.disabled = true;
      btnWol.textContent = 'Enviando…';
      try {
        const res = await chamarPlataforma('energia', { etapa: 'acordar', alvo: 'pc_principal' });
        btnWol.textContent = res?.ok || res?.confirmado ? 'WoL enviado' : 'Tentar novamente';
      } catch {
        btnWol.textContent = 'Falha WoL';
      }
      btnWol.disabled = false;
    };
  }
  const btnEcoMem = $('kiosk-eco-btn-memoria');
  if (btnEcoMem) {
    btnEcoMem.onclick = () => {
      renderizarModalMemoria();
      $('kiosk-modal-memoria').hidden = false;
    };
  }
  const formMem = $('kiosk-mem-form');
  if (formMem) {
    formMem.onsubmit = async (e) => {
      e.preventDefault();
      const inp = $('kiosk-mem-texto');
      const txt = inp.value.trim();
      if (!txt) return;
      const cat = $('kiosk-mem-cat')?.value || 'preferencia';
      inp.value = '';
      await chamarPlataforma('memorias', { operacao: 'salvar', texto: txt, categoria: cat });
      await sincronizarPlataforma();
    };
  }
  const btnEcoAud = $('kiosk-eco-btn-auditoria');
  if (btnEcoAud) {
    btnEcoAud.onclick = () => {
      renderizarModalAuditoria();
      $('kiosk-modal-auditoria').hidden = false;
    };
  }
  document.querySelectorAll('[data-aud-tab]').forEach((tabBtn) => {
    tabBtn.onclick = () => {
      const alvo = tabBtn.dataset.audTab;
      document.querySelectorAll('[data-aud-tab]').forEach((b) => b.classList.toggle('ativo', b === tabBtn));
      ['eventos', 'regras', 'logs'].forEach((n) => {
        const el = $(`kiosk-aud-painel-${n}`);
        if (el) el.hidden = n !== alvo;
      });
    };
  });
  const formRegra = $('kiosk-regra-form');
  if (formRegra) {
    formRegra.onsubmit = async (e) => {
      e.preventDefault();
      const nome = $('kiosk-regra-nome').value.trim();
      if (!nome) return;
      const metrica = $('kiosk-regra-metrica').value;
      const limiar = Number($('kiosk-regra-limiar').value || 85);
      await chamarPlataforma('regras', { operacao: 'salvar', nome, metrica, limiar, cooldown: 300 });
      $('kiosk-regra-nome').value = '';
      $('kiosk-regra-feedback').textContent = 'Rascunho criado. Toque em Simular para liberar Ativar.';
      await sincronizarPlataforma();
    };
  }
  const formLogs = $('kiosk-logs-form');
  if (formLogs) {
    formLogs.onsubmit = async (e) => {
      e.preventDefault();
      const alvo = $('kiosk-logs-alvo')?.value || 'luna-host.service';
      const filtro = ($('kiosk-logs-filtro')?.value || '').slice(0, 80);
      const out = $('kiosk-logs-saida');
      if (out) out.textContent = 'Consultando…';
      try {
        const res = await chamarPlataforma('logs', { alvo, filtro });
        if (out) {
          out.textContent = res?.ok
            ? (res.linhas?.length ? res.linhas.join('\n') : 'Sem linhas com esse filtro.')
            : res?.erro || 'Logs indisponíveis.';
        }
      } catch {
        if (out) out.textContent = 'Erro ao consultar logs.';
      }
    };
  }

  // Fechar modais
  document.querySelectorAll('[data-fechar-modal]').forEach((b) => {
    b.onclick = () => {
      $(b.dataset.fecharModal).hidden = true;
    };
  });
}

// INICIALIZAÇÃO
let iniciado = false;
function montarKiosk(hass) {
  estado.hass = hass;
  if (iniciado) {
    sincronizarEntidadesLocais();
    return;
  }
  iniciado = true;
  $('kiosk-entrada').hidden = true;
  $('kiosk-app').hidden = false;

  nucleo2d = new NucleoLuna2D($('kiosk-luna-canvas'));
  nucleo2d.iniciar();
  const sbCanvas = $('sb-luna-canvas');
  if (sbCanvas) {
    nucleoStandby = new NucleoLuna2D(sbCanvas);
    nucleoStandby.iniciar();
    nucleoStandby.definirPausado(true);
  }
  ligarInteracoes();
  atualizarRelogio();
  sincronizarEntidadesLocais();
  void sincronizarCentral();
  void sincronizarPlataforma();
  void sincronizarHistoricoMidia();
  void sincronizarClima();

  window.addEventListener('kiosk:estado', sincronizarEntidadesLocais);
  setInterval(atualizarRelogio, 1000);
  setInterval(() => {
    if (!estado.emDescanso) {
      void sincronizarCentral();
      void sincronizarPlataforma();
    }
  }, 10000);
  setInterval(() => {
    if (!estado.emDescanso) void sincronizarHistoricoMidia();
  }, 30000);
  setInterval(sincronizarClima, 15 * 60 * 1000);
}

const cliente = new ClienteKiosk(({ estado: st, mensagem, hass }) => {
  const badge = $('kiosk-conexao-badge');
  if (st === 'conectado') {
    badge.textContent = 'Online';
    badge.classList.remove('offline');
    montarKiosk(hass);
  } else if (st === 'desconectado') {
    badge.textContent = 'Reconectando…';
    badge.classList.add('offline');
  } else if (!iniciado) {
    $('kiosk-entrada-msg').textContent = mensagem;
    $('kiosk-entrada').hidden = false;
    $('kiosk-app').hidden = true;
  }
});

$('kiosk-btn-entrar').onclick = () => void cliente.entrar($('kiosk-lembrar').checked);
void cliente.iniciar();
