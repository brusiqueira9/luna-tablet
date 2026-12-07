# Luna Tablet — Painel Mural Portrait (PWA Kiosk)

![PWA](https://img.shields.io/badge/PWA-Portrait_Kiosk-38c3e3?style=flat-square)
![Chrome 95+](https://img.shields.io/badge/Target-Chrome_95%2B-32c98e?style=flat-square)
![Home Assistant](https://img.shields.io/badge/Home_Assistant-WebSocket-41BDF5?style=flat-square&logo=homeassistant&logoColor=white)
![esbuild](https://img.shields.io/badge/Build-esbuild-FFCF00?style=flat-square&logo=esbuild&logoColor=black)

Interface **PWA portrait mural** projetada especificamente para tablets fixados na parede (incluindo hardware legado rodando **Chrome 95+**), com foco em baixo consumo de memória, resposta tátil imediata e conexão direta em tempo real ao **Home Assistant** via WebSocket.

---

## Telas em Funcionamento

<table>
  <tr>
    <td align="center">
      <strong>Quarto &amp; Iluminação</strong><br/>
      <img src="docs/screenshots/tablet-quarto.png" alt="Luna Tablet - Quarto" width="340" />
    </td>
    <td align="center">
      <strong>Cinema &amp; Mídia</strong><br/>
      <img src="docs/screenshots/tablet-cinema.png" alt="Luna Tablet - Cinema" width="340" />
    </td>
  </tr>
  <tr>
    <td align="center">
      <strong>PCs &amp; HomeLab</strong><br/>
      <img src="docs/screenshots/tablet-pcs.png" alt="Luna Tablet - PCs" width="340" />
    </td>
    <td align="center">
      <strong>Casa &amp; Clima</strong><br/>
      <img src="docs/screenshots/tablet-casa-clima.png" alt="Luna Tablet - Casa e Clima" width="340" />
    </td>
  </tr>
</table>

---

## Destaques Técnicos

- **Compatibilidade com Hardware Legado (`target: chrome95`)**: bundle enxuto gerado com `esbuild` em JavaScript/CSS nativos, sem sobrecarga de frameworks pesados ou WebGL obrigatório.
- **Núcleo 2D & Expressões Interativas (`nucleo-2d.js`, `carinho.js`, `rosto-luna.css`)**: presença visual responsiva ao toque e ao estado da conexão com animações aceleradas por GPU.
- **Conexão Resiliente com Home Assistant (`conexao.js`)**: autenticação OAuth2 nativa via `home-assistant-js-websocket`, reconexão automática e atualização instantânea de entidades.
- **Tela Única Sem Rolagem**: relógio e clima no topo, controle rápido de iluminação e cenas, atalhos de cinema/mídia e barra de status operacional.
- **Instalável como PWA (`luna-kiosk.webmanifest`)**: suporte a tela cheia (`display: standalone`) em modo retrato.

---

## Arquitetura

```mermaid
flowchart TB
    PWA["Luna Tablet PWA\n(HTML + CSS + ES Modules)"] --> WS["ClienteKiosk\n(home-assistant-js-websocket)"]
    PWA --> UI["Núcleo 2D + Expressões\n(nucleo-2d.js / carinho.js)"]
    WS <-->|"WebSocket em tempo real"| HA["Home Assistant\n(Estados + Serviços)"]
```

---

## Como Rodar Localmente

```bash
# 1. Instalar dependências
npm install

# 2. Gerar build otimizado para Chrome 95+ em ./dist
npm run build

# 3. Visualizar localmente
npm run preview
```

Configure `HOME_ASSISTANT_URL` conforme o arquivo [`.env.example`](.env.example) ou sirva o conteúdo de `dist/` atrás do mesmo proxy reverso do seu Home Assistant.

---

## Ecossistema Luna

| Projeto | Descrição |
| :--- | :--- |
| [**luna-ha**](https://github.com/brusiqueira9/luna-ha) | Central de Comando 4.0 (TypeScript, React Three Fiber, ECharts) e Luna Home 2.0 para Home Assistant |
| [**luna-fusion**](https://github.com/brusiqueira9/luna-fusion) | Painel residencial tátil `ha-fusion` em React 19 + Three.js + Modo Vertical |
| [**luna-tablet**](https://github.com/brusiqueira9/luna-tablet) | PWA portrait mural para tablet de parede (compatível com Chrome 95+) *(este repositório)* |
| [**luna-carreiras**](https://github.com/brusiqueira9/luna-carreiras) | Plataforma full stack de gestão de candidaturas, agenda e processos seletivos |
| [**luna-automacoes**](https://github.com/brusiqueira9/luna-automacoes) | Automações Home Assistant, fluxos n8n e Controlador Audiovisual em Python |
| [**luna-design**](https://github.com/brusiqueira9/luna-design) | Design System 4.0, tokens, folhas de estilo e showcase interativo |
