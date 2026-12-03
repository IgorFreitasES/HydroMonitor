# Firmware ESP32

> ⚠️ **Versão legada (v1.0, um único ESP32).** O sistema em operação usa dois ESP32 (superior e inferior), com controle e supervisão da bomba do poço no ESP32 Inferior. O firmware atual dos dois será publicado nesta pasta (veja o Roadmap no README principal).

## Como compilar

1. Instale a [Arduino IDE](https://www.arduino.cc/en/software) com o suporte a ESP32, ou use o PlatformIO.
2. Instale a biblioteca **ArduinoJson**.
3. Copie `secrets.example.h` para `secrets.h` e preencha o nome e a senha da rede Wi-Fi.
   O `secrets.h` está no `.gitignore` e não vai para o GitHub.
4. Ajuste a calibração no `.ino` (`DISTANCIA_CHEIO`, `DISTANCIA_VAZIO`, `CAPACIDADE_RESERVATORIO`) e os pinos do sensor (`PINO_TRIGGER`, `PINO_ECHO`).
5. Grave no ESP32 e confira o IP no monitor serial (115200 baud).

## Rotas HTTP (v1)

| Rota | Descrição |
|---|---|
| `GET /dados` | Nível, volume e estado |
| `GET /diagnostico` | Wi-Fi, sinal e versão |
| `GET/POST /calibracao` | Leitura e ajuste da calibração |
| `GET /distancia` | Distância bruta do sensor |
| `GET /wifi` | Rede Wi-Fi atual |
