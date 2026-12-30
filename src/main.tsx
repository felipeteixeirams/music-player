import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { startAppearance } from './utils/appearance';
import { ErrorBoundary } from './components/ErrorBoundary';
import { installErrorReporter } from './utils/errorReporter';
import { hideSplash } from './utils/splash';
import { sendCacheLimitToWorker } from './utils/cacheLimit';
import { startStandalone } from './utils/standalone';
import { startTvMode } from './utils/tvMode';

// The installed iPhone app drops viewport-fit=cover before the first paint (INV-UI-15); the browser is untouched
startStandalone();
startAppearance();
startTvMode();
installErrorReporter();
// The cache limit chosen in Settings reaches the service worker on every start (INV-PERF-05)
sendCacheLimitToWorker();

// The TV app keeps its own opening until the app is on screen (TV-4): it reads data-app-paint, "pending" in index.html.
// Painted means the page's opening is gone and something is drawn in #root: the app, the login or the error screen (the
// wait for the session is an empty box).
function markWhenPainted() {
  const observer = new MutationObserver(() => {
    if (document.getElementById('splash') || !document.querySelector('#root > * > *')) return;
    observer.disconnect();
    requestAnimationFrame(() => {
      document.documentElement.dataset.appPaint = 'painted';
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
markWhenPainted();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
// The app is on its way to the screen: the opening animation can go (INV-UI-14)
hideSplash();
