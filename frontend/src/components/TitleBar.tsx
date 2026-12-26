import React, { useEffect, useState } from "react"
import { Minus, Square, Copy, X, Bug } from "lucide-react"
import appIcon from "../assets/images/cab-vinyl-icon.png"
import {
  WindowMinimise,
  WindowToggleMaximise,
  WindowIsMaximised,
  Quit,
} from "../../wailsjs/runtime/runtime"

interface TitleBarProps {
  onReportError?: () => void
}

export function TitleBar({ onReportError }: TitleBarProps) {
  const [isMaximised, setIsMaximised] = useState(false)

  useEffect(() => {
    const syncState = () => {
      WindowIsMaximised()
        .then((val) => setIsMaximised(Boolean(val)))
        .catch(() => {})
    }
    syncState()
    window.addEventListener("resize", syncState)
    return () => window.removeEventListener("resize", syncState)
  }, [])

  function handleToggleMaximise() {
    WindowToggleMaximise()
    setTimeout(() => {
      WindowIsMaximised()
        .then((val) => setIsMaximised(Boolean(val)))
        .catch(() => {})
    }, 60)
  }

  return (
    <div
      onDoubleClick={handleToggleMaximise}
      className="titlebar-drag sticky top-0 z-50 flex h-9 w-full shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#0f111a]/95 backdrop-blur-md select-none"
    >
      {/* Left: App Icon + Name */}
      <div className="flex items-center gap-2 pl-3">
        <img
          src={appIcon}
          alt="C.A.B. App"
          className="h-4 w-4 rounded object-cover pointer-events-none"
        />
        <span className="text-[11px] font-medium tracking-wide text-zinc-300">
          C.A.B. App
        </span>
      </div>

      {/* Right: Report & Window Controls */}
      <div className="titlebar-nodrag flex h-full items-center">
        {onReportError && (
          <button
            type="button"
            onClick={onReportError}
            title="Reportar um problema"
            aria-label="Reportar um problema"
            className="flex h-full items-center gap-1.5 px-3 text-[11px] text-zinc-400 hover:bg-white/[0.08] hover:text-rose-300 transition-colors"
          >
            <Bug className="h-3 w-3" />
            <span>Reportar erro</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => WindowMinimise()}
          title="Minimizar"
          aria-label="Minimizar"
          className="flex h-full w-11 items-center justify-center text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 transition-colors"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={handleToggleMaximise}
          title={isMaximised ? "Restaurar" : "Maximizar"}
          aria-label={isMaximised ? "Restaurar" : "Maximizar"}
          className="flex h-full w-11 items-center justify-center text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 transition-colors"
        >
          {isMaximised ? (
            <Copy className="h-3 w-3 rotate-180" />
          ) : (
            <Square className="h-3 w-3" />
          )}
        </button>

        <button
          type="button"
          onClick={() => Quit()}
          title="Fechar"
          aria-label="Fechar"
          className="flex h-full w-11 items-center justify-center text-zinc-400 hover:bg-rose-600 hover:text-white transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}
