import { useEffect, useRef } from "react";
import { Chart, registerables, type ChartConfiguration, type Plugin } from "chart.js";
import { useTheme } from "./theme";

Chart.register(...registerables);

interface ChartCanvasProps {
  config: ChartConfiguration;
  plugins?: Plugin[];
  className?: string;
  onClickIndex?: (index: number) => void;
}

export function ChartCanvas({ config, plugins, className, onClickIndex }: ChartCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;

    const isDark = resolvedTheme === "dark";
    const textColor = isDark ? "#c6d3cc" : "#525e58";
    const gridColor = isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(24, 32, 28, 0.08)";

    const srcOpts = (config.options || {}) as Record<string, unknown>;
    const srcScales = (srcOpts.scales || {}) as Record<string, Record<string, unknown>>;
    const nextScales: Record<string, Record<string, unknown>> = {};
    for (const [k, axis] of Object.entries(srcScales)) {
      if (!axis || typeof axis !== "object") continue;
      const ticks = { ...(axis.ticks as object), color: textColor };
      const grid =
        (axis.grid as { display?: boolean } | undefined)?.display === false
          ? axis.grid
          : { ...(axis.grid as object), color: gridColor };
      const title =
        axis.title && typeof axis.title === "object"
          ? { ...(axis.title as object), color: textColor }
          : axis.title;
      nextScales[k] = { ...axis, ticks, grid, title };
    }

    const srcPlugins = (srcOpts.plugins || {}) as Record<string, Record<string, unknown>>;
    const nextPlugins: Record<string, unknown> = { ...srcPlugins };
    if (srcPlugins.legend && srcPlugins.legend.display !== false) {
      const labels = (srcPlugins.legend.labels || {}) as Record<string, unknown>;
      nextPlugins.legend = { ...srcPlugins.legend, labels: { ...labels, color: textColor } };
    } else if (!srcPlugins.legend) {
      nextPlugins.legend = { labels: { color: textColor } };
    }

    const nextOptions: Record<string, unknown> = {
      ...srcOpts,
      plugins: nextPlugins,
      scales: nextScales,
    };

    if (onClickIndex) {
      nextOptions.onClick = (_ev: unknown, els: Array<{ index: number }>) => {
        if (els.length) onClickIndex(els[0].index);
      };
    }

    const chart = new Chart(cv, {
      ...config,
      options: nextOptions as ChartConfiguration["options"],
      plugins,
    });
    return () => {
      chart.destroy();
    };
  }, [config, plugins, resolvedTheme, onClickIndex]);

  return <canvas ref={canvasRef} className={className} />;
}
