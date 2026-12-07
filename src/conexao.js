import {
  createConnection,
  getAuth,
  getStates,
  getUser,
  subscribeConfig,
  subscribeEntities,
} from 'home-assistant-js-websocket';

const CHAVE_TOKEN = 'luna-kiosk:autenticacao';
const CHAVE_LEMBRAR = 'luna-kiosk:lembrar';
const PRAZO = 15000;

function comPrazo(promessa, ms = PRAZO) {
  let limite;
  return Promise.race([
    promessa,
    new Promise((_, rejeitar) => {
      limite = setTimeout(() => rejeitar(new Error('Prazo excedido')), ms);
    }),
  ]).finally(() => clearTimeout(limite));
}

function carregarTokens() {
  for (const chave of [CHAVE_TOKEN, 'hassTokens']) {
    for (const alvo of [localStorage, sessionStorage]) {
      try {
        const valor = alvo.getItem(chave);
        if (valor) return JSON.parse(valor);
      } catch {
        /* sem armazenamento */
      }
    }
  }
  return undefined;
}

function salvarTokens(dados) {
  try {
    if (dados === null) {
      localStorage.removeItem(CHAVE_TOKEN);
      sessionStorage.removeItem(CHAVE_TOKEN);
      return;
    }
    const lembrar = localStorage.getItem(CHAVE_LEMBRAR) !== '0';
    (lembrar ? localStorage : sessionStorage).setItem(CHAVE_TOKEN, JSON.stringify(dados));
  } catch {
    /* segue em memória */
  }
}

export function temRetornoAutenticacao() {
  try {
    const p = new URL(location.href).searchParams;
    return p.get('auth_callback') === '1' && Boolean(p.get('code'));
  } catch {
    return false;
  }
}

export class ClienteKiosk {
  constructor(aoEstado = () => {}) {
    this.aoEstado = aoEstado;
    this.hass = {
      connection: undefined,
      states: {},
      config: {},
      user: undefined,
      estadosAtualizadosEm: 0,
      callWS: (mensagem) => this.connection.sendMessagePromise(mensagem),
      callService: (domain, service, serviceData = {}) =>
        this.connection.sendMessagePromise({
          type: 'call_service',
          domain,
          service,
          service_data: serviceData,
        }),
    };
    this.encerrado = false;
  }

  emitir(estado, mensagem) {
    if (!this.encerrado) this.aoEstado({ estado, mensagem, hass: this.hass });
  }

  async iniciar() {
    if (!carregarTokens() && !temRetornoAutenticacao()) {
      this.emitir('entrar', 'Entre com sua conta administrativa do Home Assistant.');
      return false;
    }
    return this.conectar();
  }

  async entrar(lembrar = true) {
    localStorage.setItem(CHAVE_LEMBRAR, lembrar ? '1' : '0');
    return this.conectar(true);
  }

  async conectar(redirecionar = false) {
    this.emitir('conectando', 'Conectando ao Home Assistant…');
    try {
      const auth = await getAuth({
        hassUrl: location.origin,
        limitHassInstance: true,
        loadTokens: async () => carregarTokens(),
        saveTokens: salvarTokens,
      });
      if (this.encerrado) return false;
      this.autenticacao = auth;
      this.connection = await comPrazo(
        createConnection({ auth, setupRetry: 0, connectTimeout: 10000 })
      );
      this.hass.connection = this.connection;

      this.aoDesconectar = () => {
        this.emitir('desconectado', 'Reconectando…');
        window.dispatchEvent(new CustomEvent('kiosk:estado'));
      };
      this.aoReconectar = () => {
        void this.atualizarIdentidade().then(() => this.emitir('conectado', 'Online'));
      };
      this.connection.addEventListener('disconnected', this.aoDesconectar);
      this.connection.addEventListener('ready', this.aoReconectar);

      await this.atualizarIdentidade();
      this.cancelarEstados = subscribeEntities(this.connection, (estados) => {
        this.hass.states = estados;
        this.hass.estadosAtualizadosEm = Date.now();
        window.dispatchEvent(new CustomEvent('kiosk:estado'));
      });
      this.cancelarConfig = subscribeConfig(this.connection, (cfg) => {
        this.hass.config = cfg;
      });
      this.vigia = setInterval(() => void this.vigiar(), 30000);

      if (temRetornoAutenticacao()) {
        history.replaceState(null, '', location.pathname + location.hash);
      }
      this.emitir('conectado', 'Online');
      return true;
    } catch {
      if (redirecionar && !carregarTokens()) return false;
      salvarTokens(null);
      this.emitir('erro', 'Não foi possível autenticar. Toque em Entrar para tentar novamente.');
      return false;
    }
  }

  async atualizarIdentidade() {
    const [usuario, estados] = await comPrazo(
      Promise.all([getUser(this.connection), getStates(this.connection)])
    );
    if (usuario?.is_admin !== true) throw new Error('Conta administrativa obrigatória');
    this.hass.user = usuario;
    this.hass.states = Object.fromEntries(estados.map((item) => [item.entity_id, item]));
    this.hass.estadosAtualizadosEm = Date.now();
    window.dispatchEvent(new CustomEvent('kiosk:estado'));
  }

  async vigiar() {
    if (this.encerrado || this.vigiando || !this.connection) return;
    this.vigiando = true;
    try {
      await comPrazo(this.connection.ping(), 8000);
      if (Date.now() - this.hass.estadosAtualizadosEm > 45000) {
        const estados = await comPrazo(getStates(this.connection), 10000);
        this.hass.states = Object.fromEntries(estados.map((item) => [item.entity_id, item]));
        this.hass.estadosAtualizadosEm = Date.now();
        window.dispatchEvent(new CustomEvent('kiosk:estado'));
      }
    } catch {
      this.aoDesconectar?.();
      this.connection.reconnect(true);
    } finally {
      this.vigiando = false;
    }
  }

  destruir() {
    this.encerrado = true;
    clearInterval(this.vigia);
    this.cancelarEstados?.();
    this.cancelarConfig?.();
    this.connection?.removeEventListener('disconnected', this.aoDesconectar);
    this.connection?.removeEventListener('ready', this.aoReconectar);
    this.connection?.close();
  }
}
