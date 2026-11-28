import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ComfortProvider } from './lib/comfort';
import { StoreProvider } from './lib/store';
import { ToastProvider } from './lib/toast';
import './styles/index.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

createRoot(container).render(
  <StrictMode>
    <ComfortProvider>
      <ToastProvider>
        <StoreProvider>
          <App />
        </StoreProvider>
      </ToastProvider>
    </ComfortProvider>
  </StrictMode>,
);
