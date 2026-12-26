import React, { useEffect, useRef, useState } from "react"
import {
  Video,
  Music,
  FolderOpen,
  Check,
  AlertCircle,
  Loader2,
  Clipboard,
  X,
  RotateCcw,
  Folder,
  ExternalLink,
  Film,
  Download,
  Bug,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { VideoMaker } from "@/components/VideoMaker"
import { TitleBar } from "@/components/TitleBar"
import { ErrorReportModal, ErrorReportTarget } from "@/components/ErrorReportModal"
import headerLogo from "./assets/images/cab-header-logo-crop.png"
import { EventsOn, EventsOff } from "../wailsjs/runtime/runtime"
import {
  GetEngineStatus,
  SelectOutputDirectory,
  OpenFolder,
  FetchVideoInfo,
  GetQueue,
  EnqueueDownload,
  CancelQueueItem,
  RetryQueueItem,
  RemoveQueueItem,
  ClearCompleted,
} from "../wailsjs/go/main/App"

interface VideoInfo {
  id: string
  title: string
  uploader: string
  duration: number
  durationString: string
  thumbnail: string
  viewCount: number
  webpageUrl: string
}

interface QueueItem {
  id: string
  url: string
  title: string
  uploader: string
  thumbnail: string
  durationString: string
  format: "mp4" | "mp3" | string
  quality: string
  qualityLabel: string
  outputDir: string
  status:
    | "queued"
    | "fetching"
    | "downloading"
    | "converting"
    | "completed"
    | "error"
    | "cancelled"
    | string
  percent: number
  speed: string
  eta: string
  detail: string
  filePath: string
  errorMessage: string
  createdAt: string
}

const YOUTUBE_URL_REGEX =
  /^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com\/(watch\?.*v=|shorts\/|live\/)|youtu\.be\/)[\w-]{11}.*$/i

export function App() {
  const [url, setUrl] = useState("")
  const [format, setFormat] = useState<"mp4" | "mp3">("mp4")
  const [videoQuality, setVideoQuality] = useState("1080")
  const [audioQuality, setAudioQuality] = useState("0")
  const [userHomeDir, setUserHomeDir] = useState("")
  const [outputDir, setOutputDir] = useState("")

  const [videoInfo, setVideoInfo] = useState<VideoInfo | null>(null)
  const [isFetchingInfo, setIsFetchingInfo] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [queue, setQueue] = useState<QueueItem[]>([])
  const [filter, setFilter] = useState<"all" | "active" | "completed">("all")
  const [activeTab, setActiveTab] = useState<"downloader" | "videomaker">("downloader")
  const [reportTarget, setReportTarget] = useState<ErrorReportTarget | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const activeFetchUrlRef = useRef<string>("")

  useEffect(() => {
    GetEngineStatus()
      .then((status: any) => {
        if (status.userHomeDir) {
          setUserHomeDir(status.userHomeDir)
        }
        if (status.defaultDownloadDir) {
          setOutputDir(status.defaultDownloadDir)
        }
      })
      .catch(() => {})

    GetQueue()
      .then((items) => {
        if (items) setQueue(items)
      })
      .catch(() => {})

    EventsOn("queue:item", (updatedItem: QueueItem) => {
      setQueue((prev) => {
        const exists = prev.some((it) => it.id === updatedItem.id)
        if (!exists) {
          return [updatedItem, ...prev]
        }
        return prev.map((it) => (it.id === updatedItem.id ? updatedItem : it))
      })
    })

    return () => {
      EventsOff("queue:item")
    }
  }, [])

  useEffect(() => {
    const trimmed = url.trim()
    if (!trimmed) {
      activeFetchUrlRef.current = ""
      setVideoInfo(null)
      setIsFetchingInfo(false)
      setErrorMessage(null)
      return
    }
    if (!YOUTUBE_URL_REGEX.test(trimmed)) {
      return
    }

    const timer = setTimeout(async () => {
      activeFetchUrlRef.current = trimmed
      setIsFetchingInfo(true)
      try {
        const info = await FetchVideoInfo(trimmed)
        if (activeFetchUrlRef.current === trimmed) {
          setVideoInfo(info)
        }
      } catch {
        // Ignore preview error; user can still enqueue
      } finally {
        if (activeFetchUrlRef.current === trimmed) {
          setIsFetchingInfo(false)
        }
      }
    }, 350)

    return () => clearTimeout(timer)
  }, [url])

  async function handlePasteClipboard() {
    try {
      const text = await navigator.clipboard.readText()
      if (text) {
        setUrl(text.trim())
        setErrorMessage(null)
        inputRef.current?.focus()
      }
    } catch {}
  }

  async function handleChooseFolder() {
    try {
      const dir = await SelectOutputDirectory(outputDir)
      if (dir) setOutputDir(dir)
    } catch {}
  }

  async function handleOpenFolder(pathToOpen?: string) {
    try {
      await OpenFolder(pathToOpen || outputDir)
    } catch {}
  }

  async function handleEnqueue(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = url.trim()
    if (!trimmed) return

    if (!YOUTUBE_URL_REGEX.test(trimmed)) {
      setErrorMessage("Insira um link válido do YouTube.")
      return
    }

    setErrorMessage(null)

    const selectedQuality = format === "mp4" ? videoQuality : audioQuality
    const qualityLabel =
      format === "mp4"
        ? videoQuality === "best"
          ? "Máxima"
          : `${videoQuality}p`
        : audioQuality === "0"
        ? "320kbps"
        : "192kbps"

    const currentPreview =
      videoInfo && activeFetchUrlRef.current === trimmed ? videoInfo : null

    activeFetchUrlRef.current = ""
    setUrl("")
    setVideoInfo(null)
    setIsFetchingInfo(false)
    inputRef.current?.focus()

    try {
      await EnqueueDownload({
        url: trimmed,
        format,
        quality: selectedQuality,
        qualityLabel,
        outputDir,
        title: currentPreview?.title || "",
        uploader: currentPreview?.uploader || "",
        thumbnail: currentPreview?.thumbnail || "",
        durationString: currentPreview?.durationString || "",
      })
    } catch (err: any) {
      setErrorMessage(
        typeof err === "string" ? err : err?.message || "Erro ao adicionar à fila."
      )
    }
  }

  const activeCount = queue.filter(
    (it) =>
      it.status === "queued" ||
      it.status === "fetching" ||
      it.status === "downloading" ||
      it.status === "converting"
  ).length

  const completedCount = queue.filter((it) => it.status === "completed").length

  const filteredQueue = queue.filter((it) => {
    if (filter === "active") {
      return (
        it.status === "queued" ||
        it.status === "fetching" ||
        it.status === "downloading" ||
        it.status === "converting"
      )
    }
    if (filter === "completed") return it.status === "completed"
    return true
  })

  // Format folder path relative to the current OS user's directory (e.g. ~\Downloads\C.A.B. App)
  function formatUserPath(fullPath: string) {
    if (!fullPath) return "~\\Downloads\\C.A.B. App"
    if (
      userHomeDir &&
      fullPath.toLowerCase().startsWith(userHomeDir.toLowerCase())
    ) {
      const rel = fullPath.slice(userHomeDir.length)
      return `~${rel || "\\"}`
    }
    return fullPath
  }

  return (
    <div className="app-textured-bg h-screen w-full text-zinc-100 flex flex-col overflow-hidden">
      <TitleBar
        onReportError={() =>
          setReportTarget({
            source: activeTab === "videomaker" ? "Video Maker" : "Downloader",
            errorMessage: errorMessage || "",
            context: activeTab === "downloader" && url ? `URL atual: ${url}` : "",
          })
        }
      />
      <div className="flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-6 py-6 flex flex-col gap-6">
        {/* Clean Minimalist Header */}
        <header className="flex items-center justify-between">
          <div className="flex items-center">
            <img
              src={headerLogo}
              alt="C.A.B. App"
              className="h-14 w-auto object-contain select-none pointer-events-none mix-blend-lighten"
            />
          </div>

          {/* Intuitive Open Downloads Folder + Change Folder Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleOpenFolder(outputDir)}
              title="Abrir pasta onde os vídeos e músicas são salvos"
              className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#1b1e2b]/85 backdrop-blur-md px-3 py-1.5 text-xs text-zinc-200 hover:border-white/20 hover:bg-[#232738] hover:text-white transition-all shadow-sm"
            >
              <FolderOpen className="h-3.5 w-3.5 text-rose-400" />
              <span className="font-medium">Abrir Pasta de Downloads</span>
              <ExternalLink className="h-3 w-3 text-zinc-400" />
            </button>

            <button
              type="button"
              onClick={handleChooseFolder}
              title="Escolher outra pasta para salvar os arquivos"
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#1b1e2b]/85 backdrop-blur-md px-2.5 py-1.5 text-xs text-zinc-300 hover:border-white/20 hover:bg-[#232738] hover:text-white transition-all shadow-sm"
            >
              <Folder className="h-3.5 w-3.5 text-zinc-400" />
              <span>Alterar</span>
            </button>
          </div>
        </header>

        {/* Top Navigation Tabs */}
        <nav className="inline-flex self-start rounded-lg border border-white/10 bg-[#1a1d29]/85 p-1 backdrop-blur-md shadow-sm">
          <button
            type="button"
            onClick={() => setActiveTab("downloader")}
            className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-all ${
              activeTab === "downloader"
                ? "bg-rose-600 text-white shadow-sm"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            Downloader
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("videomaker")}
            className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-all ${
              activeTab === "videomaker"
                ? "bg-rose-600 text-white shadow-sm"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Film className="h-3.5 w-3.5" />
            Video Maker
          </button>
        </nav>

        {activeTab === "videomaker" ? (
          <VideoMaker
            outputDir={outputDir}
            formatUserPath={formatUserPath}
            onReportError={(errMsg, ctx) =>
              setReportTarget({
                source: "Video Maker",
                errorMessage: errMsg,
                context: ctx,
              })
            }
          />
        ) : (
        <>
        {/* Unified Composer Surface */}
        <section className="rounded-xl border border-white/10 bg-[#1a1d29]/85 backdrop-blur-md p-4 space-y-3 shadow-xl shadow-black/25">
          <form onSubmit={handleEnqueue} className="space-y-3" noValidate>
            {/* URL Input Row */}
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  ref={inputRef}
                  type="url"
                  required
                  placeholder="Cole o link do YouTube aqui..."
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className="h-11 rounded-lg border-white/10 bg-[#11131c]/90 pr-20 text-sm placeholder:text-zinc-500 focus-visible:border-white/25 focus-visible:ring-0"
                />
                <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {url ? (
                    <button
                      type="button"
                      onClick={() => {
                        activeFetchUrlRef.current = ""
                        setUrl("")
                        setVideoInfo(null)
                        setErrorMessage(null)
                        inputRef.current?.focus()
                      }}
                      className="p-1.5 text-zinc-500 hover:text-zinc-300 transition-colors"
                      title="Limpar"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handlePasteClipboard}
                      className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
                      title="Colar da área de transferência"
                    >
                      <Clipboard className="h-3.5 w-3.5" />
                      Colar
                    </button>
                  )}
                </div>
              </div>

              <Button
                type="submit"
                size="lg"
                disabled={!url.trim()}
                className={`h-11 px-5 shrink-0 transition-colors ${
                  format === "mp4"
                    ? "bg-rose-600 hover:bg-rose-500 text-white"
                    : "bg-violet-600 hover:bg-violet-500 text-white"
                }`}
              >
                Baixar {format.toUpperCase()}
              </Button>
            </div>

            {/* Colored Toggle Controls Row: Format (.MP4 / .MP3) + Quality */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              {/* Format Toggle with Distinct Accents */}
              <div className="inline-flex rounded-lg bg-[#11131c]/90 p-1 border border-white/10 gap-1">
                <button
                  type="button"
                  onClick={() => setFormat("mp4")}
                  className={`flex items-center gap-1.5 rounded-md px-3.5 py-1 text-xs font-medium transition-all ${
                    format === "mp4"
                      ? "bg-rose-600 text-white shadow-sm shadow-rose-600/30"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
                  }`}
                >
                  <Video className="h-3.5 w-3.5" />
                  MP4
                </button>
                <button
                  type="button"
                  onClick={() => setFormat("mp3")}
                  className={`flex items-center gap-1.5 rounded-md px-3.5 py-1 text-xs font-medium transition-all ${
                    format === "mp3"
                      ? "bg-violet-600 text-white shadow-sm shadow-violet-600/30"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
                  }`}
                >
                  <Music className="h-3.5 w-3.5" />
                  MP3
                </button>
              </div>

              {/* Quality Toggle Pills with Accent Highlights (Descending Order) */}
              {format === "mp4" ? (
                <div className="inline-flex rounded-lg bg-[#11131c]/90 p-1 border border-white/10 gap-1">
                  {[
                    { id: "best", label: "Máx" },
                    { id: "1080", label: "1080p" },
                    { id: "720", label: "720p" },
                    { id: "480", label: "480p" },
                  ].map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setVideoQuality(q.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all border ${
                        videoQuality === q.id
                          ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                          : "border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="inline-flex rounded-lg bg-[#11131c]/90 p-1 border border-white/10 gap-1">
                  {[
                    { id: "0", label: "320 kbps" },
                    { id: "5", label: "192 kbps" },
                  ].map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setAudioQuality(q.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all border ${
                        audioQuality === q.id
                          ? "bg-violet-500/20 text-violet-300 border-violet-500/40"
                          : "border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </form>

          {/* Compact Subtle Preview (when URL is pasted) */}
          {(isFetchingInfo || videoInfo) && (
            <div className="flex items-center gap-3 border-t border-zinc-800/60 pt-3">
              {isFetchingInfo && !videoInfo ? (
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-400" />
                  <span>Carregando informações do vídeo...</span>
                </div>
              ) : videoInfo ? (
                <>
                  <img
                    src={videoInfo.thumbnail}
                    alt=""
                    className="h-10 w-16 shrink-0 rounded object-cover bg-zinc-900"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-zinc-200">
                      {videoInfo.title}
                    </p>
                    <p className="truncate text-[11px] text-zinc-500">
                      {videoInfo.uploader}
                      {videoInfo.durationString ? ` • ${videoInfo.durationString}` : ""}
                    </p>
                  </div>
                </>
              ) : null}
            </div>
          )}

          {errorMessage && (
            <div className="flex items-center gap-2 text-xs text-rose-400 pt-1">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}
        </section>

        {/* Clean Queue Section */}
        <section className="flex-1 flex flex-col gap-3 min-h-0">
          {queue.length > 0 && (
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setFilter("all")}
                  className={`rounded-md px-2.5 py-1 font-medium border transition-colors ${
                    filter === "all"
                      ? "bg-zinc-800 text-zinc-100 border-zinc-700"
                      : "border-transparent text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  Todos ({queue.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter("active")}
                  className={`rounded-md px-2.5 py-1 font-medium border transition-colors ${
                    filter === "active"
                      ? "bg-rose-500/20 text-rose-300 border-rose-500/35"
                      : "border-transparent text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  Ativos ({activeCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter("completed")}
                  className={`rounded-md px-2.5 py-1 font-medium border transition-colors ${
                    filter === "completed"
                      ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/35"
                      : "border-transparent text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  Concluídos ({completedCount})
                </button>
              </div>

              {queue.some(
                (it) =>
                  it.status === "completed" ||
                  it.status === "cancelled" ||
                  it.status === "error"
              ) && (
                <button
                  type="button"
                  onClick={async () => {
                    const rem = await ClearCompleted()
                    setQueue(rem || [])
                  }}
                  className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
                >
                  Limpar concluídos
                </button>
              )}
            </div>
          )}

          {filteredQueue.length === 0 ? (
            <div className="flex-1 flex items-center justify-center rounded-xl border border-dashed border-white/10 bg-[#161925]/50 py-14 text-center">
              <p className="text-xs text-zinc-400">
                {queue.length === 0
                  ? "Nenhum download na fila"
                  : "Nenhum item neste filtro"}
              </p>
            </div>
          ) : (
            <div className="space-y-2 overflow-y-auto pr-1">
              {filteredQueue.map((item) => {
                const isActive =
                  item.status === "queued" ||
                  item.status === "fetching" ||
                  item.status === "downloading" ||
                  item.status === "converting"

                return (
                  <div
                    key={item.id}
                    className="group relative overflow-hidden rounded-xl border border-white/10 bg-[#1a1d29]/85 backdrop-blur-md px-3.5 py-2.5 transition-colors hover:border-white/20 shadow-md shadow-black/15"
                  >
                    <div className="flex items-center justify-between gap-3">
                      {/* Left: Thumbnail + Title & Subtle Meta */}
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {item.thumbnail ? (
                          <img
                            src={item.thumbnail}
                            alt=""
                            className="h-9 w-14 shrink-0 rounded object-cover bg-zinc-900"
                          />
                        ) : (
                          <div
                            className={`flex h-9 w-14 shrink-0 items-center justify-center rounded ${
                              item.format === "mp4"
                                ? "bg-rose-500/15 text-rose-400"
                                : "bg-violet-500/15 text-violet-400"
                            }`}
                          >
                            {item.format === "mp4" ? (
                              <Video className="h-4 w-4" />
                            ) : (
                              <Music className="h-4 w-4" />
                            )}
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-zinc-100">
                            {item.title}
                          </p>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-zinc-500">
                            <span
                              className={`uppercase font-semibold ${
                                item.format === "mp4"
                                  ? "text-rose-400"
                                  : "text-violet-400"
                              }`}
                            >
                              {item.format}
                            </span>
                            <span>•</span>
                            <span>{item.qualityLabel}</span>

                            {isActive && (
                              <>
                                <span>•</span>
                                <span className="text-zinc-300">
                                  {item.status === "queued"
                                    ? "Na fila"
                                    : item.status === "fetching"
                                    ? "Preparando..."
                                    : item.status === "converting"
                                    ? "Finalizando..."
                                    : `${Math.round(item.percent || 0)}%`}
                                </span>
                                {item.speed && (
                                  <span className="font-mono text-zinc-500">
                                    ({item.speed})
                                  </span>
                                )}
                              </>
                            )}

                            {item.status === "completed" && (
                              <>
                                <span>•</span>
                                <span className="text-emerald-400 flex items-center gap-1">
                                  <Check className="h-3 w-3" /> Concluído
                                </span>
                              </>
                            )}

                            {item.status === "cancelled" && (
                              <>
                                <span>•</span>
                                <span className="text-zinc-500">Cancelado</span>
                              </>
                            )}

                            {item.status === "error" && (
                              <>
                                <span>•</span>
                                <span className="text-rose-400 truncate">
                                  {item.errorMessage || "Erro"}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Minimalist Actions */}
                      <div className="flex items-center gap-1 shrink-0">
                        {isActive && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => CancelQueueItem(item.id)}
                            title="Cancelar"
                            className="text-zinc-400 hover:text-rose-400"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        )}

                        {(item.status === "error" ||
                          item.status === "cancelled") && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => RetryQueueItem(item.id)}
                            title="Tentar novamente"
                            className="text-zinc-400 hover:text-zinc-100"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </Button>
                        )}

                        {item.status === "error" && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() =>
                              setReportTarget({
                                source: "Downloader",
                                errorMessage: item.errorMessage || item.detail,
                                context: `URL: ${item.url} | Formato: ${item.format.toUpperCase()} (${item.qualityLabel || item.quality})`,
                              })
                            }
                            title="Reportar este erro"
                            className="text-rose-400/80 hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Bug className="h-4 w-4" />
                          </Button>
                        )}

                        {!isActive && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={async () => {
                              await RemoveQueueItem(item.id)
                              setQueue((prev) =>
                                prev.filter((it) => it.id !== item.id)
                              )
                            }}
                            title="Remover da lista"
                            className="text-zinc-500 hover:text-zinc-200"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Thin Bottom Progress Line when active */}
                    {isActive && (
                      <div className="mt-2">
                        <Progress value={item.percent} />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>
        </>
        )}
      </div>
      </div>
      <ErrorReportModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
      />
    </div>
  )
}

export default App
