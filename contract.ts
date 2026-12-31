// The board kind (`piroam.notes.board`): a project's todos, notes and plans. The entries live as Markdown files in
// the project's `.pi/` folders – the files are the source of truth, git keeps them – and the board's methods read and
// write them directly on the project's machine: no session in the loop. Data only: every facet imports it.
import { type Static, arr, bool, editor, method, obj, opt, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { notesPlugin } from "./plugin.ts";

/** A board's one view (`piroam.notes.board`). */
export const BoardView = notesPlugin.view("board");

/** One entry: an open or done todo, note or plan. */
export const Entry = obj({
	/** `<kind>:<identifier>` – the board's id for it. */
	id: str(),
	/** todo | note | plan. */
	kind: str(),
	/** The file name stem; unique within its kind, done entries included. */
	identifier: str(),
	/** The file's content after its metadata block, verbatim. */
	text: str(),
	/** Whether its file says done (todos and plans; notes are never done). */
	done: bool(),
	/** The file's created/date field (ISO), or "". */
	created: str(),
});

/** An entry as data (see {@link Entry}). */
export type Entry = Static<typeof Entry>;

/** A board's entries and whether the project's `.pi/` structure exists. */
export const Entries = obj({ entries: arr(Entry), initialized: bool() });

export const BoardKind = notesPlugin.thing("board", {
	version: 1,
	make: { atLeast: editor },
	state: {},
	methods: {
		/** Creates the project's `.pi/` structure (todos, notes, plans, done folders, AGENTS.md if missing). Never overwrites. */
		init: method(obj({}), obj({ created: arr(str()) })),
		/** The board's entries, from the files – done ones included. */
		entries: method(obj({}), Entries),
		/** Adds an entry: writes `<identifier>.md` into its kind's folder. */
		add: method(obj({ kind: str(), identifier: str(), text: str() }), obj({ id: str() })),
		/** Updates an entry's text; renames its file when `identifier` differs. */
		update: method(obj({ id: str(), identifier: opt(str()), text: opt(str()) }), obj({ id: str() })),
		/** Checks (true) or restores (false) a todo or plan: moves its file to and from `done/`. */
		setDone: method(obj({ id: str(), done: bool() }), obj({ id: str(), done: bool() })),
		/** Removes an entry's file for good. */
		remove: method(obj({ id: str() }), obj({ removed: bool() })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["entries"], atLeast: viewer },
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "init", "add", "update", "setDone", "remove"],
			atLeast: participant,
		},
	},
});
