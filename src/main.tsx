import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const isElectronDesktopProtocol =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'app:' || window.location.protocol === 'file:');

if (import.meta.env.PROD && !isElectronDesktopProtocol) {
  registerSW({ immediate: true });
} else if (
  !isElectronDesktopProtocol &&
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator
) {
  void navigator.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      void registration.unregister();
    }
  });
}

createRoot(document.getElementById('root')!).render(<App />);
