export default function LoadingOverlay({ progress, label }: { progress: number; label: string }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-ink">
      <div className="font-display text-6xl tracking-wider gold-text">RING KING</div>
      <div className="mt-1 font-cond text-sm font-bold uppercase tracking-[0.5em] text-white/50">{label}…</div>
      <div className="mt-6 h-1.5 w-72 overflow-hidden rounded bg-white/10">
        <div className="h-full bg-gold transition-[width] duration-300" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
    </div>
  );
}
