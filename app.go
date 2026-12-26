package main

import (
	"archive/zip"
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const maxConcurrentDownloads = 3

type App struct {
	ctx             context.Context
	mu              sync.Mutex
	engineMu        sync.Mutex
	vmMu            sync.Mutex
	vmCancel        context.CancelFunc
	lastYtDlpUpdate time.Time
	queue           []*QueueItem
	cancels         map[string]context.CancelFunc
	workerSem       chan struct{}
	idCounter       int64
}

type VideoInfo struct {
	ID             string  `json:"id"`
	Title          string  `json:"title"`
	Uploader       string  `json:"uploader"`
	Duration       float64 `json:"duration"`
	DurationString string  `json:"durationString"`
	Thumbnail      string  `json:"thumbnail"`
	ViewCount      int64   `json:"viewCount"`
	WebpageURL     string  `json:"webpageUrl"`
}

type EnqueueRequest struct {
	URL            string `json:"url"`
	Format         string `json:"format"`         // "mp4" or "mp3"
	Quality        string `json:"quality"`        // "best", "1080", "720", "480" for mp4; "0", "5" for mp3
	QualityLabel   string `json:"qualityLabel"`   // Human-readable quality label
	OutputDir      string `json:"outputDir"`      // Destination folder (empty = current user's Downloads folder)
	Title          string `json:"title"`          // Optional pre-fetched title
	Uploader       string `json:"uploader"`       // Optional pre-fetched uploader
	Thumbnail      string `json:"thumbnail"`      // Optional pre-fetched thumbnail
	DurationString string `json:"durationString"` // Optional pre-fetched duration
}

type QueueItem struct {
	ID             string  `json:"id"`
	URL            string  `json:"url"`
	Title          string  `json:"title"`
	Uploader       string  `json:"uploader"`
	Thumbnail      string  `json:"thumbnail"`
	DurationString string  `json:"durationString"`
	Format         string  `json:"format"`
	Quality        string  `json:"quality"`
	QualityLabel   string  `json:"qualityLabel"`
	OutputDir      string  `json:"outputDir"`
	Status         string  `json:"status"`  // "queued", "fetching", "downloading", "converting", "completed", "error", "cancelled"
	Percent        float64 `json:"percent"` // 0..100
	Speed          string  `json:"speed"`
	ETA            string  `json:"eta"`
	Detail         string  `json:"detail"`
	FilePath       string  `json:"filePath"`
	ErrorMessage   string  `json:"errorMessage"`
	CreatedAt      string  `json:"createdAt"`
}

type EngineStatus struct {
	Ready              bool   `json:"ready"`
	YtDlpPath          string `json:"ytDlpPath"`
	FfmpegPath         string `json:"ffmpegPath"`
	UserHomeDir        string `json:"userHomeDir"`
	DefaultDownloadDir string `json:"defaultDownloadDir"`
}

func NewApp() *App {
	return &App{
		queue:     make([]*QueueItem, 0),
		cancels:   make(map[string]context.CancelFunc),
		workerSem: make(chan struct{}, maxConcurrentDownloads),
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

// getAppBinDir resolves the current user's AppData/Local directory dynamically.
func getAppBinDir() string {
	localAppData, err := os.UserCacheDir()
	if err != nil || localAppData == "" {
		home, _ := os.UserHomeDir()
		localAppData = filepath.Join(home, "AppData", "Local")
	}
	dir := filepath.Join(localAppData, "cab-app", "bin")
	_ = os.MkdirAll(dir, 0755)
	return dir
}

// getDefaultDownloadDir dynamically resolves the current OS user's Downloads\C.A.B App directory.
func getDefaultDownloadDir() string {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return "."
	}
	downloadsDir := filepath.Join(home, "Downloads", "C.A.B. App")
	_ = os.MkdirAll(downloadsDir, 0755)
	return downloadsDir
}

func findBinary(name string) string {
	binDir := getAppBinDir()
	candidate := filepath.Join(binDir, name)
	if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
		return candidate
	}
	if exePath, err := os.Executable(); err == nil {
		localCandidate := filepath.Join(filepath.Dir(exePath), name)
		if info, err := os.Stat(localCandidate); err == nil && !info.IsDir() {
			return localCandidate
		}
	}
	if p, err := exec.LookPath(name); err == nil {
		return p
	}
	return ""
}

func hasNodeRuntime() bool {
	_, err := exec.LookPath("node")
	return err == nil
}

// GetEngineStatus returns paths for yt-dlp, ffmpeg, and the current user's dynamic Downloads directory.
func (a *App) GetEngineStatus() EngineStatus {
	ytDlp := findBinary("yt-dlp.exe")
	ffmpeg := findBinary("ffmpeg.exe")
	home, _ := os.UserHomeDir()
	return EngineStatus{
		Ready:              ytDlp != "" && ffmpeg != "",
		YtDlpPath:          ytDlp,
		FfmpegPath:         ffmpeg,
		UserHomeDir:        home,
		DefaultDownloadDir: getDefaultDownloadDir(),
	}
}

// EnsureEngine automatically downloads yt-dlp.exe and ffmpeg.exe into the user's local AppData if missing on another PC.
func (a *App) EnsureEngine() (EngineStatus, error) {
	a.engineMu.Lock()
	defer a.engineMu.Unlock()

	status := a.GetEngineStatus()
	binDir := getAppBinDir()

	if status.YtDlpPath == "" {
		target := filepath.Join(binDir, "yt-dlp.exe")
		resp, err := http.Get("https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe")
		if err != nil {
			return status, fmt.Errorf("falha ao baixar yt-dlp: %w", err)
		}
		defer resp.Body.Close()
		out, err := os.Create(target)
		if err != nil {
			return status, fmt.Errorf("falha ao salvar yt-dlp: %w", err)
		}
		_, err = io.Copy(out, resp.Body)
		out.Close()
		if err != nil {
			return status, fmt.Errorf("erro na escrita do yt-dlp: %w", err)
		}
	}

	status = a.GetEngineStatus()
	if status.FfmpegPath == "" {
		if err := downloadFfmpegToDir(binDir); err != nil {
			return status, fmt.Errorf("falha ao configurar ffmpeg: %w", err)
		}
	}

	return a.GetEngineStatus(), nil
}

func downloadFfmpegToDir(binDir string) error {
	zipURL := "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"
	resp, err := http.Get(zipURL)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	tmpZip, err := os.CreateTemp("", "cab-app-ffmpeg-*.zip")
	if err != nil {
		return err
	}
	tmpZipPath := tmpZip.Name()
	defer os.Remove(tmpZipPath)

	if _, err := io.Copy(tmpZip, resp.Body); err != nil {
		tmpZip.Close()
		return err
	}
	tmpZip.Close()

	zr, err := zip.OpenReader(tmpZipPath)
	if err != nil {
		return err
	}
	defer zr.Close()

	for _, f := range zr.File {
		base := strings.ToLower(filepath.Base(f.Name))
		if base == "ffmpeg.exe" || base == "ffprobe.exe" {
			rc, err := f.Open()
			if err != nil {
				return err
			}
			dstPath := filepath.Join(binDir, base)
			out, err := os.Create(dstPath)
			if err != nil {
				rc.Close()
				return err
			}
			_, err = io.Copy(out, rc)
			out.Close()
			rc.Close()
			if err != nil {
				return err
			}
		}
	}
	return nil
}

// SelectOutputDirectory opens a native folder picker dialog starting at the user's current directory.
func (a *App) SelectOutputDirectory(currentDir string) (string, error) {
	if currentDir == "" {
		currentDir = getDefaultDownloadDir()
	}
	selected, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		DefaultDirectory: currentDir,
		Title:            "Selecione a pasta para salvar seus downloads",
	})
	if err != nil {
		return "", err
	}
	if selected == "" {
		return currentDir, nil
	}
	return selected, nil
}

// OpenFolder opens Windows Explorer pointing to the downloaded file or the folder where .mp3/.mp4 files are saved.
func (a *App) OpenFolder(targetPath string) error {
	targetPath = strings.TrimSpace(targetPath)
	if targetPath == "" {
		targetPath = getDefaultDownloadDir()
	}
	targetPath = filepath.Clean(targetPath)

	info, err := os.Stat(targetPath)
	if err == nil && !info.IsDir() {
		cmd := exec.Command("explorer.exe")
		cmd.SysProcAttr = &syscall.SysProcAttr{
			CmdLine: fmt.Sprintf(`explorer.exe /select,"%s"`, targetPath),
		}
		return cmd.Start()
	}

	_ = os.MkdirAll(targetPath, 0755)
	cmd := exec.Command("explorer.exe", targetPath)
	return cmd.Start()
}

// updateYtDlp downloads the latest yt-dlp binary (or runs yt-dlp -U) with a 2-minute cooldown.
func (a *App) updateYtDlp() (bool, error) {
	a.engineMu.Lock()
	defer a.engineMu.Unlock()

	// Avoid repeated update attempts within 2 minutes (e.g., if the user is offline).
	if !a.lastYtDlpUpdate.IsZero() && time.Since(a.lastYtDlpUpdate) < 2*time.Minute {
		return false, nil
	}
	a.lastYtDlpUpdate = time.Now()

	status := a.GetEngineStatus()
	binDir := getAppBinDir()
	target := status.YtDlpPath
	if target == "" {
		target = filepath.Join(binDir, "yt-dlp.exe")
	} else {
		// Try built-in self-update first.
		cmd := exec.Command(target, "-U")
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
		if err := cmd.Run(); err == nil {
			return true, nil
		}
	}

	// Fallback: download the latest binary to a temp file and replace.
	tmpTarget := target + ".new"
	client := &http.Client{Timeout: 60 * time.Second}
	resp, err := client.Get("https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe")
	if err != nil {
		return false, fmt.Errorf("falha ao baixar atualização do yt-dlp: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return false, fmt.Errorf("falha ao atualizar yt-dlp (status %d)", resp.StatusCode)
	}

	out, err := os.Create(tmpTarget)
	if err != nil {
		return false, err
	}
	_, err = io.Copy(out, resp.Body)
	out.Close()
	if err != nil {
		_ = os.Remove(tmpTarget)
		return false, err
	}

	if err := os.Rename(tmpTarget, target); err != nil {
		_ = os.Remove(tmpTarget)
		return false, err
	}
	return true, nil
}

// FetchVideoInfo retrieves metadata for a YouTube URL without downloading the media.
func (a *App) FetchVideoInfo(url string) (*VideoInfo, error) {
	url = strings.TrimSpace(url)
	if url == "" {
		return nil, errors.New("informe uma URL válida do YouTube")
	}

	info, err := a.fetchVideoInfoOnce(url)
	if err != nil {
		// Fail-proof: try updating yt-dlp once and retry fetching metadata.
		if updated, _ := a.updateYtDlp(); updated {
			if retryInfo, retryErr := a.fetchVideoInfoOnce(url); retryErr == nil {
				return retryInfo, nil
			}
		}
		return nil, err
	}
	return info, nil
}

func (a *App) fetchVideoInfoOnce(url string) (*VideoInfo, error) {
	status, err := a.EnsureEngine()
	if err != nil || status.YtDlpPath == "" {
		return nil, errors.New("o motor yt-dlp não foi encontrado")
	}

	args := []string{
		"--dump-single-json",
		"--no-playlist",
		"--no-warnings",
	}
	if hasNodeRuntime() {
		args = append(args, "--js-runtimes", "node")
	}
	args = append(args, url)

	cmd := exec.Command(status.YtDlpPath, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}

	output, err := cmd.Output()
	if err != nil {
		return nil, errors.New("não foi possível obter os dados do vídeo. Verifique se a URL do YouTube está correta")
	}

	var raw struct {
		ID             string  `json:"id"`
		Title          string  `json:"title"`
		Uploader       string  `json:"uploader"`
		Channel        string  `json:"channel"`
		Duration       float64 `json:"duration"`
		DurationString string  `json:"duration_string"`
		Thumbnail      string  `json:"thumbnail"`
		ViewCount      int64   `json:"view_count"`
		WebpageURL     string  `json:"webpage_url"`
	}

	if err := json.Unmarshal(output, &raw); err != nil {
		return nil, fmt.Errorf("erro ao processar metadados do vídeo: %w", err)
	}

	uploader := raw.Uploader
	if uploader == "" {
		uploader = raw.Channel
	}

	return &VideoInfo{
		ID:             raw.ID,
		Title:          raw.Title,
		Uploader:       uploader,
		Duration:       raw.Duration,
		DurationString: raw.DurationString,
		Thumbnail:      raw.Thumbnail,
		ViewCount:      raw.ViewCount,
		WebpageURL:     raw.WebpageURL,
	}, nil
}

// GetQueue returns a snapshot of all items in the queue.
func (a *App) GetQueue() []QueueItem {
	a.mu.Lock()
	defer a.mu.Unlock()
	result := make([]QueueItem, len(a.queue))
	for i, item := range a.queue {
		result[i] = *item
	}
	return result
}

func (a *App) emitItemUpdate(item *QueueItem) {
	if a.ctx == nil {
		return
	}
	a.mu.Lock()
	snapshot := *item
	a.mu.Unlock()
	runtime.EventsEmit(a.ctx, "queue:item", snapshot)
}

// EnqueueDownload adds a new video/music URL to the download queue and starts processing asynchronously.
func (a *App) EnqueueDownload(req EnqueueRequest) (*QueueItem, error) {
	req.URL = strings.TrimSpace(req.URL)
	if req.URL == "" {
		return nil, errors.New("por favor, insira a URL do vídeo ou música do YouTube")
	}

	if req.Format != "mp3" && req.Format != "mp4" {
		req.Format = "mp4"
	}

	if req.OutputDir == "" {
		req.OutputDir = getDefaultDownloadDir()
	}

	a.mu.Lock()
	a.idCounter++
	id := fmt.Sprintf("dl-%d-%d", time.Now().UnixMilli(), a.idCounter)

	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = req.URL
	}

	item := &QueueItem{
		ID:             id,
		URL:            req.URL,
		Title:          title,
		Uploader:       req.Uploader,
		Thumbnail:      req.Thumbnail,
		DurationString: req.DurationString,
		Format:         req.Format,
		Quality:        req.Quality,
		QualityLabel:   req.QualityLabel,
		OutputDir:      req.OutputDir,
		Status:         "queued",
		Percent:        0,
		Detail:         "Na fila aguardando início...",
		CreatedAt:      time.Now().Format("15:04:05"),
	}

	a.queue = append([]*QueueItem{item}, a.queue...)
	snapshot := *item
	a.mu.Unlock()

	runtime.EventsEmit(a.ctx, "queue:item", snapshot)

	go a.processQueueItem(item)

	return &snapshot, nil
}

var (
	progressRegex    = regexp.MustCompile(`\[download\]\s+(\d+(?:\.\d+)?)%\s+of\s+~?\s*\S+\s+at\s+(\S+)\s+ETA\s+(\S+)`)
	percentOnlyRegex = regexp.MustCompile(`\[download\]\s+(\d+(?:\.\d+)?)%`)
)

func (a *App) processQueueItem(item *QueueItem) {
	ctx, cancel := context.WithCancel(context.Background())
	a.mu.Lock()
	a.cancels[item.ID] = cancel
	a.mu.Unlock()

	defer func() {
		a.mu.Lock()
		delete(a.cancels, item.ID)
		a.mu.Unlock()
	}()

	select {
	case a.workerSem <- struct{}{}:
		defer func() { <-a.workerSem }()
	case <-ctx.Done():
		a.mu.Lock()
		item.Status = "cancelled"
		item.Percent = 0
		item.Speed = ""
		item.ETA = ""
		item.Detail = "Cancelado na fila."
		a.mu.Unlock()
		a.emitItemUpdate(item)
		return
	}

	if ctx.Err() != nil {
		a.mu.Lock()
		item.Status = "cancelled"
		item.Detail = "Cancelado pelo usuário."
		a.mu.Unlock()
		a.emitItemUpdate(item)
		return
	}

	a.mu.Lock()
	item.Status = "fetching"
	item.Percent = 2
	item.Detail = "Preparando motor e metadados..."
	needMetadata := item.Title == "" || item.Title == item.URL || item.Thumbnail == ""
	itemURL := item.URL
	outputDir := item.OutputDir
	format := item.Format
	quality := item.Quality
	a.mu.Unlock()
	a.emitItemUpdate(item)

	if outputDir == "" {
		outputDir = getDefaultDownloadDir()
	}
	if err := os.MkdirAll(outputDir, 0755); err != nil {
		a.failItem(item, fmt.Sprintf("Não foi possível criar a pasta de destino: %v", err))
		return
	}

	status, err := a.EnsureEngine()
	if err != nil || status.YtDlpPath == "" {
		a.failItem(item, "O motor de download (yt-dlp/ffmpeg) não pôde ser configurado.")
		return
	}

	if needMetadata {
		if info, err := a.FetchVideoInfo(itemURL); err == nil && info != nil {
			a.mu.Lock()
			if info.Title != "" {
				item.Title = info.Title
			}
			item.Uploader = info.Uploader
			item.Thumbnail = info.Thumbnail
			item.DurationString = info.DurationString
			a.mu.Unlock()
			a.emitItemUpdate(item)
		}
	}

	if ctx.Err() != nil {
		a.mu.Lock()
		item.Status = "cancelled"
		item.Detail = "Download cancelado."
		a.mu.Unlock()
		a.emitItemUpdate(item)
		return
	}

	outputTemplate := filepath.Join(outputDir, "%(title).150B [%(id)s].%(ext)s")

	args := []string{
		"--newline",
		"--progress",
		"--no-playlist",
		"--no-warnings",
		"--encoding", "utf-8",
	}
	if hasNodeRuntime() {
		args = append(args, "--js-runtimes", "node")
	}

	if status.FfmpegPath != "" {
		args = append(args, "--ffmpeg-location", filepath.Dir(status.FfmpegPath))
	}

	if format == "mp3" {
		audioQuality := quality
		if audioQuality == "" {
			audioQuality = "0"
		}
		args = append(args,
			"-x",
			"--audio-format", "mp3",
			"--audio-quality", audioQuality,
			"--add-metadata",
		)
	} else {
		var formatSelector string
		switch quality {
		case "1080":
			formatSelector = "bestvideo[vcodec^=avc1][height<=1080]+bestaudio[acodec^=mp4a]/bestvideo[vcodec^=avc1][height<=1080]+bestaudio/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080]/best"
		case "720":
			formatSelector = "bestvideo[vcodec^=avc1][height<=720]+bestaudio[acodec^=mp4a]/bestvideo[vcodec^=avc1][height<=720]+bestaudio/bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720]/best"
		case "480":
			formatSelector = "bestvideo[vcodec^=avc1][height<=480]+bestaudio[acodec^=mp4a]/bestvideo[vcodec^=avc1][height<=480]+bestaudio/bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[height<=480]/best"
		default:
			formatSelector = "bestvideo[vcodec^=avc1]+bestaudio[acodec^=mp4a]/bestvideo[vcodec^=avc1]+bestaudio/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best"
		}
		args = append(args,
			"-f", formatSelector,
			"-S", "vcodec:h264,res,acodec:m4a",
			"--merge-output-format", "mp4",
		)
	}

	args = append(args,
		"-o", outputTemplate,
		"--print", "after_move:FINAL_PATH:%(filepath)s",
		itemURL,
	)

	var finalFilePath string
	var lastErrorLine string
	runAttempt := func() (error, string, string) {
		cmd := exec.CommandContext(ctx, status.YtDlpPath, args...)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}

		stdoutPipe, err := cmd.StdoutPipe()
		if err != nil {
			return err, "", err.Error()
		}
		stderrPipe, err := cmd.StderrPipe()
		if err != nil {
			return err, "", err.Error()
		}

		if err := cmd.Start(); err != nil {
			return err, "", fmt.Sprintf("Erro ao iniciar o download: %v", err)
		}

		var attemptFinalPath string
		var attemptErrorLine string
		var wg sync.WaitGroup
		wg.Add(2)

		parseLine := func(line string) {
			line = strings.TrimSpace(line)
			if line == "" {
				return
			}

			if strings.HasPrefix(line, "FINAL_PATH:") {
				attemptFinalPath = strings.TrimSpace(strings.TrimPrefix(line, "FINAL_PATH:"))
				return
			}

			if matches := progressRegex.FindStringSubmatch(line); len(matches) == 4 {
				pct, _ := strconv.ParseFloat(matches[1], 64)
				a.mu.Lock()
				item.Status = "downloading"
				item.Percent = pct
				item.Speed = matches[2]
				item.ETA = matches[3]
				item.Detail = fmt.Sprintf("Baixando (%.1f%%)", pct)
				a.mu.Unlock()
				a.emitItemUpdate(item)
				return
			}

			if matches := percentOnlyRegex.FindStringSubmatch(line); len(matches) == 2 {
				pct, _ := strconv.ParseFloat(matches[1], 64)
				a.mu.Lock()
				item.Status = "downloading"
				item.Percent = pct
				item.Detail = fmt.Sprintf("Baixando (%.1f%%)", pct)
				a.mu.Unlock()
				a.emitItemUpdate(item)
				return
			}

			if strings.Contains(line, "[ExtractAudio]") || strings.Contains(line, "[Merger]") || strings.Contains(line, "[Metadata]") {
				detail := "Finalizando arquivo com FFmpeg..."
				if format == "mp3" {
					detail = "Convertendo para MP3..."
				} else {
					detail = "Mesclando vídeo e áudio em MP4..."
				}
				a.mu.Lock()
				item.Status = "converting"
				item.Percent = 98
				item.Speed = ""
				item.ETA = ""
				item.Detail = detail
				a.mu.Unlock()
				a.emitItemUpdate(item)
				return
			}

			if strings.HasPrefix(line, "ERROR:") {
				attemptErrorLine = strings.TrimSpace(strings.TrimPrefix(line, "ERROR:"))
			}
		}

		go func() {
			defer wg.Done()
			scanner := bufio.NewScanner(stdoutPipe)
			for scanner.Scan() {
				parseLine(scanner.Text())
			}
		}()

		go func() {
			defer wg.Done()
			scanner := bufio.NewScanner(stderrPipe)
			for scanner.Scan() {
				parseLine(scanner.Text())
			}
		}()

		wg.Wait()
		waitErr := cmd.Wait()
		return waitErr, attemptFinalPath, attemptErrorLine
	}

	err, finalFilePath, lastErrorLine = runAttempt()

	if ctx.Err() == context.Canceled {
		a.mu.Lock()
		item.Status = "cancelled"
		item.Percent = 0
		item.Speed = ""
		item.ETA = ""
		item.Detail = "Download cancelado."
		a.mu.Unlock()
		a.emitItemUpdate(item)
		return
	}

	// Fail-proof YouTube download: if first attempt fails, update yt-dlp and retry once automatically.
	if err != nil {
		a.mu.Lock()
		item.Status = "fetching"
		item.Percent = 5
		item.Speed = ""
		item.ETA = ""
		item.Detail = "Atualizando motor e tentando novamente..."
		a.mu.Unlock()
		a.emitItemUpdate(item)

		if _, updErr := a.updateYtDlp(); updErr == nil && ctx.Err() == nil {
			status = a.GetEngineStatus()
			retryErr, retryPath, retryErrLine := runAttempt()
			if ctx.Err() == context.Canceled {
				a.mu.Lock()
				item.Status = "cancelled"
				item.Percent = 0
				item.Speed = ""
				item.ETA = ""
				item.Detail = "Download cancelado."
				a.mu.Unlock()
				a.emitItemUpdate(item)
				return
			}
			err = retryErr
			if retryErr == nil {
				finalFilePath = retryPath
				lastErrorLine = ""
			} else if retryErrLine != "" {
				lastErrorLine = retryErrLine
			}
		}
	}

	if err != nil {
		errMsg := "Falha ao realizar o download desta mídia."
		if lastErrorLine != "" {
			errMsg = lastErrorLine
		}
		a.failItem(item, errMsg)
		return
	}

	a.mu.Lock()
	item.Status = "completed"
	item.Percent = 100
	item.Speed = ""
	item.ETA = ""
	item.FilePath = finalFilePath
	if (item.Title == "" || item.Title == item.URL) && finalFilePath != "" {
		item.Title = filepath.Base(finalFilePath)
	}
	item.Detail = "Concluído!"
	a.mu.Unlock()
	a.emitItemUpdate(item)
}

func (a *App) failItem(item *QueueItem, errMsg string) {
	a.mu.Lock()
	item.Status = "error"
	item.Percent = 0
	item.Speed = ""
	item.ETA = ""
	item.ErrorMessage = errMsg
	item.Detail = errMsg
	a.mu.Unlock()
	a.emitItemUpdate(item)
}

// CancelQueueItem cancels a specific item in the queue by its ID.
func (a *App) CancelQueueItem(id string) {
	a.mu.Lock()
	cancel, exists := a.cancels[id]
	a.mu.Unlock()
	if exists && cancel != nil {
		cancel()
	}
}

// RetryQueueItem restarts a failed or cancelled item in the queue.
func (a *App) RetryQueueItem(id string) (*QueueItem, error) {
	a.mu.Lock()
	var target *QueueItem
	for _, it := range a.queue {
		if it.ID == id {
			target = it
			break
		}
	}
	if target == nil {
		a.mu.Unlock()
		return nil, errors.New("item não encontrado na fila")
	}
	if cancel, ok := a.cancels[id]; ok && cancel != nil {
		cancel()
	}
	target.Status = "queued"
	target.Percent = 0
	target.Speed = ""
	target.ETA = ""
	target.ErrorMessage = ""
	target.Detail = "Reiniciando na fila..."
	snapshot := *target
	a.mu.Unlock()

	runtime.EventsEmit(a.ctx, "queue:item", snapshot)
	go a.processQueueItem(target)
	return &snapshot, nil
}

// RemoveQueueItem cancels (if active) and removes an item from the queue.
func (a *App) RemoveQueueItem(id string) {
	a.mu.Lock()
	if cancel, ok := a.cancels[id]; ok && cancel != nil {
		cancel()
		delete(a.cancels, id)
	}
	filtered := make([]*QueueItem, 0, len(a.queue))
	for _, it := range a.queue {
		if it.ID != id {
			filtered = append(filtered, it)
		}
	}
	a.queue = filtered
	a.mu.Unlock()
}

// ClearCompleted removes all completed, cancelled, or errored items from the queue.
func (a *App) ClearCompleted() []QueueItem {
	a.mu.Lock()
	filtered := make([]*QueueItem, 0, len(a.queue))
	for _, it := range a.queue {
		if it.Status == "queued" || it.Status == "fetching" || it.Status == "downloading" || it.Status == "converting" {
			filtered = append(filtered, it)
		}
	}
	a.queue = filtered
	result := make([]QueueItem, len(a.queue))
	for i, it := range a.queue {
		result[i] = *it
	}
	a.mu.Unlock()
	return result
}
