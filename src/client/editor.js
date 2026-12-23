import { basicSetup, EditorView } from "codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { python } from "@codemirror/lang-python";
import { keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
export function editor(parent, name, doc, readonly = false) {
  const ext = name.split(".").pop().toLowerCase();
  const lang = new Map(
    Object.entries({
      js: javascript,
      jsx: javascript,
      ts: () => javascript({ typescript: true }),
      json,
      html,
      css,
      py: python,
    }),
  ).get(ext);
  return new EditorView({
    parent,
    doc,
    extensions: [
      basicSetup,
      oneDark,
      keymap.of([indentWithTab]),
      EditorView.editable.of(!readonly),
      ...(lang && doc.length < 500000 ? [lang()] : []),
    ],
  });
}
