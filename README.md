<div align="center">
  <img src="frontend/src/assets/images/cab-header-logo-crop.png" alt="C.A.B. App" width="380" />

  <h3>Downloader de mídia do YouTube + Criador de vídeos a partir de fotos</h3>

  <p>
    <img src="https://img.shields.io/badge/Go-1.25+-00ADD8?style=for-the-badge&logo=go&logoColor=white" alt="Go" />
    <img src="https://img.shields.io/badge/Wails-v2.17-DF0000?style=for-the-badge&logo=wails&logoColor=white" alt="Wails" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React" />
    <img src="https://img.shields.io/badge/TypeScript-5.6-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Platform-Windows-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="Windows" />
  </p>
</div>

---

## Sobre o Projeto

O **C.A.B. App** é uma aplicação desktop leve e intuitiva para Windows, construída com **Wails v2 (Go + React/TypeScript)**. Ele reúne duas ferramentas em uma interface dark moderna, sem necessidade de configurações técnicas ou instalação manual de dependências:

1. **Downloader** — baixe vídeos e músicas do YouTube em **MP4** ou **MP3** com fila simultânea.
2. **Video Maker** — transforme um conjunto de fotos em um vídeo **MP4 1080p** com fundo desfocado e trilha sonora opcional.

---

## Funcionalidades

### Downloader (YouTube)
- Pré-visualização automática de metadados (título, canal, miniatura e duração) ao colar a URL.
- Formatos **MP4** (`Melhor`, `1080p`, `720p`, `480p`) e **MP3** (`Alta` / `Padrão`).
- Fila de downloads com até **3 downloads simultâneos**, progresso em tempo real, velocidade, ETA e ações de cancelar, tentar novamente ou limpar concluídos.
- **Auto-atualização *fail-proof* do `yt-dlp`:** se uma busca ou download falhar, o app tenta atualizar automaticamente o `yt-dlp` e refaz a tentativa antes de exibir qualquer erro.

### Video Maker (Fotos → Vídeo)
- Seleção múltipla nativa de imagens (**JPG/JPEG, PNG, WEBP e BMP**) com remoção automática de duplicatas.
- Grade de miniaturas com **arrastar e soltar** (e setas) para reordenar, duplicar, remover ou limpar a lista.
- Dois formatos em **1080p (30 FPS)**:
  - **`16:9` — Projetor** (`1920×1080`)
  - **`9:16` — Reels/TikTok** (`1080×1920`)
- Fotos de proporções diferentes são centralizadas sobre um **fundo desfocado**, sem barras pretas e sem cortes.
- Duração por foto configurável (em segundos, com botões `-` / `+`).
- **Áudio de fundo opcional** (`MP3`, `WAV`, `M4A`) com fade-out automático nos últimos 2 segundos e opção de **repetir em loop** caso a música seja menor que o vídeo.
- Barra de progresso integrada, botão **Cancelar** e atalho **Mostrar na pasta** ao finalizar.

### Experiência e Suporte
- **Zero setup para quem usa:** `yt-dlp.exe`, `ffmpeg.exe` e `ffprobe.exe` são baixados automaticamente na primeira execução.
- **Barra de título personalizada** (`Frameless: true`) seguindo o tema dark/glassmorphism da aplicação.
- **Reporte de erro em 1 clique:** modal amigável que envia diagnóstico automático (área, contexto, erro técnico e ambiente) para um **Discord Webhook** — sem exigir conta no Discord para o usuário final — e inclui opção de salvar um `.txt` na Área de Trabalho caso esteja offline.

---

## Pastas Criadas no Windows

| Pasta | Finalidade |
| :--- | :--- |
| `%LOCALAPPDATA%\cab-app\bin` | Motores `yt-dlp.exe`, `ffmpeg.exe` e `ffprobe.exe` (baixados automaticamente) |
| `%USERPROFILE%\Downloads\C.A.B. App` | Pasta padrão para vídeos e músicas baixados ou renderizados (pode ser alterada no app) |

---

## Estrutura do Projeto

```text
.
├── app.go                 # Backend Go: fila de downloads, yt-dlp, FFmpeg e auto-update
├── videomaker.go          # Backend Go: thumbnails, seleção de arquivos e renderização MP4
├── report.go              # Backend Go: envio de erros via Discord Webhook e fallback .txt
├── main.go                # Configuração da janela Wails (frameless, dimensões, título)
├── wails.json             # Metadados e scripts do Wails
├── .env.example           # Modelo de variáveis de ambiente
├── build/
│   ├── appicon.png        # Ícone mestre (1024×1024 transparente)
│   └── windows/icon.ico   # Ícone multi-resolução do executável Windows
└── frontend/
    ├── index.html
    └── src/
        ├── App.tsx                    # Navegação em abas e tela do Downloader
        ├── style.css                  # Tema dark, scrollbar e estilos globais
        ├── assets/images/             # Logo horizontal e ícone do vinil/DJ
        └── components/
            ├── TitleBar.tsx           # Barra de título personalizada
            ├── VideoMaker.tsx         # Aba Video Maker
            └── ErrorReportModal.tsx   # Modal de reporte de erros
```

---

## Como Rodar Localmente

### Pré-requisitos
- **Go** `1.25+`
- **Node.js** e **npm**
- **Wails CLI v2**:
  ```powershell
  go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.0
  ```
- **WebView2 Runtime** (já presente no Windows 10/11)

### 1. Configurar o ambiente
Copie `.env.example` para `.env` e preencha a URL do seu Webhook do Discord (opcional, apenas para habilitar o envio de erros):

```powershell
Copy-Item .env.example .env
```

```env
CAB_DISCORD_WEBHOOK=https://discord.com/api/webhooks/...
```

> **Dica:** para receber os erros de forma privada, crie um servidor privado no Discord apenas com você, crie um canal (ex.: `#cab-app-erros`) e gere um Webhook nele.

### 2. Instalar dependências do frontend
```powershell
cd frontend
npm install
cd ..
```

### 3. Executar em modo de desenvolvimento
```powershell
wails dev
```

---

## Gerando o Executável de Produção

Para gerar um `.exe` standalone com o Webhook já embutido (sem precisar enviar o arquivo `.env` junto com o aplicativo):

```powershell
$url = (Get-Content .env | Where-Object { $_ -like "CAB_DISCORD_WEBHOOK=*" }) -replace "^CAB_DISCORD_WEBHOOK=",""
wails build -ldflags "-X main.discordWebhookURL=$url"
```

O executável será gerado em `build/bin/CAB-App.exe`.

> Caso queira gerar sem Webhook embutido, basta rodar `wails build`.

---

## Licença

Projeto desenvolvido para uso pessoal/familiar. Sinta-se à vontade para estudar, adaptar e usar.
