# novelT — Claude Code instructions

## Branch & PR workflow

All changes go through feature branches and pull requests. Never commit directly to `main`.

1. **Start work on a new branch**: `git checkout -b <short-descriptive-name>`
   - Name format: `kebab-case`, e.g. `font-picker`, `dark-mode-fix`, `export-epub`
2. **Commit freely** on the feature branch.
3. **Open a PR** when the work is ready: `gh pr create` targeting `main`.
4. **Merge via GitHub** (squash or merge commit — user's preference).
5. Vercel auto-deploys `main` to production on every merge.

## Stack

- Vite + React (JSX)
- Monaco editor for the writing surface (Markdown mode, custom image paste/drop handling)
- CSS custom properties for theming (light/dark via `[data-theme]`)
- No TypeScript — plain `.jsx` / `.js`

## Design principles

- This is a **writing instrument**, not a code editor. Avoid surfacing code-editor affordances (line numbers, bracket matching, intellisense, etc.) in the UI or AI panel.
- **AI Edits**: Use the `ProposalStore` (see `src/components/changes/proposalStore.js`) to suggest changes rather than applying them directly to the document text.
- Maintain the tactile "typewriter" feel, including SFX (see `src/lib/typewriter.js`).
- Keep the editor surface clean and distraction-free.
- Theme tokens live in `src/styles.css` under `:root` and `[data-theme="dark"]`.

## Deployment

- Production: https://novelt.vercel.app
- Vercel project: `austen-tuckers-projects/novelt`
- Linked to GitHub repo `Arcadesys/novelT` — pushes to `main` auto-deploy.
