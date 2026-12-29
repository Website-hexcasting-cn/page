// @hexcasting-cn/hex-editor — 交互式图片裁剪与默认显示宽度选择弹窗（基于 react-image-crop）
import React, { useEffect, useRef, useState } from 'react';
import {
  ReactCrop,
  centerCrop,
  makeAspectCrop,
  type Crop,
  type PixelCrop,
} from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import { Check, Crop as CropIcon, X } from 'lucide-react';

export interface HexImageCropModalProps {
  open: boolean;
  file: File | null;
  queueIndex?: number;
  queueTotal?: number;
  onCancel: () => void;
  onConfirm: (file: File, widthPreset: string | null) => void;
}

const ASPECT_PRESETS: Array<{ label: string; value: number | undefined }> = [
  { label: '自由', value: undefined },
  { label: '16:9', value: 16 / 9 },
  { label: '4:3', value: 4 / 3 },
  { label: '1:1', value: 1 },
];

const WIDTH_PRESETS: Array<{ label: string; value: string | null }> = [
  { label: '50%', value: '50%' },
  { label: '75%', value: '75%' },
  { label: '100%', value: null },
];

function createCenteredAspectCrop(width: number, height: number, aspect: number): Crop {
  return centerCrop(
    makeAspectCrop({ unit: '%', width: 85 }, aspect, width, height),
    width,
    height,
  );
}

async function renderCroppedPngFile(
  img: HTMLImageElement,
  pixelCrop: PixelCrop,
  sourceName: string,
): Promise<File> {
  const scaleX = img.naturalWidth / img.width;
  const scaleY = img.naturalHeight / img.height;
  const cropW = Math.max(1, Math.round(pixelCrop.width * scaleX));
  const cropH = Math.max(1, Math.round(pixelCrop.height * scaleY));
  const cropX = Math.max(0, Math.round(pixelCrop.x * scaleX));
  const cropY = Math.max(0, Math.round(pixelCrop.y * scaleY));

  const canvas = document.createElement('canvas');
  canvas.width = cropW;
  canvas.height = cropH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('裁剪图片导出失败'))),
      'image/png',
    );
  });

  const baseName = String(sourceName || 'image').replace(/\.[^.]+$/, '') || 'image';
  return new File([blob], `${baseName}.png`, { type: 'image/png' });
}

export function HexImageCropModal({
  open,
  file,
  queueIndex = 1,
  queueTotal = 1,
  onCancel,
  onConfirm,
}: HexImageCropModalProps) {
  const [imgUrl, setImgUrl] = useState<string>('');
  const [aspect, setAspect] = useState<number | undefined>(undefined);
  const [widthPreset, setWidthPreset] = useState<string | null>(null);
  const [crop, setCrop] = useState<Crop>();
  const [completedCrop, setCompletedCrop] = useState<PixelCrop>();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!open || !file) {
      setImgUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setImgUrl(url);
    setAspect(undefined);
    setWidthPreset(null);
    setCrop(undefined);
    setCompletedCrop(undefined);
    setErrorMsg('');
    return () => URL.revokeObjectURL(url);
  }, [open, file]);

  if (!open || !file) return null;

  const handleAspectChange = (nextAspect: number | undefined) => {
    setAspect(nextAspect);
    const img = imgRef.current;
    if (img && nextAspect) {
      setCrop(createCenteredAspectCrop(img.width, img.height, nextAspect));
    } else if (!nextAspect) {
      setCrop(undefined);
      setCompletedCrop(undefined);
    }
  };

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    if (aspect) {
      const { width, height } = e.currentTarget;
      setCrop(createCenteredAspectCrop(width, height, aspect));
    }
  };

  const handleCropAndInsert = async () => {
    const img = imgRef.current;
    if (!img || !completedCrop || completedCrop.width < 2 || completedCrop.height < 2) {
      onConfirm(file, widthPreset);
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const croppedFile = await renderCroppedPngFile(img, completedCrop, file.name);
      onConfirm(croppedFile, widthPreset);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="hex-ed-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="裁剪图片"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="hex-ed-modal">
        <div className="hex-ed-modal-head">
          <div className="hex-ed-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <CropIcon size={15} />
            裁剪与插入图片
            {queueTotal > 1 ? `（${queueIndex} / ${queueTotal}）` : ''}
          </div>
          <button
            type="button"
            className="hex-ed-btn is-ghost"
            onClick={onCancel}
            disabled={busy}
            aria-label="取消裁剪"
          >
            <X size={15} />
          </button>
        </div>

        <div className="hex-ed-modal-body">
          <div className="hex-ed-crop-toolbar">
            <div className="hex-ed-group">
              <span className="hex-ed-crop-label">比例</span>
              <div className="hex-ed-size-group" role="group" aria-label="裁剪比例">
                {ASPECT_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className={`hex-ed-btn${aspect === p.value ? ' is-active' : ''}`}
                    onClick={() => handleAspectChange(p.value)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="hex-ed-group">
              <span className="hex-ed-crop-label">默认宽度</span>
              <div className="hex-ed-size-group" role="group" aria-label="图片显示宽度">
                {WIDTH_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className={`hex-ed-btn${widthPreset === p.value ? ' is-active' : ''}`}
                    onClick={() => setWidthPreset(p.value)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="hex-ed-crop-stage">
            {imgUrl && (
              <ReactCrop
                crop={crop}
                onChange={(_: PixelCrop, percentCrop: Crop) => setCrop(percentCrop)}
                onComplete={(c: PixelCrop) => setCompletedCrop(c)}
                aspect={aspect}
                minWidth={16}
                minHeight={16}
              >
                <img
                  ref={imgRef}
                  src={imgUrl}
                  alt={file.name || '待裁剪图片'}
                  onLoad={handleImageLoad}
                />
              </ReactCrop>
            )}
          </div>

          {errorMsg && (
            <div style={{ fontSize: 12.5, color: 'var(--hex-iota-false)' }}>{errorMsg}</div>
          )}

          <div className="hex-ed-crop-footer">
            <span className="hex-ed-status" style={{ paddingLeft: 0 }}>
              {file.name || '粘贴的图片'} · 提交后将自动压缩为 WebP（最大宽 1600px）
            </span>
            <div className="hex-ed-group">
              <button
                type="button"
                className="hex-ed-btn"
                onClick={() => onConfirm(file, widthPreset)}
                disabled={busy}
              >
                跳过裁剪 / 直接使用
              </button>
              <button
                type="button"
                className="hex-ed-btn is-primary"
                onClick={handleCropAndInsert}
                disabled={busy}
              >
                <Check size={14} /> {busy ? '处理中…' : '裁剪并插入'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default HexImageCropModal;
