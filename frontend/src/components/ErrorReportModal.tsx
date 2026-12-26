import React, { useState } from "react"
import { X, Send, Check, AlertCircle, Loader2, Save, Bug } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ReportError, SaveErrorReportToDesktop } from "../../wailsjs/go/main/App"

export interface ErrorReportTarget {
  source: "Downloader" | "Video Maker" | "Geral"
  errorMessage: string
  context?: string
}

interface ErrorReportModalProps {
  target: ErrorReportTarget | null
  onClose: () => void
}

export function ErrorReportModal({ target, onClose }: ErrorReportModalProps) {
  const [userMessage, setUserMessage] = useState("")
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle")
  const [feedback, setFeedback] = useState("")

  if (!target) return null

  async function handleSend() {
    if (!target || status === "sending") return
    setStatus("sending")
    setFeedback("")
    try {
      await ReportError({
        source: target.source,
        userMessage: userMessage.trim(),
        errorMessage: target.errorMessage || "Erro não especificado pelo usuário.",
        context: target.context || "",
      })
      setStatus("sent")
      setFeedback("Pronto! O erro foi enviado com sucesso.")
    } catch (err: any) {
      setStatus("error")
      setFeedback(
        typeof err === "string"
          ? err
          : err?.message || "Não foi possível enviar o relatório agora."
      )
    }
  }

  async function handleSaveOffline() {
    if (!target) return
    try {
      const savedPath = await SaveErrorReportToDesktop({
        source: target.source,
        userMessage: userMessage.trim(),
        errorMessage: target.errorMessage || "Erro não especificado pelo usuário.",
        context: target.context || "",
      })
      setFeedback(`Salvo na Área de Trabalho: ${savedPath.split(/[/\\]/).pop()}`)
    } catch {
      setFeedback("Não foi possível salvar o arquivo na Área de Trabalho.")
    }
  }

  function handleClose() {
    setUserMessage("")
    setStatus("idle")
    setFeedback("")
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#1a1d29] p-5 shadow-2xl space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/15 text-rose-400">
              <Bug className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Reportar problema
              </h2>
              <p className="text-[11px] text-zinc-400">
                Não se preocupe! Clique em enviar para avisar o que deu errado.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded p-1 text-zinc-500 hover:bg-white/5 hover:text-zinc-200 transition-colors"
            title="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sent state */}
        {status === "sent" ? (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-center space-y-2">
            <Check className="mx-auto h-6 w-6 text-emerald-400" />
            <p className="text-sm font-medium text-emerald-300">
              Pronto! Aviso enviado com sucesso.
            </p>
            <p className="text-xs text-zinc-400">
              Obrigado por avisar — o problema será analisado assim que possível.
            </p>
            <Button
              type="button"
              onClick={handleClose}
              className="mt-2 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium px-5"
            >
              Fechar
            </Button>
          </div>
        ) : (
          <>
            {/* Optional note */}
            <div className="space-y-1.5">
              <label
                htmlFor="err-user-msg"
                className="text-xs font-medium text-zinc-300"
              >
                Quer contar o que aconteceu? <span className="text-zinc-500 font-normal">(opcional)</span>
              </label>
              <textarea
                id="err-user-msg"
                rows={3}
                disabled={status === "sending"}
                value={userMessage}
                onChange={(e) => setUserMessage(e.target.value)}
                placeholder="Ex.: Colei o link e deu erro na metade..."
                className="w-full rounded-lg border border-white/10 bg-[#11131c]/90 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-white/25 focus:outline-none resize-none"
              />
            </div>

            {/* Subtle error summary */}
            {target.errorMessage && (
              <div className="rounded-lg border border-white/5 bg-[#11131c]/70 px-3 py-2 space-y-0.5">
                <div className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                  Detalhes anexados automaticamente ({target.source})
                </div>
                <p className="text-[11px] font-mono text-zinc-400 line-clamp-2 break-all">
                  {target.errorMessage}
                </p>
              </div>
            )}

            {/* Error / Offline feedback */}
            {feedback && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                  status === "error"
                    ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                    : "border-white/10 bg-white/5 text-zinc-300"
                }`}
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>{feedback}</span>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleSaveOffline}
                disabled={status === "sending"}
                className="h-9 text-xs text-zinc-400 hover:text-zinc-200"
                title="Salva um arquivo .txt na Área de Trabalho se estiver sem internet"
              >
                <Save className="h-3.5 w-3.5 mr-1.5" />
                Salvar arquivo
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClose}
                  disabled={status === "sending"}
                  className="h-9 text-xs text-zinc-400 hover:text-zinc-100"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  onClick={handleSend}
                  disabled={status === "sending"}
                  className="h-9 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium px-4"
                >
                  {status === "sending" ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                      Enviando...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5 mr-1.5" />
                      Enviar erro
                    </>
                  )}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
