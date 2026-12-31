// The board's file conventions as pure helpers – shared by the server (which reads and writes the files) and the view
// (which validates identifiers client-side). No imports of the plugin's names: safe for every facet.

/** The kinds a board holds. */
export const KINDS = ["todo", "note", "plan"] as const;
/** One of {@link KINDS}. */
export type Kind = (typeof KINDS)[number];

/** A kind's folder, relative to the project's root. */
export const FOLDER: Record<Kind, string> = { todo: ".pi/todos", note: ".pi/notes", plan: ".pi/plans" };
/** Where a kind's done entries live, or undefined when the kind has no done state (notes). */
export const DONE_FOLDER: Record<Kind, string | undefined> = {
	todo: ".pi/todos/done",
	note: undefined,
	plan: ".pi/plans/done",
};

/** The file names every folder keeps: never entries, never overwritten. */
export const FORMAT_FILE = "_format.md";
export const GITIGNORE = ".gitignore";

/** An identifier as the widget and the board accept it: lowercase, letters, digits, `-` and `_`. */
export function sanitizeId(raw: string): string {
	return String(raw || "")
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9_-]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

/** Today as ISO (`YYYY-MM-DD`), the form every date in the files takes. */
export function today(): string {
	return new Date().toISOString().slice(0, 10);
}

/** A new entry's status: todos open, plans active (notes carry no status). */
export function initialStatus(kind: Kind): string {
	return kind === "plan" ? "active" : "open";
}

/** The metadata fields of an entry file. */
export type EntryMeta = {
	readonly status?: string;
	readonly created?: string;
	readonly date?: string;
	readonly context?: string;
};

/**
 * Splits one file: its `- key: value` metadata block first, then the verbatim body. A `- ` line the body starts with
 * that is not a known metadata key stays body (checkboxes like `- [ ] step` never match).
 */
export function parseFile(raw: string): { meta: EntryMeta; text: string } {
	const lines = raw.split("\n");
	const meta: Record<string, string> = {};
	let i = 0;
	while (i < lines.length) {
		const m = /^- ([a-z]+): (.*)$/.exec(lines[i]);
		if (m === null) break;
		meta[m[1]] = m[2];
		i++;
	}
	while (i < lines.length && lines[i].trim() === "") i++;
	const text = lines
		.slice(i)
		.join("\n")
		.replace(/\n+$/, "");
	return { meta, text };
}

/** Renders one file: the metadata block first, then the verbatim body. */
export function renderFile(kind: Kind, meta: EntryMeta, text: string): string {
	const lines: string[] = [];
	if (kind !== "note") {
		lines.push(`- status: ${meta.status ?? initialStatus(kind)}`);
		lines.push(`- created: ${meta.created ?? today()}`);
	} else {
		lines.push(`- date: ${meta.date ?? meta.created ?? today()}`);
	}
	if (meta.context !== undefined && meta.context !== "") lines.push(`- context: ${meta.context}`);
	return `${lines.join("\n")}\n\n${text}\n`;
}

/** `<kind>:<identifier>` back to its parts; the identifier may itself hold colons never (sanitized), so the first
 * colon splits. */
export function splitId(id: string): { kind: string; identifier: string } {
	const i = id.indexOf(":");
	return i === -1 ? { kind: id, identifier: "" } : { kind: id.slice(0, i), identifier: id.slice(i + 1) };
}

/** The files `init` creates, by path relative to the project root – never overwritten, only added when missing. */
export const TEMPLATES: Record<string, string> = {
	".pi/todos/_format.md": `# Todos: format

One file per task, named \`short-title.md\`. A task file starts with the metadata block –
no title by default (an author may add one as the first content line if they want):

\`\`\`md
- status: open        <!-- open | done -->
- created: YYYY-MM-DD
- context: Why did this come up? Where was it noticed?

## What needs to be done

- [ ] First step
- [ ] Second step

## Why not now

- (Reason, what the task waits for, etc.)
\`\`\`
`,
	".pi/todos/done/.gitignore": `# Placeholder so git keeps this folder; rules can be extended here if needed.
# Archive contents stay local and out of the repo:
*
!.gitignore
`,
	".pi/notes/_format.md": `# Notes: format

One file per topic/decision, named \`topic.md\`. A note starts with the metadata block –
no title by default (an author may add one as the first content line if they want):

\`\`\`md
- date: YYYY-MM-DD

## Decision / observation

What was decided or found.

## Rejected / alternatives

- What was deliberately not done and why (so nobody proposes it again).
\`\`\`
`,
	".pi/plans/_format.md": `# Plans: format

One file per larger plan, named \`plan-short-title.md\`. A plan starts with the metadata
block – no title by default (an author may add one as the first content line if they
want):

\`\`\`md
- status: active       <!-- active | paused | done -->
- created: YYYY-MM-DD

## Goal

What counts as achieved in the end.

## Steps

- [ ] Step 1
- [ ] Step 2

## Open questions

- …
\`\`\`

Move finished plans to \`.pi/plans/done/\`.
`,
	".pi/plans/done/.gitignore": `# Placeholder so git keeps this folder; rules can be extended here if needed.
# Archive contents stay local and out of the repo:
*
!.gitignore
`,
};

/**
 * The AGENTS.md `init` writes into a fresh project: the project folder's own name as the heading,
 * the notes/todos/plans conventions, and nothing else – Language and Git are the project's own
 * business, not the plugin's.
 */
export function agentsTemplate(folderName: string): string {
	return `# ${folderName}

## Notes, Todos and Plans

Project knowledge lives in \`.pi/\` – every AI working in this project reads and maintains these files:

- \`.pi/todos/\` – open tasks, **one file per task**, named \`short-title.md\`
  (the \`created:\` field in the file carries the date; done ones move to \`.pi/todos/done/\`)
- \`.pi/notes/\` – decisions and context, **one file per topic**, named \`topic.md\`
- \`.pi/plans/\` – larger plans, **one file per plan**, named \`plan-short-title.md\`
  (finished ones move to \`.pi/plans/done/\`)

Rules:

1. Before starting work, read the open todos and plans in \`.pi/\`.
2. When an idea/task comes up that is not being done now: create a file in \`.pi/todos/\`
   right away (format see \`.pi/todos/_format.md\`), with why-not-now and context.
3. Move done todos to \`.pi/todos/done/\` and set \`status: done\` in the file – never delete.
   Plans work the same way: finished ones move to \`.pi/plans/done/\`, \`status: done\`.
   The \`done/\` folders keep their contents out of git via a \`.gitignore\` inside them
   (the same placeholder replaces \`.gitkeep\`, but can grow rules later):
   the history stays local, the repo stays lean.
4. Record decisions with lasting impact as a note in \`.pi/notes/\` (what, why, rejected: …).
5. **Verbatim entries:** when turning a chat entry into a file, keep its text
   exactly as given (including punctuation like "…") – never trim, rephrase, or fill in
   placeholder content the author did not write.
6. **File layout:** the metadata block (\`status\`, \`created\`, \`context\`) comes first,
   then the content – no title by default; an author may add one as the first content
   line if they want.
7. **File names are entry identifiers:** lowercase, only \`a-z\`, \`0-9\`, \`-\` and \`_\`,
   unique within their kind (\`done/\` included). The notes board enforces this; an agent
   creating files by hand follows it so every entry stays findable.
`;
}
