import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installWebPlatformPolyfills } from './platform/polyfills.js';
import { App } from './app/App.js';
import './app/styles.css';
import { installAndroidEnvironment } from './platform/android-env.js';
import { installBackNavigation } from './app/back-navigation.js';

installWebPlatformPolyfills();
installAndroidEnvironment();
installBackNavigation();

const container = document.getElementById('root');
if (container === null) {
  throw new Error('缺少 #root 挂载点');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
