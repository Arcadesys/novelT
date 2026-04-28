// Monaco diff viewer (full-screen overlay).

import React, { useEffect, useRef } from 'react';
import * as monaco from 'monaco-editor';

export default function DiffOverlay(props) {
  const { title, before, after, language, theme, onClose, onAccept, acceptLabel } = props;
  const hostRef = useRef(null);
  const editorRef = useRef(null);

  useEffect(() => {
    if (!hostRef.current) return undefined;
    const original = monaco.editor.createModel(before || "", language || "markdown");
    const modified = monaco.editor.createModel(after || "", language || "markdown");
    const editor = monaco.editor.createDiffEditor(hostRef.current, {
      theme: theme === "dark" ? "vs-dark" : "vs",
      automaticLayout: true,
      renderSideBySide: true,
      readOnly: true,
      wordWrap: "on",
      fontSize: 13,
      minimap: { enabled: false },
      renderOverviewRuler: false,
    });
    editor.setModel({ original, modified });
    editorRef.current = editor;
    return () => {
      editor.dispose();
      original.dispose();
      modified.dispose();
    };
  }, [before, after, language, theme]);

  return (
    <div className="wp-diff-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="wp-diff-modal">
        <div className="wp-diff-head">
          <div className="wp-diff-title">{title}</div>
          <div className="wp-diff-actions">
            {onAccept && (
              <button className="wp-btn wp-btn--primary" onClick={onAccept}>
                {acceptLabel || "Accept"}
              </button>
            )}
            <button className="wp-btn" onClick={onClose}>Close</button>
          </div>
        </div>
        <div className="wp-diff-host" ref={hostRef}></div>
      </div>
    </div>
  );
}
