# 🌊 HydroMonitor — Sistema Supervisório de Monitoramento Hídrico

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![ESP32](https://img.shields.io/badge/Hardware-ESP32-red)
![Python](https://img.shields.io/badge/Backend-Python%203.12-3776AB)
![Docker](https://img.shields.io/badge/Deploy-Docker%20%2B%20Nginx-2496ED)
![Status](https://img.shields.io/badge/Status-em%20opera%C3%A7%C3%A3o-brightgreen)

Sistema IoT que monitora **dois reservatórios de água** (inferior e superior) e **duas bombas** (poço artesiano e recalque) em tempo real. Dois ESP32 com sensores ultrassônicos medem os níveis. Um enlace de rádio de longa distância leva os dados até a rede interna. Um servidor Linux com Docker e Nginx publica uma dashboard para monitoramento contínuo e um painel para os operadores.

O projeto está **em operação real**, com uma dashboard aberta 24 h num computador monitorado.

<p align="center">
  <img src="docs/img/enchimento.gif" alt="Dashboard: bomba de recalque ligada enchendo o reservatório superior" width="900">
  <br><sub>Bomba de recalque ligada: o reservatório superior enche, o inferior baixa e o status passa de <b>Atenção</b> para <b>Operação</b>.</sub>
</p>

---

## 📑 Sumário

- [Como o sistema funciona](#-como-o-sistema-funciona)
- [Arquitetura](#-arquitetura)
- [Telas](#-telas)
- [Hardware](#-hardware)
- [Rede](#-rede)
- [Software](#-software)
- [Instalação do servidor](#-instalação-do-servidor-docker--nginx)
- [Rodar sem hardware (modo demonstração)](#-rodar-sem-hardware-modo-demonstração)
- [API](#-api)
- [Estrutura do repositório](#-estrutura-do-repositório)
- [Segurança e privacidade](#-segurança-e-privacidade)
- [Roadmap](#-roadmap)

---

## 💧 Como o sistema funciona

O abastecimento tem dois estágios:

1. A **bomba do poço artesiano** abastece o **reservatório inferior**.
2. A **bomba de recalque** leva a água do reservatório inferior para o **reservatório superior** (caixa d'água elevada), que distribui por gravidade.

```mermaid
flowchart LR
    P[("🕳️ Poço artesiano")] -->|Bomba do poço| RI[("Reservatório<br/>INFERIOR")]
    RI -->|Bomba de recalque| RS[("Reservatório<br/>SUPERIOR")]
    RS -->|Gravidade| C["🏢 Consumo"]

    ESPI["ESP32 Inferior<br/>nível + controle da bomba do poço"] -.mede.-> RI
    ESPI -.supervisiona / bloqueia.-> P
    ESPS["ESP32 Superior<br/>nível + estado do recalque"] -.mede.-> RS
    ESPS -.lê contato NO da contatora.-> RS
```

| Dispositivo | O que mede | O que faz |
|---|---|---|
| **ESP32 Superior** | Nível do reservatório superior (ultrassom) | Lê o **contato NO da contatora** da bomba de recalque e informa se ela está ligada e há quanto tempo |
| **ESP32 Inferior** | Nível do reservatório inferior (ultrassom) | Atua no **contato NO do circuito de comando da boia** da bomba do poço, permitindo **bloquear/liberar** a bomba. Também supervisiona o tempo de funcionamento (alerta, limite, descanso e proteção automática) |

> O ESP32 atua só no circuito de comando da boia, nunca na potência do motor. A confirmação do estado real da bomba vem de um contato auxiliar isolado.

---

## 🏗️ Arquitetura

```mermaid
flowchart TB
    subgraph Campo["📍 Área dos reservatórios"]
        ESPS["ESP32 Superior"]
        ESPI["ESP32 Inferior"]
        R1["Roteador Wi-Fi"]
        NS1["NanoStation A"]
        ESPS -- Wi-Fi --> R1
        ESPI -- Wi-Fi --> R1
        R1 --- NS1
    end

    NS1 <-. "Enlace de rádio ponto a ponto<br/>(longa distância)" .-> NS2

    subgraph Interna["🏢 Rede interna"]
        NS2["NanoStation B"]
        SW["Rede local"]
        NS2 --- SW
        subgraph Servidor["🐧 Servidor Linux"]
            NGINX["Nginx :80<br/>arquivos da dashboard"]
            API["Backend Python (Docker)<br/>127.0.0.1:8080"]
            DADOS[("dados/*.json<br/>conferências e avisos")]
            NGINX -- "/api/*" --> API
            API --- DADOS
        end
        SW --- NGINX
        PC["🖥️ Computador monitorado<br/>Dashboard 24 h"]
        OP["👷 Operadores<br/>Painel de Operação"]
    end

    PC -- "HTTP :80" --> NGINX
    OP -- "HTTP :80" --> NGINX
    PC -. "GET /dados a cada 2 s" .-> ESPS
    PC -. "GET /dados a cada 2 s" .-> ESPI
```

- **Os níveis vêm direto dos ESP32.** O navegador consulta `/dados` de cada ESP32 a cada 2 segundos.
- **O servidor guarda só o que é humano:** conferência operacional diária e avisos. Os dados ficam em JSON com gravação atômica.
- **O Nginx é a porta de entrada** (porta 80). Ele serve os arquivos estáticos e encaminha `/api/` para o container, que escuta só em `127.0.0.1`.

---

## 🖥️ Telas

### Dashboard (computador monitorado)

Mostra o nível e o volume dos dois reservatórios, uma torre animada com a cor da água variando conforme o nível, o estado e o cronômetro das bombas, a conferência do dia e os avisos ativos. Ela é **somente leitura**: não tem botões de comando.

<p align="center"><img src="docs/img/dashboard.png" alt="Dashboard do HydroMonitor" width="900"></p>

### Painel de Operação (operadores)

O operador se identifica e então pode:
- registrar a **Conferência Operacional** diária, com observação opcional;
- **bloquear ou liberar** o comando da bomba do poço, com confirmação;
- **publicar avisos**, que aparecem na dashboard na hora, e marcá-los como resolvidos.

<p align="center"><img src="docs/img/aviso.gif" alt="Operador publica um aviso e ele aparece na dashboard" width="900"><br><sub>Um aviso publicado no Painel de Operação aparece na dashboard.</sub></p>

<details>
<summary>📸 Painel de Operação completo e versão mobile</summary>
<p align="center">
  <img src="docs/img/painel-operacao.png" alt="Painel de Operação" width="640">
  <img src="docs/img/dashboard-mobile.png" alt="Dashboard no celular" width="260">
</p>
</details>

> As imagens foram geradas com o [simulador](#-rodar-sem-hardware-modo-demonstração). Nomes e endereços são fictícios.

---

## 🔌 Hardware

| Item | Qtd. | Função |
|---|---|---|
| ESP32 DevKit | 2 | Um por reservatório; servidor HTTP com os dados em JSON |
| Sensor ultrassônico | 2 | Medição da distância até a lâmina d'água |
| Interface com contato NO (contatora do recalque) | 1 | Leitura do estado da bomba de recalque pelo ESP32 Superior |
| Interface com o comando da boia (bomba do poço) | 1 | Bloqueio/liberação e leitura do estado pelo ESP32 Inferior |
| Roteador Wi-Fi | 1 | Rede local dos ESP32 junto aos reservatórios |
| NanoStation | 2 | Enlace de rádio ponto a ponto até a rede interna |
| Servidor Linux | 1 | Nginx + Docker (backend) |

### Como o nível é calculado

O sensor fica no topo do reservatório e mede a distância até a água. Com duas calibrações, a **distância com o reservatório cheio** e a **distância com ele vazio**, o firmware converte a leitura em percentual:

```
nível (%) = (distância_vazio − distância_medida) / (distância_vazio − distância_cheio) × 100
volume (L) = nível (%) × capacidade / 100
```

Leituras fora da faixa válida são descartadas. O firmware mantém o último valor válido e sinaliza falha do sensor.

---

## 📡 Rede

Os reservatórios ficam longe da rede interna, por isso a comunicação usa um **enlace de rádio ponto a ponto** com duas NanoStations:

```
[ESP32 Superior] ─┐
                  ├─ Wi-Fi ─ [Roteador] ─ [NanoStation A] ))) enlace ((( [NanoStation B] ─ [Rede interna] ─ [Servidor / PCs]
[ESP32 Inferior] ─┘
```

Dicas da implantação:
- **Configure as NanoStations em modo bridge.** Em modo roteador/NAT, os ESP32 ficam em outra sub-rede e a dashboard não os alcança.
- **Use IP fixo** para os dois ESP32 e para o servidor.
- **Mantenha o alinhamento e a visada** do enlace. Cabos e conectores externos precisam de proteção contra intempéries.

---

## 🧠 Software

| Camada | Tecnologia | Onde |
|---|---|---|
| Firmware | C++ / Arduino (ESP32, `WebServer`, `ArduinoJson`, `Preferences`) | [`firmware/`](firmware/) |
| Frontend | HTML, CSS e JavaScript puro, com animação SVG da torre | [`painel/`](painel/) |
| Backend | Python 3.12, só biblioteca padrão (`http.server`) | [`painel/server.py`](painel/server.py) |
| Deploy | Docker Compose + Nginx + script de atualização com rollback | [`painel/hydromonitor`](painel/hydromonitor) |

### Destaques

- **Alertas por cor:** a água muda de azul para laranja e vermelho conforme o nível baixa.
- **Tolerância a falhas:** um ESP32 só é marcado como offline depois de 3 falhas seguidas. "Sem comunicação" nunca aparece como "reservatório vazio".
- **Supervisão da bomba do poço:** tempo de operação, número de partidas, alerta, limite, descanso e proteção automática.
- **Atualização segura:** `./hydromonitor atualizar` faz backup dos dados, constrói a imagem **antes** de parar o serviço, testa as APIs e **volta sozinho** para a versão anterior se algo falhar.
- **Dados fora da imagem:** os JSON ficam num volume, então atualizar o container não apaga conferências nem avisos.

---

## 🚀 Instalação do servidor (Docker + Nginx)

Requisitos: Linux com **Docker** (plugin `docker compose`), **Nginx** e **curl**.

```bash
# 1. Baixe o projeto
git clone https://github.com/IgorFreitasES/HydroMonitor.git
sudo mkdir -p /var/www/hydromonitor
sudo cp -a HydroMonitor/painel/. /var/www/hydromonitor/
cd /var/www/hydromonitor

# 2. Configure a sua instalação (estes arquivos não vão para o Git)
cp js/config.example.js js/config.js   # IPs dos ESP32 e nomes dos operadores
cp .env.example .env                   # IPs para os testes e origens liberadas no CORS
nano js/config.js
nano .env

# 3. Configure o Nginx (exemplo em docs/nginx-hydromonitor.conf)

# 4. Suba o backend
chmod +x hydromonitor
./hydromonitor atualizar
```

### Comandos do dia a dia

| Comando | O que faz |
|---|---|
| `./hydromonitor atualizar` | Backup + build + troca do container + testes (com rollback) |
| `./hydromonitor status` | Estado do Docker, do Nginx e teste das APIs e dos ESP32 |
| `./hydromonitor testar` | Testa backend, dashboard, APIs e alcance dos ESP32 |
| `./hydromonitor logs` | Acompanha os logs do container |
| `./hydromonitor reiniciar` / `parar` / `iniciar` | Controle do container |

### Configuração (`js/config.js`)

```js
window.HYDROMONITOR_CONFIG = Object.freeze({
  servidorBaseUrl: "",                          // vazio = mesmo servidor da página
  espSuperiorBaseUrl: "http://192.168.0.95",    // IP do ESP32 Superior
  espInferiorBaseUrl: "http://192.168.0.98",    // IP do ESP32 Inferior
  operadoresAutorizados: ["Operador 1", "Operador 2"],
  exibirCentralStatus: false,
  emitirAlertasInterface: false
});
```

O `server.py` lê a mesma lista `operadoresAutorizados`. Por isso **existe um único lugar** para cadastrar os operadores.

---

## 🧪 Rodar sem hardware (modo demonstração)

O repositório traz um **simulador dos dois ESP32**. Ele reproduz o enchimento e o esvaziamento dos reservatórios e liga e desliga as bombas por faixa de nível, como as boias reais.

```bash
cd painel

# Configuração apontando para o simulador
sed -e 's#http://192.168.0.95#http://127.0.0.1:9101#' \
    -e 's#http://192.168.0.98#http://127.0.0.1:9102#' \
    js/config.example.js > js/config.js

# Terminal 1: ESP32 simulados
python3 demo/simulador_esp32.py          # use --rapido para acelerar

# Terminal 2: servidor
HYDROMONITOR_PORT=8080 python3 server.py
```

Depois abra:
- Dashboard: <http://localhost:8080/>
- Painel de Operação: <http://localhost:8080/manutencao-reservatorio-inferior.html>

Não precisa instalar nada além do Python 3.10+.

---

## 🔗 API

### Servidor (`/api`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/health` | Verificação de saúde (usada pelo healthcheck do Docker) |
| `GET` | `/api/conferencia-operacional` | Última conferência e se ela foi feita hoje |
| `POST` | `/api/conferencia-operacional` | `{ "operador", "observacao" }` registra a conferência |
| `GET` | `/api/avisos-operacionais` | Avisos ativos |
| `POST` | `/api/avisos-operacionais` | `{ "operador", "mensagem" }` publica um aviso (até 120 caracteres) |
| `POST` | `/api/avisos-operacionais/encerrar` | `{ "id", "operador" }` marca um aviso como resolvido |

### ESP32

| Método | Rota | Dispositivo | Descrição |
|---|---|---|---|
| `GET` | `/dados` | Ambos | Leitura atual em JSON |
| `POST` | `/api/bomba/bloquear` | Inferior | Bloqueia o comando da bomba do poço |
| `POST` | `/api/bomba/liberar` | Inferior | Libera o comando da bomba do poço |

<details>
<summary>Exemplo de <code>/dados</code> do ESP32 Inferior</summary>

```json
{
  "nivel": 72.4,
  "volume": 21720,
  "leituraSensorValida": true,
  "falhaSensor": false,
  "bombaPocoArtesiano": true,
  "tempoBombaPocoArtesianoSegundos": 845,
  "tempoUltimoCicloSegundos": 1920,
  "comandoBombaLiberado": true,
  "bloqueioManual": false,
  "bloqueioAutomatico": false,
  "estadoSupervisaoBomba": "NORMAL",
  "numeroPartidasPeriodo": 3,
  "tempoRestanteParaAlerta": 2755,
  "tempoRestanteParaBloqueio": 4555,
  "tempoRestanteDescanso": 0,
  "protecaoAutomaticaHabilitada": true,
  "motivoBloqueio": ""
}
```
</details>

---

## 📁 Estrutura do repositório

```
HydroMonitor/
├── README.md
├── LICENSE
├── docs/
│   ├── img/                         # prints e GIFs usados neste README
│   └── nginx-hydromonitor.conf      # exemplo de site Nginx
├── firmware/
│   └── HydroMonitorESP32/
│       ├── HydroMonitorESP32.ino
│       └── secrets.example.h        # copie para secrets.h (Wi-Fi)
└── painel/
    ├── index.html                   # Dashboard
    ├── manutencao-reservatorio-inferior.html   # Painel de Operação
    ├── sobre.html
    ├── css/  js/  assets/  recursos/
    ├── js/config.example.js         # copie para config.js
    ├── server.py                    # backend (Python, sem dependências)
    ├── Dockerfile
    ├── docker-compose.yml
    ├── .env.example                 # copie para .env
    ├── hydromonitor                 # script de operação/atualização
    ├── dados/                       # só exemplos no Git; os dados reais ficam no servidor
    └── demo/simulador_esp32.py      # ESP32 simulados para testes
```

---

## 🔒 Segurança e privacidade

- **Ficam fora do Git:** credenciais Wi-Fi (`secrets.h`), IPs reais e operadores (`js/config.js`), variáveis (`.env`) e dados operacionais (`dados/*.json`). Veja o [`.gitignore`](.gitignore).
- O backend escuta só em `127.0.0.1`; o acesso externo passa pelo Nginx.
- O sistema foi feito para **rede local isolada**. Nesta versão, o Painel de Operação **não tem autenticação**: a identificação do operador serve para registro, não para controle de acesso. Não exponha o sistema à internet.

---

## 🗺️ Roadmap

- [ ] Publicar o firmware atual dos dois ESP32 (superior e inferior)
- [ ] Histórico de níveis e de funcionamento das bombas, com gráficos
- [ ] Autenticação no Painel de Operação
- [ ] Notificações (Telegram/e-mail) para níveis críticos
- [ ] Fotos da instalação e esquema elétrico

---

## 👤 Autor

**Igor Freitas**: desenvolvimento, eletrônica e infraestrutura de rede.

Distribuído sob a licença [MIT](LICENSE).
