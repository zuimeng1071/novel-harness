import { registerRoot } from 'remotion';
import { RemotionRoot } from './Root';
import { ensureFonts } from './fonts';

ensureFonts();
registerRoot(RemotionRoot);
