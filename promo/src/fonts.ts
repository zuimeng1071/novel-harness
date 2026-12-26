import { continueRender, delayRender, staticFile } from 'remotion';

let fontsStarted = false;

/**
 * Register the bundled fonts before Remotion captures any frame. Calling
 * document.fonts.load for each family/weight keeps the first frame from
 * flashing a fallback face (especially expensive for the 900-weight serif).
 */
export function ensureFonts(): void {
  if (fontsStarted || typeof document === 'undefined') return;
  fontsStarted = true;
  const handle = delayRender('Loading bundled Noto and Cascadia fonts');
  const specs = [
    { family: 'Noto Serif SC', file: 'fonts/NotoSerifSC-VF.ttf', weight: '200 900' },
    { family: 'Noto Sans SC', file: 'fonts/NotoSansSC-VF.ttf', weight: '100 900' },
    { family: 'Cascadia Code', file: 'fonts/CascadiaCode.ttf', weight: '200 700' },
    { family: 'Cascadia Mono', file: 'fonts/CascadiaMono.ttf', weight: '200 700' },
  ];
  Promise.all(
    specs.map(async (spec) => {
      const face = new FontFace(spec.family, `url(${staticFile(spec.file)})`, {
        weight: spec.weight,
        style: 'normal',
      });
      await face.load();
      document.fonts.add(face);
    }),
  )
    .then(() => continueRender(handle))
    .catch((error) => {
      console.error('Failed to load a bundled font; continuing with fallbacks.', error);
      continueRender(handle);
    });
}
