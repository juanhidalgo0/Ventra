let ctx: AudioContext | null = null;

/** Sonido de la cocina: dos tonos que suben (comanda nueva) o tres graves (no se imprimió) */
export function kitchenBeep(kind: 'new' | 'error') {
  try {
    ctx = ctx || new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const notes = kind === 'new' ? [880, 1175] : [330, 330, 330];
    notes.forEach((f, i) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain();
      const t = ctx!.currentTime + i * 0.2;
      o.type = kind === 'new' ? 'sine' : 'square';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(kind === 'new' ? 0.5 : 0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.connect(g).connect(ctx!.destination);
      o.start(t);
      o.stop(t + 0.2);
    });
  } catch { /* sin sonido */ }
}
