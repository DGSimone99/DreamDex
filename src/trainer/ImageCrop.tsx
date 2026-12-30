import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { Icon } from '../ui/icons';
import { ModalShell } from '../ui/ModalShell';
import { useEscape } from '../ui/useEscape';
import { cropToBlobs, type CropBox } from './crop';

/** Il riquadro di lavoro e il quadrato dentro (in px del riquadro; sul telefono il CSS lo rimpicciolisce tutto insieme). */
const STAGE = 360;
const BOX = 280;
const EDGE = (STAGE - BOX) / 2;
const MAX_ZOOM = 4;

type View = { scale: number; x: number; y: number };

/** L'immagine deve coprire sempre tutto il quadrato. */
function clamp(view: View, w: number, h: number): View {
  const min = BOX / Math.min(w, h);
  const scale = Math.min(Math.max(view.scale, min), min * MAX_ZOOM);
  const x = Math.min(EDGE, Math.max(EDGE + BOX - w * scale, view.x));
  const y = Math.min(EDGE, Math.max(EDGE + BOX - h * scale, view.y));
  return { scale, x, y };
}

/** Il quadrato scelto in pixel dell'immagine. */
const boxOf = (view: View): CropBox => ({ x: (EDGE - view.x) / view.scale, y: (EDGE - view.y) / view.scale, size: BOX / view.scale });

/** L'immagine come si vedrà in un riquadro di `side` px (anteprime Pagina e Barra). */
function Preview({ src, view, w, h, side, className }: { src: string; view: View; w: number; h: number; side: number; className: string }) {
  const k = side / BOX;
  const style: CSSProperties = { width: w * view.scale * k, height: h * view.scale * k, left: (view.x - EDGE) * k, top: (view.y - EDGE) * k };
  return <span className={`p ${className}`}><img src={src} alt="" style={style} draggable={false} /></span>;
}

/**
 * Scegli la parte da mostrare: si trascina l'immagine sotto il quadrato (mouse, dito, frecce), si ingrandisce (cursore o
 * rotella), le anteprime mostrano pagina e barra. Un file che non è un'immagine lo dice senza chiudere la finestra.
 */
export function ImageCrop({ file, onDone, onOther, onClose }: {
  file: File;
  onDone: (blobs: { site: Blob; preview: Blob }) => Promise<MessageKey | null>;
  /** "Un'altra": si sceglie un altro file. */
  onOther: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const img = useRef<HTMLImageElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const isImage = file.type.startsWith('image/');
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!isImage) return;
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file, isImage]);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [broken, setBroken] = useState(!isImage);
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; view: View; k: number } | null>(null);
  useEscape(onClose);
  useEffect(() => { stage.current?.focus({ preventScroll: true }); }, []);

  const onLoad = () => {
    const el = img.current;
    if (!el || !el.naturalWidth || !el.naturalHeight) { setBroken(true); return; }
    const w = el.naturalWidth, h = el.naturalHeight;
    const scale = BOX / Math.min(w, h);
    setSize({ w, h });
    setView(clamp({ scale, x: (STAGE - w * scale) / 2, y: (STAGE - h * scale) / 2 }, w, h));
  };
  const set = (next: View) => { if (size) setView(clamp(next, size.w, size.h)); };
  /** Ingrandire tenendo fermo il centro del quadrato. */
  const zoomTo = (scale: number) => {
    const c = STAGE / 2;
    set({ scale, x: c - ((c - view.x) / view.scale) * scale, y: c - ((c - view.y) / view.scale) * scale });
  };
  const min = size ? BOX / Math.min(size.w, size.h) : 1;
  const zoom = size ? view.scale / min : 1;

  const onPointerDown = (e: PointerEvent) => {
    if (!size) return;
    const k = (stage.current?.getBoundingClientRect().width || STAGE) / STAGE;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, view, k };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    set({ ...d.view, x: d.view.x + (e.clientX - d.x) / d.k, y: d.view.y + (e.clientY - d.y) / d.k });
  };
  const onPointerUp = () => { drag.current = null; };
  const onWheel = (e: WheelEvent) => { if (size) zoomTo(view.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); };
  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 40 : 10;
    const move: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (move[e.key]) { e.preventDefault(); set({ ...view, x: view.x + move[e.key][0], y: view.y + move[e.key][1] }); }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomTo(view.scale * 1.1); }
    if (e.key === '-') { e.preventDefault(); zoomTo(view.scale / 1.1); }
  };
  const [error, setError] = useState<MessageKey | null>(null);
  const use = async () => {
    if (!img.current || !size || busy) return;
    setBusy(true);
    setError(null);
    try {
      setError(await onDone(await cropToBlobs(img.current, boxOf(view))));
    } catch {
      setBroken(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell className="tr-dlg crop-dlg" titleId={titleId} title={t('trainer.cropTitle')} closeLabel={t('settings.close')} onClose={onClose}>
      <div className="body">
        {broken ? (
          <p className="tr-banner warn" role="alert"><Icon name="warning" /><span>{t('trainer.cropNotImage')}</span></p>
        ) : (
          <div className="crop-wrap">
            <div ref={stage} className="crop-stage" tabIndex={0} role="group" aria-label={t('trainer.cropArea')} aria-describedby={`${titleId}-hint`}
              onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
              onWheel={onWheel} onKeyDown={onKey}>
              <img ref={img} src={src || undefined} alt="" draggable={false} onLoad={onLoad} onError={() => setBroken(true)}
                style={size ? { width: size.w * view.scale, height: size.h * view.scale, left: view.x, top: view.y } : { visibility: 'hidden' }} />
              <div className="crop-box" aria-hidden="true"><i /><i /><i /><i /></div>
            </div>
            <div className="crop-side">
              <div>
                <h4>{t('trainer.cropPreview')}</h4>
                <div className="crop-prev">
                  {size && <span className="cap"><Preview src={src} view={view} w={size.w} h={size.h} side={108} className="big" />{t('trainer.cropPage')}</span>}
                  {size && <span className="cap"><Preview src={src} view={view} w={size.w} h={size.h} side={32} className="small" />{t('trainer.cropRail')}</span>}
                </div>
              </div>
              <label className="crop-zoom">
                <span className="visually-hidden">{t('trainer.cropZoom')}</span>
                <Icon name="shrink" />
                <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={zoom} disabled={!size} onChange={e => zoomTo(min * Number(e.target.value))} />
                <Icon name="expand" />
              </label>
              <p className="crop-hint" id={`${titleId}-hint`}>{t('trainer.cropHint')}</p>
            </div>
          </div>
        )}
        <p className="crop-file"><Icon name="upload" /><span className="nm">{file.name}</span>
          <button type="button" className="tr-btn ghost" onClick={onOther}>{t('trainer.cropOther')}</button></p>
      </div>
      {error && <p className="feedback-error com-error" role="alert">{t(error)}</p>}
      <div className="confirm-actions">
        <button type="button" className="tr-btn" onClick={onClose}>{t('trainer.cancel')}</button>
        <button type="button" className="tr-btn pri" disabled={broken || !size} aria-busy={busy || undefined} onClick={() => void use()}>{t('trainer.cropUse')}</button>
      </div>
    </ModalShell>
  );
}
