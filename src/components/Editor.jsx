// Monaco editor wrapper for the word processor. Handles:
// - mounting Monaco in markdown mode
// - paste / drop of image files -> insert ![](images/foo.png)
// - exposing imperative API (focus, insertAtCursor, getCursorOffset)
// - emitting onChange with the new text

import React, { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react';
import * as monaco from 'monaco-editor';
import { ensureAudio, playClick, playBell } from '../lib/typewriter.js';

const Editor = forwardRef(function Editor(props, ref) {
  const { value, onChange, onCursorOffsetChange, onImagePasted, theme, fontSize, lineHeight, typewriter } = props;
  const hostRef = useRef(null);
  const editorRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const onImageRef = useRef(onImagePasted);
  const onCursorRef = useRef(onCursorOffsetChange);
  const typewriterRef = useRef(!!typewriter);
  const [ready, setReady] = useState(false);

  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => { onImageRef.current = onImagePasted; }, [onImagePasted]);
  useEffect(() => { onCursorRef.current = onCursorOffsetChange; }, [onCursorOffsetChange]);
  useEffect(() => { typewriterRef.current = !!typewriter; }, [typewriter]);

  useEffect(() => {
    if (!hostRef.current) return undefined;
    const disposers = [];

    const model = monaco.editor.createModel(value || "", "markdown");
    const initialFontSize = typeof fontSize === "number" ? fontSize : 16;
    const initialLineHeight =
      typeof lineHeight === "number"
        ? (lineHeight < 8 ? Math.round(initialFontSize * lineHeight) : lineHeight)
        : Math.round(initialFontSize * 1.6);
    const editor = monaco.editor.create(hostRef.current, {
      model,
      theme: theme === "dark" ? "vs-dark" : "vs",
      wordWrap: "on",
      wrappingIndent: "same",
      lineNumbers: "off",
      glyphMargin: false,
      folding: false,
      renderLineHighlight: "none",
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      fontSize: initialFontSize,
      lineHeight: initialLineHeight,
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      padding: { top: 24, bottom: 200 },
      overviewRulerLanes: 0,
      scrollbar: { vertical: "auto", horizontal: "hidden", verticalScrollbarSize: 10 },
      smoothScrolling: true,
      cursorBlinking: "smooth",
      automaticLayout: true,
      suggestOnTriggerCharacters: false,
      quickSuggestions: false,
      wordBasedSuggestions: "off",
      parameterHints: { enabled: false },
      acceptSuggestionOnEnter: "off",
    });
    editorRef.current = editor;
    setReady(true);

    disposers.push(model.onDidChangeContent(() => {
      if (onChangeRef.current) onChangeRef.current(model.getValue());
    }));
    // Typewriter SFX — fire from onKeyDown (before the content change) so
    // perceived latency is one keystroke, not one frame after the glyph
    // appears. Skip modifier shortcuts and non-text keys.
    disposers.push(editor.onKeyDown((e) => {
      if (!typewriterRef.current) return;
      const be = e.browserEvent;
      if (!be) return;
      if (be.metaKey || be.ctrlKey || be.altKey) return;
      const key = be.key;
      if (!key) return;
      ensureAudio();
      if (key === "Enter") { playBell(); playClick(); return; }
      if (key === "Backspace" || key === "Delete" || key === "Tab" || key.length === 1) {
        playClick();
      }
    }));
    disposers.push(editor.onDidChangeCursorPosition(() => {
      if (!onCursorRef.current) return;
      const pos = editor.getPosition();
      if (!pos) return;
      const offset = model.getOffsetAt(pos);
      onCursorRef.current(offset);
    }));

    const dom = editor.getDomNode();
    if (dom) {
      const onPaste = async (e) => {
        const items = e.clipboardData && e.clipboardData.items;
        if (!items) return;
        for (const item of items) {
          if (item.kind === "file" && item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file && onImageRef.current) {
              e.preventDefault();
              e.stopPropagation();
              await onImageRef.current(file);
              return;
            }
          }
        }
      };
      const onDrop = async (e) => {
        if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
        const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith("image/"));
        if (!files.length) return;
        e.preventDefault();
        e.stopPropagation();
        for (const f of files) {
          if (onImageRef.current) await onImageRef.current(f);
        }
      };
      const onDragOver = (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
          e.preventDefault();
        }
      };
      dom.addEventListener("paste", onPaste, true);
      dom.addEventListener("drop", onDrop, true);
      dom.addEventListener("dragover", onDragOver, true);
      disposers.push({ dispose: () => {
        dom.removeEventListener("paste", onPaste, true);
        dom.removeEventListener("drop", onDrop, true);
        dom.removeEventListener("dragover", onDragOver, true);
      }});
    }

    return () => {
      for (const d of disposers) {
        try { d.dispose(); } catch (e) {}
      }
      editor.dispose();
      model.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    monaco.editor.setTheme(theme === "dark" ? "vs-dark" : "vs");
  }, [theme]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const opts = {};
    if (typeof fontSize === "number") opts.fontSize = fontSize;
    if (typeof lineHeight === "number") {
      opts.lineHeight = lineHeight < 8 ? Math.round((fontSize || 16) * lineHeight) : lineHeight;
    }
    if (Object.keys(opts).length) editor.updateOptions(opts);
  }, [fontSize, lineHeight]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const model = editor.getModel();
    if (!model) return;
    if (model.getValue() === value) return;
    const fullRange = model.getFullModelRange();
    editor.executeEdits("external", [{ range: fullRange, text: value, forceMoveMarkers: true }]);
  }, [value]);

  useImperativeHandle(ref, () => ({
    focus() {
      const ed = editorRef.current;
      if (ed) ed.focus();
    },
    insertAtCursor(text) {
      const ed = editorRef.current;
      if (!ed) return;
      const sel = ed.getSelection();
      ed.executeEdits("insert", [{ range: sel, text, forceMoveMarkers: true }]);
      ed.focus();
    },
    revealOffset(offset) {
      const ed = editorRef.current;
      if (!ed) return;
      const model = ed.getModel();
      if (!model) return;
      const pos = model.getPositionAt(offset);
      ed.revealPositionInCenter(pos);
      ed.setPosition(pos);
      ed.focus();
    },
    getSelectedText() {
      const ed = editorRef.current;
      if (!ed) return "";
      const sel = ed.getSelection();
      const model = ed.getModel();
      if (!sel || !model) return "";
      return model.getValueInRange(sel);
    },
  }), []);

  return (
    <div className="wp-editor-host" ref={hostRef}>
      {!ready && <div className="wp-editor-loading">Loading editor…</div>}
    </div>
  );
});

export default Editor;
