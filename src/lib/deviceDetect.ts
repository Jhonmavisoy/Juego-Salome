import type { DeviceClientHints } from './museumTypes';

function probeWebGLRenderer(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) return '';
    const webgl = gl as WebGLRenderingContext;
    const ext = webgl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext
      ? String(webgl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '')
      : String(webgl.getParameter(webgl.RENDERER) || '');
    webgl.getExtension('WEBGL_lose_context')?.loseContext();
    // Clean ANGLE wrapper string for readability in Admin Panel
    const angleMatch = renderer.match(/ANGLE\s*\([^,]*,\s*([^,)]+)/i);
    if (angleMatch && angleMatch[1]) {
      return angleMatch[1].trim().slice(0, 90);
    }
    return renderer.slice(0, 90);
  } catch {
    return '';
  }
}

export async function collectExactDeviceHints(): Promise<DeviceClientHints> {
  const hints: DeviceClientHints = {
    devicePixelRatio: window.devicePixelRatio || 1,
    gpuRenderer: probeWebGLRenderer(),
    hardwareConcurrency: navigator.hardwareConcurrency || undefined,
    deviceMemory: (navigator as unknown as { deviceMemory?: number }).deviceMemory || undefined,
  };

  const uaData = (
    navigator as unknown as {
      userAgentData?: {
        getHighEntropyValues?: (keys: string[]) => Promise<Record<string, unknown>>;
      };
    }
  ).userAgentData;

  if (uaData && typeof uaData.getHighEntropyValues === 'function') {
    try {
      const high = await uaData.getHighEntropyValues([
        'model',
        'platform',
        'platformVersion',
        'architecture',
      ]);
      if (typeof high.model === 'string' && high.model.trim()) {
        hints.model = high.model.trim();
      }
      if (typeof high.platform === 'string' && high.platform.trim()) {
        hints.platform = high.platform.trim();
      }
      if (typeof high.platformVersion === 'string' && high.platformVersion.trim()) {
        hints.platformVersion = high.platformVersion.trim();
      }
      if (typeof high.architecture === 'string' && high.architecture.trim()) {
        hints.architecture = high.architecture.trim();
      }
    } catch {
      // Ignore if browser blocks high-entropy UA hints
    }
  }

  return hints;
}
