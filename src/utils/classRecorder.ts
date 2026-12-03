export interface ClassRecorderOptions {
  getCompositeElements: () => {
    pdfCanvas: HTMLCanvasElement | null;
    drawCanvas: HTMLCanvasElement | null;
    liveCanvas: HTMLCanvasElement | null;
    refCanvas: HTMLCanvasElement | null;
  };
  onTick?: (elapsedSec: number) => void;
  onStop?: (savedFilename: string | null, errorMsg?: string) => void;
}

export class ClassVideoRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private stream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private compositeCanvas: HTMLCanvasElement;
  private rafId: number | null = null;
  private timerId: number | null = null;
  private startedAt = 0;
  private accumulatedMs = 0;
  private paused = false;
  private opts: ClassRecorderOptions;
  private lastDrawAt = 0;
  private mimeType = 'video/webm';

  constructor(opts: ClassRecorderOptions) {
    this.opts = opts;
    this.compositeCanvas = document.createElement('canvas');
    this.compositeCanvas.width = 1280;
    this.compositeCanvas.height = 720;
  }

  private drawFrame = () => {
    const now = performance.now();
    if (!this.paused && now - this.lastDrawAt >= 33) {
      this.lastDrawAt = now;
      const ctx = this.compositeCanvas.getContext('2d');
      if (ctx) {
        const W = this.compositeCanvas.width;
        const H = this.compositeCanvas.height;
        ctx.fillStyle = '#0c0f16';
        ctx.fillRect(0, 0, W, H);

        const {
          pdfCanvas,
          drawCanvas,
          liveCanvas,
          refCanvas,
        } = this.opts.getCompositeElements();

        const drawIntoBox = (
          bx: number,
          by: number,
          bw: number,
          bh: number,
          canvases: Array<HTMLCanvasElement | null>
        ) => {
          const primary = canvases.find((c) => c && c.width > 0 && c.height > 0);
          if (!primary) return;
          const aspect = primary.width / primary.height;
          let dw = bw;
          let dh = dw / aspect;
          if (dh > bh) {
            dh = bh;
            dw = dh * aspect;
          }
          const dx = bx + (bw - dw) / 2;
          const dy = by + (bh - dh) / 2;
          for (const c of canvases) {
            if (c && c.width > 0 && c.height > 0) {
              ctx.drawImage(c, dx, dy, dw, dh);
            }
          }
        };

        if (refCanvas && refCanvas.width > 0) {
          const leftW = Math.round(W * 0.45);
          drawIntoBox(8, 8, leftW - 12, H - 16, [refCanvas]);
          drawIntoBox(leftW + 4, 8, W - leftW - 12, H - 16, [pdfCanvas, drawCanvas, liveCanvas]);
        } else {
          drawIntoBox(8, 8, W - 16, H - 16, [pdfCanvas, drawCanvas, liveCanvas]);
        }
      }
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.rafId = requestAnimationFrame(this.drawFrame);
    }
  };

  async start(): Promise<{ hasAudio: boolean }> {
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('Class recording is not supported in this browser.');
    }

    let hasAudio = false;
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        hasAudio = true;
      }
    } catch {
      hasAudio = false;
    }

    const canvasStream = this.compositeCanvas.captureStream(30);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    if (this.micStream) {
      tracks.push(...this.micStream.getAudioTracks());
    }
    this.stream = new MediaStream(tracks);

    const candidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4',
    ];
    this.mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

    this.chunks = [];
    this.mediaRecorder = this.mimeType
      ? new MediaRecorder(this.stream, { mimeType: this.mimeType })
      : new MediaRecorder(this.stream);

    this.mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.mediaRecorder.onstop = () => {
      this.cleanupStreams();
      const blobType = this.mediaRecorder?.mimeType || this.mimeType || 'video/webm';
      const ext = blobType.includes('mp4') ? 'mp4' : 'webm';
      if (this.chunks.length === 0) {
        this.opts.onStop?.(null, 'No video frames were captured.');
        return;
      }
      const blob = new Blob(this.chunks, { type: blobType });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const filename = `Aaj_to_Kal_Class_${stamp}.${ext}`;
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      this.opts.onStop?.(filename);
    };

    this.accumulatedMs = 0;
    this.paused = false;
    this.startedAt = Date.now();
    this.mediaRecorder.start(1000);
    this.rafId = requestAnimationFrame(this.drawFrame);
    this.timerId = window.setInterval(() => {
      const activeMs = this.paused ? 0 : Date.now() - this.startedAt;
      this.opts.onTick?.(Math.floor((this.accumulatedMs + activeMs) / 1000));
    }, 500);

    return { hasAudio };
  }

  pause(): void {
    if (!this.mediaRecorder || this.mediaRecorder.state !== 'recording' || this.paused) return;
    this.accumulatedMs += Date.now() - this.startedAt;
    this.paused = true;
    try {
      this.mediaRecorder.pause();
    } catch {
      // ignore
    }
  }

  resume(): void {
    if (!this.mediaRecorder || !this.paused) return;
    this.startedAt = Date.now();
    this.paused = false;
    try {
      if (this.mediaRecorder.state === 'paused') {
        this.mediaRecorder.resume();
      }
    } catch {
      // ignore
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  stop(): void {
    this.paused = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    } else {
      this.cleanupStreams();
    }
  }

  private cleanupStreams(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.micStream = null;
  }
}
