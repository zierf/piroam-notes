# Project Notes

A todos, notes and plans board for a project: the entries live as Markdown files in the project's .pi/ folders (the files are the source of truth, git keeps them), the board view reads and writes them directly – no session in the loop. Add, edit, rename, delete and check off entries; done todos and plans move to the done/ folders; initialize the structure and AGENTS.md in a fresh project.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` runs the view in a page of a real browser: it needs Chrome or Chromium (`CHROMIUM_BIN` names one it
doesn't find by itself).
