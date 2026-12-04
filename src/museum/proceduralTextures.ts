import * as THREE from 'three';

function applyTextureDefaults(
  tex: THREE.CanvasTexture,
  maxAnisotropy: number,
  isColor = true,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Warm dark-walnut herringbone parquet floor + satin roughness map
 * matching the architectural museum floor in the reference image.
 */
export function createHerringboneParquetTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  ctx.fillStyle = '#24160D';
  ctx.fillRect(0, 0, size, size);

  rctx.fillStyle = '#7A7A7A';
  rctx.fillRect(0, 0, size, size);

  const plankW = 64;
  const plankH = 16;
  const tones = [
    [48, 29, 17],
    [38, 23, 14],
    [58, 35, 21],
    [32, 19, 11],
    [44, 27, 16],
  ];

  let idx = 0;
  for (let row = -4; row < size / plankH + 6; row++) {
    for (let col = -4; col < size / plankW + 6; col++) {
      const baseX = col * plankW;
      const baseY = row * plankH;
      const even = (row + col) % 2 === 0;
      const [r, g, b] = tones[idx % tones.length];
      idx++;

      const drawPlank = (
        c: CanvasRenderingContext2D,
        fill: string,
        stroke: string,
        x: number,
        y: number,
        angle: number,
      ) => {
        c.save();
        c.translate(x, y);
        c.rotate(angle);
        c.fillStyle = fill;
        c.fillRect(0, 0, plankW - 1.5, plankH - 1.5);
        c.strokeStyle = stroke;
        c.lineWidth = 1.5;
        c.strokeRect(0, 0, plankW - 1.5, plankH - 1.5);
        c.restore();
      };

      const angle = even ? Math.PI / 4 : -Math.PI / 4;
      const ox = baseX + (even ? 0 : plankW * 0.35);
      const oy = baseY;

      drawPlank(
        ctx,
        `rgb(${r}, ${g}, ${b})`,
        'rgba(12, 7, 4, 0.8)',
        ox,
        oy,
        angle,
      );

      // Subtle wood grain lines
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(angle);
      ctx.fillStyle = 'rgba(16, 9, 5, 0.26)';
      ctx.fillRect(4, 4, plankW - 10, 2);
      ctx.fillStyle = 'rgba(98, 62, 36, 0.14)';
      ctx.fillRect(6, 10, plankW - 14, 1.5);
      ctx.restore();

      const roughShade = 104 + ((idx * 17) % 42);
      drawPlank(
        rctx,
        `rgb(${roughShade}, ${roughShade}, ${roughShade})`,
        '#CFCFCF',
        ox,
        oy,
        angle,
      );
    }
  }

  return {
    map: applyTextureDefaults(new THREE.CanvasTexture(colorCanvas), maxAnisotropy, true, 8, 16),
    roughnessMap: applyTextureDefaults(
      new THREE.CanvasTexture(roughCanvas),
      maxAnisotropy,
      false,
      8,
      16,
    ),
  };
}

/**
 * Painted architectural gallery plaster wall with subtle brush/mineral variation.
 */
export function createPaintedWallTexture(
  baseHex: string,
  maxAnisotropy: number,
  repeatX = 4,
  repeatY = 2,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 600; i++) {
    const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const ry = ((Math.cos(i * 78.233) * 29183.719) % 1 + 1) % 1;
    const x = rx * size;
    const y = ry * size;
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(255, 255, 255, 0.022)' : 'rgba(0, 0, 0, 0.032)';
    ctx.fillRect(x, y, 4, 4);
  }

  return applyTextureDefaults(
    new THREE.CanvasTexture(canvas),
    maxAnisotropy,
    true,
    repeatX,
    repeatY,
  );
}

/**
 * Tall arched sunset window texture with warm amber/rose twilight sky and dark mullions.
 */
export function createSunsetWindowTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Outer stone / bronze arch silhouette mask
  const drawArchPath = (pad: number) => {
    const left = pad;
    const right = w - pad;
    const radius = (right - left) / 2;
    const archCenterY = pad + radius;
    ctx.beginPath();
    ctx.moveTo(left, h - pad);
    ctx.lineTo(left, archCenterY);
    ctx.arc(w / 2, archCenterY, radius, Math.PI, 0, false);
    ctx.lineTo(right, h - pad);
    ctx.closePath();
  };

  // Dark bronze window frame outer edge
  drawArchPath(8);
  ctx.fillStyle = '#1D1B1A';
  ctx.fill();

  // Clip interior sky glass
  ctx.save();
  drawArchPath(26);
  ctx.clip();

  const skyGrad = ctx.createLinearGradient(0, 40, 0, h - 40);
  skyGrad.addColorStop(0.0, '#4E5C7C'); // twilight indigo-violet
  skyGrad.addColorStop(0.28, '#9A788E'); // dusty mauve
  skyGrad.addColorStop(0.55, '#DF9874'); // warm sunset salmon
  skyGrad.addColorStop(0.78, '#F6C77E'); // golden amber glow
  skyGrad.addColorStop(1.0, '#FFE4AA'); // horizon light
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Soft distant cloud wisps
  for (let i = 0; i < 6; i++) {
    const cy = 240 + i * 95;
    const grad = ctx.createRadialGradient(
      w * (0.3 + (i % 2) * 0.35),
      cy,
      10,
      w * 0.5,
      cy,
      210,
    );
    grad.addColorStop(0, 'rgba(255, 224, 178, 0.35)');
    grad.addColorStop(1, 'rgba(255, 224, 178, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, cy - 80, w, 160);
  }

  // Dark metallic window grid mullions
  ctx.strokeStyle = '#201D1B';
  ctx.lineWidth = 14;

  // Vertical mullions
  for (const vx of [w * 0.34, w * 0.66]) {
    ctx.beginPath();
    ctx.moveTo(vx, 0);
    ctx.lineTo(vx, h);
    ctx.stroke();
  }

  // Horizontal transoms
  for (const hy of [270, 460, 650, 840]) {
    ctx.beginPath();
    ctx.moveTo(0, hy);
    ctx.lineTo(w, hy);
    ctx.stroke();
  }

  // Inner arch tracery
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(w / 2, 265, 130, Math.PI, 0, false);
  ctx.stroke();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Tufted dark espresso leather texture for museum gallery benches.
 */
export function createLeatherTuftTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1E1612';
  ctx.fillRect(0, 0, size, size);

  const step = 64;
  for (let y = 0; y <= size; y += step) {
    for (let x = 0; x <= size; x += step) {
      // Soft pillow swell around diamond tuft
      const grad = ctx.createRadialGradient(
        x + step / 2,
        y + step / 2,
        4,
        x + step / 2,
        y + step / 2,
        step * 0.6,
      );
      grad.addColorStop(0, '#2C2019');
      grad.addColorStop(1, '#17100C');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, step, step);
    }
  }

  // Tuft crease lines & buttons
  ctx.strokeStyle = 'rgba(8, 5, 3, 0.72)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= size; y += step) {
    for (let x = 0; x <= size; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + step, y + step);
      ctx.moveTo(x + step, y);
      ctx.lineTo(x, y + step);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0D0907';
      ctx.fill();
    }
  }

  return applyTextureDefaults(new THREE.CanvasTexture(canvas), maxAnisotropy, true, 3, 1);
}

export function createWalnutWoodTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#3E2A1C';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 3) {
    const shade = Math.sin(y * 0.12) * 8;
    ctx.fillStyle = `rgb(${62 + shade}, ${42 + shade * 0.7}, ${28 + shade * 0.5})`;
    ctx.fillRect(0, y, size, 2);
  }

  return applyTextureDefaults(new THREE.CanvasTexture(canvas), maxAnisotropy, true, 2, 1);
}

/**
 * Architectural header signage on North wall ("EXPOSICIÓN PERMANENTE").
 */
export function createExhibitionHeaderTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 1024, 160);
  ctx.fillStyle = '#E8D6B5';
  ctx.font = '500 54px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(232, 214, 181, 0.35)';
  ctx.shadowBlur = 14;
  ctx.fillText(text, 512, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.5,
  );
  grad.addColorStop(0, 'rgba(8, 6, 4, 0.62)');
  grad.addColorStop(0.55, 'rgba(8, 6, 4, 0.25)');
  grad.addColorStop(1, 'rgba(8, 6, 4, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Subtle cream/ivory museum wall card beside each framed photograph (matching reference image).
 */
export function createPlaqueTexture(indexText: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#EFE9DE';
  ctx.fillRect(0, 0, 384, 256);

  ctx.strokeStyle = '#C8BDA9';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 372, 244);

  ctx.fillStyle = '#8C6B3B';
  ctx.font = '600 32px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(indexText, 28, 66);

  ctx.fillStyle = '#1E1914';
  ctx.font = '600 34px "Cormorant Garamond", Georgia, serif';
  const clipped = subtitle.length > 22 ? `${subtitle.slice(0, 20)}…` : subtitle;
  ctx.fillText(clipped, 28, 128);

  ctx.fillStyle = '#6E6458';
  ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Toca para ampliar', 28, 198);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createEmptyShelfTexture(slotNumber: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 640, 480);
  grad.addColorStop(0, '#F3EEE6');
  grad.addColorStop(1, '#E3D9CB');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 640, 480);

  ctx.strokeStyle = '#C4B7A4';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, 568, 408);

  ctx.fillStyle = '#8C7A62';
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`ESTANTE ${String(slotNumber).padStart(2, '0')}`, 320, 198);

  ctx.fillStyle = '#2B251E';
  ctx.font = '600 38px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('Espacio Curatorial Disponible', 320, 254);

  ctx.fillStyle = '#736555';
  ctx.font = '400 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Agrega una fotografía o video desde el Panel Admin', 320, 304);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createVideoPosterTexture(slotNumber: number, title: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 640, 480);
  grad.addColorStop(0, '#1B1917');
  grad.addColorStop(1, '#2D251D');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 640, 480);

  ctx.strokeStyle = '#B8955A';
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 28, 584, 424);

  ctx.beginPath();
  ctx.arc(320, 210, 52, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(217, 185, 126, 0.16)';
  ctx.fill();
  ctx.strokeStyle = '#D9B97E';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(306, 184);
  ctx.lineTo(348, 210);
  ctx.lineTo(306, 236);
  ctx.closePath();
  ctx.fillStyle = '#F5EFE6';
  ctx.fill();

  ctx.fillStyle = '#D9B97E';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`VIDEO · ESTANTE ${String(slotNumber).padStart(2, '0')}`, 320, 314);

  ctx.fillStyle = '#F5EFE6';
  ctx.font = '600 32px "Cormorant Garamond", Georgia, serif';
  const clipped = title.length > 32 ? `${title.slice(0, 30)}…` : title;
  ctx.fillText(clipped, 320, 362);

  ctx.fillStyle = '#A89B8C';
  ctx.font = '400 16px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Toca para reproducir en sala', 320, 404);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draws a photo or video frame centered with aspect-fit inside an ivory gallery mat
 * so both vertical portrait and horizontal landscape works look crisp without stretching.
 */
export function createContainedExhibitTexture(
  source: HTMLImageElement | HTMLVideoElement,
  isVideo: boolean,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 700;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm museum passe-partout mat background
  ctx.fillStyle = '#EFE9DE';
  ctx.fillRect(0, 0, w, h);

  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth || 640
      : source.naturalWidth || source.width || 640;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight || 480
      : source.naturalHeight || source.height || 480;

  const pad = 28;
  const availW = w - pad * 2;
  const availH = h - pad * 2;
  const scale = Math.min(availW / Math.max(1, srcW), availH / Math.max(1, srcH));
  const drawW = Math.round(srcW * scale);
  const drawH = Math.round(srcH * scale);
  const drawX = Math.round((w - drawW) / 2);
  const drawY = Math.round((h - drawH) / 2);

  // Subtle drop shadow behind artwork inside mat
  ctx.save();
  ctx.shadowColor = 'rgba(18, 14, 10, 0.28)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#181410';
  ctx.fillRect(drawX, drawY, drawW, drawH);
  ctx.restore();

  ctx.drawImage(source, drawX, drawY, drawW, drawH);

  // Crisp inner hairline frame edge
  ctx.strokeStyle = 'rgba(42, 34, 26, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(drawX, drawY, drawW, drawH);

  if (isVideo) {
    const cx = drawX + drawW / 2;
    const cy = drawY + drawH / 2;
    const rad = Math.min(48, Math.max(30, Math.min(drawW, drawH) * 0.14));

    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(18, 15, 12, 0.62)';
    ctx.fill();
    ctx.strokeStyle = '#E8D09B';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - rad * 0.28, cy - rad * 0.42);
    ctx.lineTo(cx + rad * 0.48, cy);
    ctx.lineTo(cx - rad * 0.28, cy + rad * 0.42);
    ctx.closePath();
    ctx.fillStyle = '#F7F3EB';
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pure-black screen standby texture for the 100% dark Sala Negra.
 * Only the subtle golden hairline & centered typography glow in total darkness.
 */
export function createCinemaStandbyTexture(hasVideo: boolean, title: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 576;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#040405';
  ctx.fillRect(0, 0, 1024, 576);

  ctx.strokeStyle = 'rgba(217, 185, 126, 0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, 984, 536);

  // Subtle centered play emblem
  ctx.beginPath();
  ctx.arc(512, 224, 42, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(217, 185, 126, 0.65)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(500, 204);
  ctx.lineTo(532, 224);
  ctx.lineTo(500, 244);
  ctx.closePath();
  ctx.fillStyle = '#E8D6B5';
  ctx.fill();

  ctx.fillStyle = '#F5EFE6';
  ctx.font = '600 44px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  const clipped = title.length > 38 ? `${title.slice(0, 36)}…` : title;
  ctx.fillText(clipped, 512, 326);

  ctx.fillStyle = '#9E9486';
  ctx.font = '400 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    hasVideo
      ? 'Presiona «Reproducir» para iniciar la proyección'
      : 'Presiona «Reproducir» o sube un video desde el Panel Admin',
    512,
    376,
  );

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
