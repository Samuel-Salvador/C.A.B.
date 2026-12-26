import React, { useEffect, useState } from "react"
import {
  ImagePlus,
  Music,
  Trash2,
  ArrowLeft,
  ArrowRight,
  Copy,
  X,
  Film,
  Loader2,
  Check,
  AlertCircle,
  FolderOpen,
  Play,
  Minus,
  Plus,
  Bug,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { EventsOn, EventsOff } from "../../wailsjs/runtime/runtime"
import {
  SelectImages,
  SelectAudioFile,
  GetImageThumbnail,
  RenderVideo,
  CancelVideoRender,
  OpenFolder,
} from "../../wailsjs/go/main/App"

interface PhotoItem {
  uid: string
  path: string
  name: string
  thumbnail: string | null
  loadingThumb: boolean
}

interface RenderProgress {
  status:
    | "idle"
    | "preparing"
    | "rendering"
    | "muxing"
    | "completed"
    | "cancelled"
    | "error"
  percent: number
  detail: string
  filePath: string
  error: string
}

interface VideoMakerProps {
  outputDir: string
  formatUserPath: (fullPath: string) => string
  onReportError?: (errorMessage: string, context?: string) => void
}

function getBaseName(filePath: string): string {
  const parts = filePath.split(/[/\\]/)
  return parts[parts.length - 1] || filePath
}

function buildDefaultFileName(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `cab-app-video-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.mp4`
}

function formatTotalDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  if (m === 0) return `${s}s`
  return `${m}m ${String(s).padStart(2, "0")}s`
}

let uidCounter = 0
function nextUid() {
  uidCounter += 1
  return `photo-${Date.now()}-${uidCounter}`
}

export function VideoMaker({ outputDir, formatUserPath, onReportError }: VideoMakerProps) {
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)

  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16">("16:9")
  const [durationInput, setDurationInput] = useState<string>("3")

  const [audioPath, setAudioPath] = useState<string>("")
  const [loopAudio, setLoopAudio] = useState<boolean>(false)
  const [fileName, setFileName] = useState<string>(() => buildDefaultFileName())

  const [progress, setProgress] = useState<RenderProgress>({
    status: "idle",
    percent: 0,
    detail: "",
    filePath: "",
    error: "",
  })

  useEffect(() => {
    const handler = (p: RenderProgress) => {
      setProgress(p)
    }
    EventsOn("videomaker:progress", handler)
    return () => {
      EventsOff("videomaker:progress")
    }
  }, [])

  const isRendering =
    progress.status === "preparing" ||
    progress.status === "rendering" ||
    progress.status === "muxing"

  async function loadThumbnails(items: PhotoItem[]) {
    for (const item of items) {
      try {
        const dataUrl = await GetImageThumbnail(item.path)
        setPhotos((prev) =>
          prev.map((p) =>
            p.uid === item.uid
              ? { ...p, thumbnail: dataUrl || null, loadingThumb: false }
              : p
          )
        )
      } catch {
        setPhotos((prev) =>
          prev.map((p) =>
            p.uid === item.uid ? { ...p, loadingThumb: false } : p
          )
        )
      }
    }
  }

  async function handleAddImages() {
    try {
      const selected = await SelectImages()
      if (!selected || selected.length === 0) return

      const existingPaths = new Set(photos.map((p) => p.path.toLowerCase()))
      const newItems: PhotoItem[] = []
      for (const path of selected) {
        if (existingPaths.has(path.toLowerCase())) continue
        existingPaths.add(path.toLowerCase())
        newItems.push({
          uid: nextUid(),
          path,
          name: getBaseName(path),
          thumbnail: null,
          loadingThumb: true,
        })
      }

      if (newItems.length === 0) return
      setPhotos((prev) => [...prev, ...newItems])
      if (progress.status === "completed" || progress.status === "error" || progress.status === "cancelled") {
        setProgress({ status: "idle", percent: 0, detail: "", filePath: "", error: "" })
      }
      void loadThumbnails(newItems)
    } catch {
      // ignore dialog errors
    }
  }

  async function handleSelectAudio() {
    try {
      const selected = await SelectAudioFile()
      if (selected) setAudioPath(selected)
    } catch {
      // ignore dialog errors
    }
  }

  function movePhoto(fromIndex: number, toIndex: number) {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= photos.length ||
      toIndex >= photos.length
    ) {
      return
    }
    setPhotos((prev) => {
      const next = [...prev]
      const [moved] = next.splice(fromIndex, 1)
      next.splice(toIndex, 0, moved)
      return next
    })
  }

  function duplicatePhoto(index: number) {
    setPhotos((prev) => {
      const source = prev[index]
      if (!source) return prev
      const copy: PhotoItem = {
        ...source,
        uid: nextUid(),
      }
      const next = [...prev]
      next.splice(index + 1, 0, copy)
      return next
    })
  }

  function removePhoto(uid: string) {
    setPhotos((prev) => prev.filter((p) => p.uid !== uid))
  }

  function handleClearPhotos() {
    setPhotos([])
  }

  async function handleRender() {
    if (photos.length === 0 || isRendering) return
    const parsed = parseFloat(durationInput.replace(",", "."))
    const safeDuration = Number.isFinite(parsed)
      ? Math.min(60, Math.max(0.5, parsed))
      : 3
    setDurationInput(String(safeDuration))

    setProgress({
      status: "preparing",
      percent: 1,
      detail: "Iniciando renderização...",
      filePath: "",
      error: "",
    })

    try {
      await RenderVideo({
        images: photos.map((p) => p.path),
        durationPerImage: safeDuration,
        aspectRatio,
        audioPath,
        loopAudio,
        outputDir,
        fileName: fileName.trim() || buildDefaultFileName(),
      })
    } catch (err: any) {
      setProgress({
        status: "error",
        percent: 0,
        detail: "Falha ao iniciar renderização.",
        filePath: "",
        error: typeof err === "string" ? err : err?.message || "Erro ao iniciar renderização.",
      })
    }
  }

  async function handleCancel() {
    try {
      await CancelVideoRender()
    } catch {
      // ignore
    }
  }

  const parsedDuration = parseFloat(durationInput.replace(",", "."))
  const totalSeconds =
    photos.length *
    (Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : 0)

  return (
    <div className="space-y-4">
      {/* Photos Section */}
      <section className="rounded-xl border border-white/10 bg-[#1a1d29]/85 backdrop-blur-md p-4 space-y-3 shadow-xl shadow-black/25">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-medium text-zinc-100">Fotos</h2>
            <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] font-medium text-zinc-400">
              {photos.length} {photos.length === 1 ? "foto" : "fotos"}
            </span>
            {photos.length > 0 && (
              <span className="text-[11px] text-zinc-500">
                • Duração estimada: <span className="text-zinc-300 font-medium">{formatTotalDuration(totalSeconds)}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {photos.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isRendering}
                onClick={handleClearPhotos}
                className="h-8 text-xs text-zinc-400 hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                Limpar
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={isRendering}
              onClick={handleAddImages}
              className="h-8 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium px-3"
            >
              <ImagePlus className="h-3.5 w-3.5 mr-1.5" />
              Adicionar fotos
            </Button>
          </div>
        </div>

        {photos.length === 0 ? (
          <button
            type="button"
            disabled={isRendering}
            onClick={handleAddImages}
            className="w-full rounded-lg border border-dashed border-white/15 bg-[#11131c]/60 hover:bg-[#11131c]/90 hover:border-white/25 py-10 px-4 flex flex-col items-center justify-center gap-2 text-zinc-400 transition-all"
          >
            <ImagePlus className="h-7 w-7 text-rose-400/80" />
            <span className="text-sm font-medium text-zinc-200">
              Clique para selecionar várias fotos
            </span>
            <span className="text-xs text-zinc-500">
              JPG, PNG, WEBP ou BMP • Duplicatas são ignoradas automaticamente
            </span>
          </button>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5 max-h-72 overflow-y-auto pr-1">
            {photos.map((photo, index) => {
              const isDragTarget = dragOverIndex === index && dragIndex !== null && dragIndex !== index
              return (
                <div
                  key={photo.uid}
                  draggable={!isRendering}
                  onDragStart={() => setDragIndex(index)}
                  onDragOver={(e) => {
                    e.preventDefault()
                    if (dragOverIndex !== index) setDragOverIndex(index)
                  }}
                  onDragLeave={() => {
                    if (dragOverIndex === index) setDragOverIndex(null)
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (dragIndex !== null && dragIndex !== index) {
                      movePhoto(dragIndex, index)
                    }
                    setDragIndex(null)
                    setDragOverIndex(null)
                  }}
                  onDragEnd={() => {
                    setDragIndex(null)
                    setDragOverIndex(null)
                  }}
                  className={`group relative rounded-lg border bg-[#11131c] overflow-hidden transition-all select-none ${
                    isDragTarget
                      ? "border-rose-500 ring-1 ring-rose-500/60"
                      : "border-white/10 hover:border-white/25"
                  } ${!isRendering ? "cursor-grab active:cursor-grabbing" : ""}`}
                >
                  {/* Order badge */}
                  <span className="absolute left-1.5 top-1.5 z-10 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-mono font-medium text-zinc-200">
                    {index + 1}
                  </span>

                  {/* Remove button */}
                  {!isRendering && (
                    <button
                      type="button"
                      onClick={() => removePhoto(photo.uid)}
                      title="Remover foto"
                      className="absolute right-1.5 top-1.5 z-10 rounded bg-black/70 p-1 text-zinc-300 opacity-0 group-hover:opacity-100 hover:bg-rose-600 hover:text-white transition-all"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}

                  {/* Thumbnail */}
                  <div className="aspect-square w-full flex items-center justify-center bg-zinc-900 overflow-hidden">
                    {photo.thumbnail ? (
                      <img
                        src={photo.thumbnail}
                        alt={photo.name}
                        className="h-full w-full object-cover pointer-events-none"
                      />
                    ) : photo.loadingThumb ? (
                      <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />
                    ) : (
                      <Film className="h-5 w-5 text-zinc-600" />
                    )}
                  </div>

                  {/* Name & quick actions */}
                  <div className="p-1.5 space-y-1">
                    <p
                      className="truncate text-[10px] text-zinc-300"
                      title={photo.path}
                    >
                      {photo.name}
                    </p>
                    {!isRendering && (
                      <div className="flex items-center justify-between gap-0.5">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => movePhoto(index, index - 1)}
                          title="Mover para esquerda"
                          className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 disabled:opacity-25 disabled:pointer-events-none"
                        >
                          <ArrowLeft className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicatePhoto(index)}
                          title="Duplicar foto"
                          className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={index === photos.length - 1}
                          onClick={() => movePhoto(index, index + 1)}
                          title="Mover para direita"
                          className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 disabled:opacity-25 disabled:pointer-events-none"
                        >
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Configuration Section */}
      <section className="rounded-xl border border-white/10 bg-[#1a1d29]/85 backdrop-blur-md p-4 space-y-4 shadow-xl shadow-black/25">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Aspect Ratio */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-300">
              Formato do vídeo <span className="text-zinc-500 font-normal">(1080p)</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: "16:9", label: "16:9", sub: "Projetor" },
                  { id: "9:16", label: "9:16", sub: "Reels/TikTok" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isRendering}
                  onClick={() => setAspectRatio(opt.id)}
                  className={`rounded-lg border px-3 py-2 text-center transition-all ${
                    aspectRatio === opt.id
                      ? "border-rose-500/70 bg-rose-500/15 text-zinc-100"
                      : "border-white/10 bg-[#11131c]/70 text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="text-[10px] text-zinc-500">{opt.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Duration per photo */}
          <div className="space-y-1.5">
            <label
              htmlFor="vm-duration"
              className="text-xs font-medium text-zinc-300"
            >
              Tempo por foto (s)
            </label>
            <div className="flex h-[52px] items-center rounded-lg border border-white/10 bg-[#11131c]/90 overflow-hidden focus-within:border-white/25 transition-colors">
              <button
                type="button"
                disabled={isRendering}
                onClick={() => {
                  const current = parseFloat(durationInput.replace(",", "."))
                  const next = Number.isFinite(current)
                    ? Math.max(0.5, Math.round((current - 0.5) * 10) / 10)
                    : 3
                  setDurationInput(String(next))
                }}
                title="Diminuir 0,5s"
                className="flex h-full w-11 items-center justify-center text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-40 transition-colors"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>

              <Input
                id="vm-duration"
                type="number"
                min={0.5}
                max={60}
                step={0.5}
                disabled={isRendering}
                value={durationInput}
                onChange={(e) => setDurationInput(e.target.value)}
                onBlur={() => {
                  const parsed = parseFloat(durationInput.replace(",", "."))
                  if (!Number.isFinite(parsed) || parsed <= 0) {
                    setDurationInput("3")
                  } else {
                    setDurationInput(String(Math.min(60, Math.max(0.5, parsed))))
                  }
                }}
                className="h-full flex-1 rounded-none border-0 bg-transparent text-center text-sm font-semibold text-zinc-100 focus-visible:ring-0 focus-visible:ring-offset-0"
              />

              <button
                type="button"
                disabled={isRendering}
                onClick={() => {
                  const current = parseFloat(durationInput.replace(",", "."))
                  const next = Number.isFinite(current)
                    ? Math.min(60, Math.round((current + 0.5) * 10) / 10)
                    : 3
                  setDurationInput(String(next))
                }}
                title="Aumentar 0,5s"
                className="flex h-full w-11 items-center justify-center text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-40 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Optional Background Audio */}
        <div className="pt-1">
          <div className="rounded-lg border border-white/10 bg-[#11131c]/70 px-3 py-2.5 flex flex-col justify-center gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Music className="h-4 w-4 text-zinc-400 shrink-0" />
                <span
                  className="truncate text-xs text-zinc-200"
                  title={audioPath || "Sem música de fundo"}
                >
                  {audioPath ? getBaseName(audioPath) : "Sem música (opcional)"}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {audioPath && !isRendering && (
                  <button
                    type="button"
                    onClick={() => setAudioPath("")}
                    title="Remover música"
                    className="rounded p-1 text-zinc-500 hover:text-rose-400"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isRendering}
                  onClick={handleSelectAudio}
                  className="h-7 px-2.5 text-xs text-zinc-300 hover:text-white"
                >
                  {audioPath ? "Trocar música" : "Escolher música"}
                </Button>
              </div>
            </div>

            {audioPath && (
              <label className="flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={isRendering}
                  checked={loopAudio}
                  onChange={(e) => setLoopAudio(e.target.checked)}
                  className="accent-rose-500 rounded"
                />
                <span>Repetir áudio em loop se for menor que o vídeo</span>
              </label>
            )}
          </div>
        </div>

        {/* Output File Name & Render Action */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-white/5">
          <div className="flex-1 space-y-1">
            <Input
              type="text"
              disabled={isRendering}
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="meu-video.mp4"
              className="h-10 rounded-lg border-white/10 bg-[#11131c]/90 text-xs text-zinc-100 placeholder:text-zinc-500 focus-visible:border-white/25 focus-visible:ring-0"
            />
            <p className="text-[10px] text-zinc-500 truncate">
              Salvar em: <span className="text-zinc-400 font-mono">{formatUserPath(outputDir)}</span>
            </p>
          </div>

          {!isRendering ? (
            <Button
              type="button"
              disabled={photos.length === 0}
              onClick={handleRender}
              className="h-10 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium px-5 shrink-0 disabled:opacity-40"
            >
              <Play className="h-4 w-4 mr-1.5 fill-current" />
              Criar vídeo
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={handleCancel}
              className="h-10 rounded-lg border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 hover:text-rose-200 text-sm font-medium px-5 shrink-0"
            >
              <X className="h-4 w-4 mr-1.5" />
              Cancelar
            </Button>
          )}
        </div>

        {/* Progress / Result Banner */}
        {progress.status !== "idle" && (
          <div className="rounded-lg border border-white/10 bg-[#11131c]/90 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                {isRendering && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-400 shrink-0" />
                )}
                {progress.status === "completed" && (
                  <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                )}
                {progress.status === "error" && (
                  <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                )}
                <span
                  className={`truncate font-medium ${
                    progress.status === "completed"
                      ? "text-emerald-400"
                      : progress.status === "error"
                      ? "text-rose-400"
                      : progress.status === "cancelled"
                      ? "text-zinc-400"
                      : "text-zinc-200"
                  }`}
                >
                  {progress.status === "error"
                    ? progress.error || progress.detail
                    : progress.detail}
                </span>
              </div>

              {isRendering && (
                <span className="font-mono text-zinc-400 shrink-0">
                  {Math.round(progress.percent)}%
                </span>
              )}
            </div>

            {isRendering && <Progress value={progress.percent} />}

            {progress.status === "error" && onReportError && (
              <div className="flex justify-end pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    onReportError(
                      progress.error || progress.detail,
                      `Fotos: ${photos.length} | Duração/foto: ${durationInput}s | Formato: ${aspectRatio} 1080p | Áudio: ${audioPath ? getBaseName(audioPath) : "Nenhum"}`
                    )
                  }
                  className="h-7 px-2.5 text-xs text-rose-300 hover:bg-rose-500/15 hover:text-rose-200"
                >
                  <Bug className="h-3.5 w-3.5 mr-1.5" />
                  Reportar este erro
                </Button>
              </div>
            )}

            {progress.status === "completed" && progress.filePath && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span
                  className="truncate text-[11px] font-mono text-zinc-400"
                  title={progress.filePath}
                >
                  {getBaseName(progress.filePath)}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => OpenFolder(progress.filePath)}
                    className="h-7 px-2.5 text-xs text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200"
                  >
                    <FolderOpen className="h-3.5 w-3.5 mr-1.5" />
                    Mostrar na pasta
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
