import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles.css';

import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';

self.MonacoEnvironment = {
  getWorker(_, label) {
    if (label === 'json') return new jsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker();
    if (label === 'typescript' || label === 'javascript') return new tsWorker();
    return new editorWorker();
  },
};

// AI integration stub. The original prototype expects window.claude.complete()
// to be injected by the host (Claude Design tool). For the standalone build
// we shim it with a placeholder so the chat panel is interactive — replace
// this with a real provider call when wiring an actual API.
if (!window.claude) {
  window.claude = {
    complete: async ({ messages }) => {
      await new Promise((r) => setTimeout(r, 400));
      const lastUser = (messages && messages[messages.length - 1] && messages[messages.length - 1].content) || '';
      return [
        '[AI is not configured.]',
        '',
        'Wire a real provider in `src/main.jsx` (`window.claude.complete`).',
        '',
        'Received prompt:',
        '',
        String(lastUser).slice(0, 400) + (String(lastUser).length > 400 ? '…' : ''),
      ].join('\n');
    },
  };
}

import App from './App.jsx';

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
