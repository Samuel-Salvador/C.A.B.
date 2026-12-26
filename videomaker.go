package main

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type VideoMakerRequest struct {
	Images           []string `json:"images"`
	DurationPerImage float64  `json:"durationPerImage"`
	AspectRatio      string   `json:"aspectRatio"` // "16:9" (Projetor), "9:16" (Reels/TikTok)
	AudioPath        string   `json:"audioPath"`
	LoopAudio        bool     `json:"loopAudio"`
	OutputDir        string   `json:"outputDir"`
	FileName         string   `json:"fileName"`
}

type VideoMakerProgress struct {
	Status   string  `json:"status"` // "preparing", "rendering", "muxing", "completed", "cancelled", "error"
	Percent  float64 `json:"percent"`
	Detail   string  `json:"detail"`
	FilePath string  `json:"filePath"`
	Error    string  `json:"error"`
}

// SelectImages opens a native multi-file dialog for supported image formats.
func (a *App) SelectImages() ([]string, error) {
	files, err := runtime.OpenMultipleFilesDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Selecione as fotos para o vídeo",
		Filters: []runtime.FileFilter{
			{
				DisplayName: "Imagens (*.jpg, *.jpeg, *.png, *.webp, *.bmp)",
				Pattern:     "*.jpg;*.jpeg;*.png;*.webp;*.bmp",
			},
		},
	})
	if err != nil {
		return nil, err
	}
	if files == nil {
		return []string{}, nil
	}
	return files, nil
}

// SelectAudioFile opens a native file dialog to pick an optional background audio track.
func (a *App) SelectAudioFile() (string, error) {
	file, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Selecione a música de fundo (opcional)",
		Filters: []runtime.FileFilter{
			{
				DisplayName: "Áudio (*.mp3, *.wav, *.m4a)",
				Pattern:     "*.mp3;*.wav;*.m4a",
			},
		},
	})
	if err != nil {
		return "", err
	}
	return file, nil
}

// GetImageThumbnail returns a lightweight base64 JPEG data URL for UI previews.
func (a *App) GetImageThumbnail(imagePath string) (string, error) {
	imagePath = strings.TrimSpace(imagePath)
	if imagePath == "" {
		return "", errors.New("caminho de imagem vazio")
	}

	if _, err := os.Stat(imagePath); err != nil {
		return "", err
	}

	// Prefer FFmpeg to create a fast, small JPEG thumbnail for any format (JPG/PNG/WEBP/BMP).
	ffmpeg := findBinary("ffmpeg.exe")
	if ffmpeg != "" {
		tmpFile, err := os.CreateTemp("", "cab-app-thumb-*.jpg")
		if err == nil {
			tmpPath := tmpFile.Name()
			tmpFile.Close()
			defer os.Remove(tmpPath)

			cmd := exec.Command(
				ffmpeg,
				"-y",
				"-loglevel", "error",
				"-i", imagePath,
				"-vf", "scale=320:-2",
				"-q:v", "6",
				"-frames:v", "1",
				tmpPath,
			)
			cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
			if err := cmd.Run(); err == nil {
				if data, err := os.ReadFile(tmpPath); err == nil && len(data) > 0 {
					return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(data), nil
				}
			}
		}
	}

	// Fallback: return original bytes if reasonably small (<= 5 MB).
	info, err := os.Stat(imagePath)
	if err != nil {
		return "", err
	}
	if info.Size() > 5*1024*1024 {
		return "", errors.New("imagem grande demais para prévia sem FFmpeg")
	}
	data, err := os.ReadFile(imagePath)
	if err != nil {
		return "", err
	}
	mime := "image/jpeg"
	switch strings.ToLower(filepath.Ext(imagePath)) {
	case ".png":
		mime = "image/png"
	case ".webp":
		mime = "image/webp"
	case ".bmp":
		mime = "image/bmp"
	}
	return fmt.Sprintf("data:%s;base64,%s", mime, base64.StdEncoding.EncodeToString(data)), nil
}

func (a *App) emitVideoMakerProgress(p VideoMakerProgress) {
	if a.ctx == nil {
		return
	}
	runtime.EventsEmit(a.ctx, "videomaker:progress", p)
}

func resolveDimensions(aspectRatio string) (int, int) {
	if aspectRatio == "9:16" {
		return 1080, 1920
	}
	return 1920, 1080 // "16:9" (Projetor) default 1080p
}

var invalidFileNameChars = regexp.MustCompile(`[<>:"/\\|?*\x00-\x1f]`)

func sanitizeOutputFileName(name string) string {
	name = strings.TrimSpace(name)
	name = invalidFileNameChars.ReplaceAllString(name, "_")
	name = strings.Trim(name, ". ")
	if name == "" {
		name = "cab-app-video-" + time.Now().Format("20060102-150405")
	}
	if !strings.HasSuffix(strings.ToLower(name), ".mp4") {
		name += ".mp4"
	}
	return name
}

// CancelVideoRender cancels any currently running Video Maker render.
func (a *App) CancelVideoRender() {
	a.vmMu.Lock()
	cancel := a.vmCancel
	a.vmMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

// RenderVideo renders the ordered list of images into an MP4 video asynchronously.
func (a *App) RenderVideo(req VideoMakerRequest) error {
	if len(req.Images) == 0 {
		return errors.New("adicione pelo menos uma foto para criar o vídeo")
	}

	a.vmMu.Lock()
	if a.vmCancel != nil {
		a.vmMu.Unlock()
		return errors.New("já existe uma renderização em andamento")
	}
	ctx, cancel := context.WithCancel(context.Background())
	a.vmCancel = cancel
	a.vmMu.Unlock()

	go func() {
		defer func() {
			a.vmMu.Lock()
			a.vmCancel = nil
			a.vmMu.Unlock()
		}()

		a.runVideoRender(ctx, req)
	}()

	return nil
}

func (a *App) runVideoRender(ctx context.Context, req VideoMakerRequest) {
	a.emitVideoMakerProgress(VideoMakerProgress{
		Status:  "preparing",
		Percent: 2,
		Detail:  "Preparando motor FFmpeg...",
	})

	status, err := a.EnsureEngine()
	if err != nil || status.FfmpegPath == "" {
		a.emitVideoMakerProgress(VideoMakerProgress{
			Status: "error",
			Error:  "Não foi possível configurar o FFmpeg para renderizar o vídeo.",
			Detail: "Erro ao preparar FFmpeg.",
		})
		return
	}

	duration := req.DurationPerImage
	if duration <= 0 {
		duration = 3.0
	}
	if duration < 0.5 {
		duration = 0.5
	}
	if duration > 60 {
		duration = 60
	}

	outputDir := strings.TrimSpace(req.OutputDir)
	if outputDir == "" {
		outputDir = getDefaultDownloadDir()
	}
	if err := os.MkdirAll(outputDir, 0755); err != nil {
		a.emitVideoMakerProgress(VideoMakerProgress{
			Status: "error",
			Error:  fmt.Sprintf("Não foi possível criar a pasta de saída: %v", err),
		})
		return
	}

	fileName := sanitizeOutputFileName(req.FileName)
	outputPath := filepath.Join(outputDir, fileName)

	tmpDir, err := os.MkdirTemp("", "cab-app-vm-*")
	if err != nil {
		a.emitVideoMakerProgress(VideoMakerProgress{
			Status: "error",
			Error:  fmt.Sprintf("Erro ao criar pasta temporária: %v", err),
		})
		return
	}
	defer os.RemoveAll(tmpDir)

	width, height := resolveDimensions(req.AspectRatio)
	const fps = 30

	totalImages := len(req.Images)
	segPaths := make([]string, 0, totalImages)

	for i, imgPath := range req.Images {
		if ctx.Err() != nil {
			a.emitVideoMakerProgress(VideoMakerProgress{
				Status:  "cancelled",
				Percent: 0,
				Detail:  "Renderização cancelada.",
			})
			return
		}

		pct := 5.0 + (float64(i)/float64(totalImages))*78.0
		a.emitVideoMakerProgress(VideoMakerProgress{
			Status:  "rendering",
			Percent: pct,
			Detail:  fmt.Sprintf("Processando foto %d de %d...", i+1, totalImages),
		})

		segPath := filepath.Join(tmpDir, fmt.Sprintf("seg_%04d.mp4", i))
		filter := fmt.Sprintf(
			"[0:v]split=2[bg][fg];"+
				"[bg]scale=%d:%d:force_original_aspect_ratio=increase,crop=%d:%d,boxblur=20:5,setsar=1[bg2];"+
				"[fg]scale=%d:%d:force_original_aspect_ratio=decrease,setsar=1[fg2];"+
				"[bg2][fg2]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[v]",
			width, height, width, height, width, height,
		)

		args := []string{
			"-y",
			"-loglevel", "error",
			"-loop", "1",
			"-t", fmt.Sprintf("%.3f", duration),
			"-i", imgPath,
			"-filter_complex", filter,
			"-map", "[v]",
			"-c:v", "libx264",
			"-preset", "fast",
			"-crf", "20",
			"-pix_fmt", "yuv420p",
			"-r", fmt.Sprintf("%d", fps),
			"-an",
			segPath,
		}

		cmd := exec.CommandContext(ctx, status.FfmpegPath, args...)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
		out, err := cmd.CombinedOutput()
		if ctx.Err() != nil {
			a.emitVideoMakerProgress(VideoMakerProgress{
				Status:  "cancelled",
				Percent: 0,
				Detail:  "Renderização cancelada.",
			})
			return
		}
		if err != nil {
			msg := strings.TrimSpace(string(out))
			if msg == "" {
				msg = err.Error()
			}
			a.emitVideoMakerProgress(VideoMakerProgress{
				Status: "error",
				Error:  fmt.Sprintf("Erro ao processar a foto %d (%s): %s", i+1, filepath.Base(imgPath), msg),
				Detail: "Falha ao processar foto.",
			})
			return
		}

		segPaths = append(segPaths, segPath)
	}

	if ctx.Err() != nil {
		a.emitVideoMakerProgress(VideoMakerProgress{
			Status:  "cancelled",
			Percent: 0,
			Detail:  "Renderização cancelada.",
		})
		return
	}

	a.emitVideoMakerProgress(VideoMakerProgress{
		Status:  "muxing",
		Percent: 86,
		Detail:  "Juntando cenas e finalizando o vídeo...",
	})

	concatFile := filepath.Join(tmpDir, "concat.txt")
	var sb strings.Builder
	for _, p := range segPaths {
		escaped := strings.ReplaceAll(filepath.ToSlash(p), "'", "'\\''")
		sb.WriteString(fmt.Sprintf("file '%s'\n", escaped))
	}
	if err := os.WriteFile(concatFile, []byte(sb.String()), 0644); err != nil {
		a.emitVideoMakerProgress(VideoMakerProgress{
			Status: "error",
			Error:  fmt.Sprintf("Erro ao criar lista de concatenação: %v", err),
		})
		return
	}

	audioPath := strings.TrimSpace(req.AudioPath)
	hasAudio := false
	if audioPath != "" {
		if info, err := os.Stat(audioPath); err == nil && !info.IsDir() {
			hasAudio = true
		}
	}

	totalDur := float64(totalImages) * duration
	var finalArgs []string
	if hasAudio {
		a.emitVideoMakerProgress(VideoMakerProgress{
			Status:  "muxing",
			Percent: 90,
			Detail:  "Aplicando áudio de fundo e fade-out...",
		})

		fadeDur := math.Min(2.0, totalDur)
		fadeStart := math.Max(0, totalDur-fadeDur)

		finalArgs = append(finalArgs,
			"-y",
			"-loglevel", "error",
			"-f", "concat",
			"-safe", "0",
			"-i", concatFile,
		)
		if req.LoopAudio {
			finalArgs = append(finalArgs, "-stream_loop", "-1")
		}
		finalArgs = append(finalArgs,
			"-i", audioPath,
			"-map", "0:v:0",
			"-map", "1:a:0",
			"-c:v", "copy",
			"-af", fmt.Sprintf("apad=whole_dur=%.3f,afade=t=out:st=%.3f:d=%.3f", totalDur, fadeStart, fadeDur),
			"-c:a", "aac",
			"-b:a", "192k",
			"-t", fmt.Sprintf("%.3f", totalDur),
			"-movflags", "+faststart",
			outputPath,
		)
	} else {
		finalArgs = []string{
			"-y",
			"-loglevel", "error",
			"-f", "concat",
			"-safe", "0",
			"-i", concatFile,
			"-c", "copy",
			"-movflags", "+faststart",
			outputPath,
		}
	}

	cmd := exec.CommandContext(ctx, status.FfmpegPath, finalArgs...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	out, err := cmd.CombinedOutput()
	if ctx.Err() != nil {
		_ = os.Remove(outputPath)
		a.emitVideoMakerProgress(VideoMakerProgress{
			Status:  "cancelled",
			Percent: 0,
			Detail:  "Renderização cancelada.",
		})
		return
	}
	if err != nil {
		msg := strings.TrimSpace(string(out))
		if msg == "" {
			msg = err.Error()
		}
		a.emitVideoMakerProgress(VideoMakerProgress{
			Status: "error",
			Error:  fmt.Sprintf("Erro ao finalizar o vídeo: %s", msg),
			Detail: "Falha ao finalizar o vídeo.",
		})
		return
	}

	a.emitVideoMakerProgress(VideoMakerProgress{
		Status:   "completed",
		Percent:  100,
		Detail:   "Vídeo criado com sucesso!",
		FilePath: outputPath,
	})
}
