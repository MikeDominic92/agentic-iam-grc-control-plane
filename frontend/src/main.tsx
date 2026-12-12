import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
/* Self-hosted variable fonts (Instrument Sans, IBM Plex Sans, Fira Code) are imported by tokens.css. */
import './styles/tokens.css';
import './styles/app.css';
import './styles/landing.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
