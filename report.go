package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// discordWebhookURL can be injected at build time via:
// -ldflags "-X main.discordWebhookURL=https://discord.com/api/webhooks/..."
// During development, it is loaded from the .env file (CAB_DISCORD_WEBHOOK) or OS environment.
var discordWebhookURL = ""

type ErrorReportRequest struct {
	Source       string `json:"source"`       // "Downloader", "Video Maker", "Geral"
	UserMessage  string `json:"userMessage"`  // Optional note typed by the user
	ErrorMessage string `json:"errorMessage"` // Technical error message
	Context      string `json:"context"`      // Extra context (URL, format, photo count, etc.)
}

type discordEmbedField struct {
	Name   string `json:"name"`
	Value  string `json:"value"`
	Inline bool   `json:"inline"`
}

type discordEmbed struct {
	Title       string              `json:"title"`
	Description string              `json:"description,omitempty"`
	Color       int                 `json:"color"`
	Fields      []discordEmbedField `json:"fields"`
	Timestamp   string              `json:"timestamp"`
}

type discordWebhookPayload struct {
	Username string         `json:"username"`
	Embeds   []discordEmbed `json:"embeds"`
}

func readEnvFileValue(filePath, key string) string {
	data, err := os.ReadFile(filePath)
	if err != nil {
		return ""
	}
	for _, rawLine := range strings.Split(string(data), "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		if strings.TrimSpace(k) == key {
			val := strings.TrimSpace(v)
			val = strings.Trim(val, `"'`)
			return val
		}
	}
	return ""
}

func resolveWebhookURL() string {
	if env := strings.TrimSpace(os.Getenv("CAB_DISCORD_WEBHOOK")); env != "" {
		return env
	}
	if val := readEnvFileValue(".env", "CAB_DISCORD_WEBHOOK"); val != "" {
		return val
	}
	if exePath, err := os.Executable(); err == nil {
		if val := readEnvFileValue(filepath.Join(filepath.Dir(exePath), ".env"), "CAB_DISCORD_WEBHOOK"); val != "" {
			return val
		}
	}
	return strings.TrimSpace(discordWebhookURL)
}

func truncateForDiscord(s string, max int) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return "—"
	}
	if len(s) <= max {
		return s
	}
	return s[:max-3] + "..."
}

// ReportError sends a structured error report to the configured Discord Webhook.
func (a *App) ReportError(req ErrorReportRequest) error {
	webhookURL := resolveWebhookURL()
	if webhookURL == "" {
		return errors.New("webhook do Discord ainda não foi configurado")
	}

	source := strings.TrimSpace(req.Source)
	if source == "" {
		source = "Geral"
	}

	engine := a.GetEngineStatus()
	ytDlpStatus := "Não encontrado"
	if engine.YtDlpPath != "" {
		ytDlpStatus = "OK"
	}
	ffmpegStatus := "Não encontrado"
	if engine.FfmpegPath != "" {
		ffmpegStatus = "OK"
	}

	fields := []discordEmbedField{
		{
			Name:   "Área",
			Value:  source,
			Inline: true,
		},
		{
			Name:   "Sistema",
			Value:  fmt.Sprintf("%s/%s", runtime.GOOS, runtime.GOARCH),
			Inline: true,
		},
		{
			Name:   "Motores",
			Value:  fmt.Sprintf("yt-dlp: %s | ffmpeg: %s", ytDlpStatus, ffmpegStatus),
			Inline: true,
		},
	}

	if msg := strings.TrimSpace(req.UserMessage); msg != "" {
		fields = append(fields, discordEmbedField{
			Name:   "O que o usuário contou",
			Value:  truncateForDiscord(msg, 1000),
			Inline: false,
		})
	}

	if ctx := strings.TrimSpace(req.Context); ctx != "" {
		fields = append(fields, discordEmbedField{
			Name:   "Contexto",
			Value:  truncateForDiscord(ctx, 1000),
			Inline: false,
		})
	}

	fields = append(fields, discordEmbedField{
		Name:   "Erro técnico",
		Value:  "```\n" + truncateForDiscord(req.ErrorMessage, 950) + "\n```",
		Inline: false,
	})

	payload := discordWebhookPayload{
		Username: "C.A.B. App",
		Embeds: []discordEmbed{
			{
				Title:     "Novo erro reportado — C.A.B. App",
				Color:     0xe11d48,
				Fields:    fields,
				Timestamp: time.Now().UTC().Format(time.RFC3339),
			},
		},
	}

	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("erro ao montar relatório: %w", err)
	}

	client := &http.Client{Timeout: 10 * time.Second}
	httpReq, err := http.NewRequest(http.MethodPost, webhookURL, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("erro ao criar requisição: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		return fmt.Errorf("não foi possível enviar o erro (verifique sua internet): %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("o Discord recusou o envio (status %d)", resp.StatusCode)
	}
	return nil
}

// SaveErrorReportToDesktop saves a readable .txt diagnostic file to the user's Desktop as an offline fallback.
func (a *App) SaveErrorReportToDesktop(req ErrorReportRequest) (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	desktop := filepath.Join(home, "Desktop")
	_ = os.MkdirAll(desktop, 0755)
	filePath := filepath.Join(desktop, fmt.Sprintf("CAB-App-erro-%s.txt", time.Now().Format("20060102-150405")))

	engine := a.GetEngineStatus()
	content := fmt.Sprintf(
		"C.A.B. App - Relatório de Erro\n"+
			"Data: %s\n"+
			"Área: %s\n"+
			"Sistema: %s/%s\n"+
			"yt-dlp: %s\n"+
			"ffmpeg: %s\n\n"+
			"Mensagem do usuário:\n%s\n\n"+
			"Contexto:\n%s\n\n"+
			"Erro técnico:\n%s\n",
		time.Now().Format("02/01/2006 15:04:05"),
		req.Source,
		runtime.GOOS,
		runtime.GOARCH,
		engine.YtDlpPath,
		engine.FfmpegPath,
		req.UserMessage,
		req.Context,
		req.ErrorMessage,
	)

	if err := os.WriteFile(filePath, []byte(content), 0644); err != nil {
		return "", err
	}
	return filePath, nil
}
