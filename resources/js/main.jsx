import React from 'react';
import { createRoot } from 'react-dom/client';
import { initBotId } from 'botid/client/core';
import AppRoot from './AppRoot';
import '../css/app.css';

// Only run BotID in Vercel SPA builds; Laravel PHP builds do not expose BotID proxy routes.
if (import.meta.env.MODE === 'spa') {
  initBotId({
    protect: [
      { path: '/api/auth', method: 'POST' },
      { path: '/api/data', method: 'POST' },
      { path: '/api/upload', method: 'POST' }
    ]
  });
}

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(<AppRoot />);
}
