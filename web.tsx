// The board on the page: the kind's title and icon, its one view – the Todos, Notes and Plans tabs over the project's
// `.pi/` files – and its texts. Every entry is read and written through the kind's methods: no session in the loop.
// The look mirrors the widget it replaces: tabs with counts, an add group (identifier beside the button, content
// below), wide error lines, done entries struck through at the bottom.
import { type CSSProperties, createElement, useCallback, useEffect, useRef, useState } from "react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DescriptionIcon, type ThingViewProps, thingPage, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { Markdown, markdownComponents, type MarkdownComponents } from "@earendil-works/elanor-markdown/react";
import { KINDS, sanitizeId, type Kind } from "./board-files.ts";
import { BoardKind, BoardView, type Entry } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, BoardKind, {
		title: messages.message("kindTitle"),
		icon: DescriptionIcon,
		// Content: people make boards and work in them; a board's entries live in the project's files.
		views: [{ id: BoardView, title: messages.message("view"), area: "main", component: BoardScreen, read: [] }],
	});
	self.contribute(Translations, messages.translations);
});

const TAB_LABEL: Record<Kind, "todos" | "notes" | "plans"> = { todo: "todos", note: "notes", plan: "plans" };

// Entries sit in a list, not a document: headings render a size down and tight, so a `# Title` inside an entry does
// not outshine the row it lives in.
const headingSizes = ["1.08em", "1.04em", "1em", "0.97em", "0.94em", "0.92em"] as const;
const mdComponents: MarkdownComponents = {
	...markdownComponents,
	heading: ({ depth, children }) =>
		createElement(
			`h${depth}`,
			{ style: { fontSize: headingSizes[depth - 1] ?? "1em", fontWeight: 600, margin: "2px 0", lineHeight: 1.3 } },
			children,
		),
};

const page: CSSProperties = {
	fontFamily: "inherit",
	color: "light-dark(#1a1a1a, #e8e8e8)",
	display: "flex",
	flexDirection: "column",
	gap: 10,
	padding: 10,
};
const tabs: CSSProperties = { display: "flex", gap: 6, flexWrap: "wrap" };
const tabBtn: CSSProperties = {
	border: "none",
	background: "light-dark(#e9e9ee, #2a2a30)",
	color: "inherit",
	padding: "8px 14px",
	borderRadius: "8px 8px 0 0",
	cursor: "pointer",
	fontSize: 14,
};
const tabOn: CSSProperties = { ...tabBtn, background: "light-dark(#ffffff, #3a3a42)", fontWeight: 600 };
const group: CSSProperties = {
	border: "1px solid light-dark(#dcdce2, #3a3a42)",
	borderRadius: 10,
	padding: 10,
	background: "light-dark(#fafafc, #222228)",
	display: "grid",
	gridTemplateColumns: "1fr auto",
	gap: 6,
};
const field: CSSProperties = {
	padding: "8px 10px",
	borderRadius: 8,
	border: "1px solid light-dark(#ccc, #444)",
	background: "light-dark(#fff, #26262c)",
	color: "inherit",
	fontSize: 14,
	width: "100%",
};
const identField: CSSProperties = { ...field, gridColumn: 1, gridRow: 1, fontFamily: "ui-monospace, monospace", fontSize: 13 };
const textField: CSSProperties = {
	...field,
	gridColumn: "1 / -1",
	gridRow: 2,
	resize: "vertical",
	minHeight: "4.5em",
	fontFamily: "inherit",
};
const addButton: CSSProperties = {
	gridColumn: 2,
	gridRow: 1,
	padding: "8px 14px",
	borderRadius: 8,
	border: "none",
	background: "#4a6cf7",
	color: "#fff",
	cursor: "pointer",
	fontSize: 14,
	alignSelf: "stretch",
};
const errLine: CSSProperties = { color: "light-dark(#c33, #f88)", fontSize: 12, width: "100%" };
const list: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 };
const row: CSSProperties = {
	display: "flex",
	alignItems: "flex-start",
	gap: 8,
	padding: "8px 10px",
	borderRadius: 8,
	background: "light-dark(#f4f4f7, #26262c)",
};
const rowText: CSSProperties = { flex: 1, fontSize: 14, whiteSpace: "pre-wrap", wordBreak: "break-word" };
const metaLine: CSSProperties = { fontSize: 11, opacity: 0.5, marginTop: 2, fontFamily: "ui-monospace, monospace" };
const iconButton: CSSProperties = {
	border: "none",
	background: "none",
	color: "light-dark(#c33, #e77)",
	cursor: "pointer",
	fontSize: 15,
	padding: "0 4px",
};
const smallButton: CSSProperties = {
	padding: "5px 12px",
	borderRadius: 6,
	border: "1px solid light-dark(#ccc, #444)",
	background: "light-dark(#fff, #2a2a30)",
	color: "inherit",
	cursor: "pointer",
	fontSize: 13,
};
const saveButton: CSSProperties = { ...smallButton, background: "#4a6cf7", borderColor: "#4a6cf7", color: "#fff" };
const emptyLine: CSSProperties = { opacity: 0.5, fontSize: 13, padding: 12, textAlign: "center" };

/** The board: three tabs over the project's files, one add group, per-entry edit and delete. */
function BoardScreen({ held }: ThingViewProps<typeof BoardKind, []>) {
	const read = held.can.read;
	const write = held.can.write;
	const action = useAction(held);
	const { t } = useMessages(messages);

	const [entries, setEntries] = useState<Entry[]>([]);
	const [initialized, setInitialized] = useState(true);
	const [loaded, setLoaded] = useState(false);
	const [tab, setTab] = useState<Kind>("todo");
	const [ident, setIdent] = useState("");
	const [text, setText] = useState("");
	const [formErr, setFormErr] = useState("");
	const [editing, setEditing] = useState<string | null>(null);
	const [editIdent, setEditIdent] = useState("");
	const [editText, setEditText] = useState("");
	const [editErr, setEditErr] = useState("");
	const [initMsg, setInitMsg] = useState("");

	// The read side through a ref: the load runs once per visit, never in a loop over changing identities.
	const readRef = useRef(read);
	readRef.current = read;
	const loadRef = useRef<() => Promise<void>>(async () => {});
	loadRef.current = async () => {
		const r = readRef.current;
		if (r === undefined) {
			setLoaded(true);
			return;
		}
		const res = await action.run((ctx) => r.entries({}, ctx));
		if (res.kind === "done") {
			setEntries(res.value.entries);
			setInitialized(res.value.initialized);
		}
		setLoaded(true);
	};
	const load = useCallback(async () => loadRef.current(), []);

	useEffect(() => {
		void load();
	}, [load]);

	const rows = entries.filter((e) => e.kind === tab);
	const free = (id: string, except?: string) =>
		!entries.some((e) => e.kind === tab && e.identifier !== except && e.identifier.toLowerCase() === id.toLowerCase());

	const doAdd = async () => {
		if (write === undefined) return;
		const id = sanitizeId(ident);
		if (id === "") return setFormErr(t("identRequired"));
		if (text.trim() === "") return setFormErr(t("textRequired"));
		if (!free(id)) return setFormErr(`"${id}" ${t("identUsed")} ${TAB_LABEL[tab]}.`);
		setFormErr("");
		const res = await action.run((ctx) => write.add({ kind: tab, identifier: id, text }, ctx));
		if (res.kind === "done") {
			setIdent("");
			setText("");
			await load();
		}
	};

	const doSave = async (it: Entry) => {
		if (write === undefined) return;
		const id = sanitizeId(editIdent);
		if (id === "") return setEditErr(t("identRequired"));
		if (editText.trim() === "") return setEditErr(t("textRequired"));
		if (!free(id, it.identifier)) return setEditErr(`"${id}" ${t("identUsed")} ${TAB_LABEL[it.kind as Kind]}.`);
		setEditErr("");
		const res = await action.run((ctx) => write.update({ id: it.id, identifier: id, text: editText }, ctx));
		if (res.kind === "done") {
			setEditing(null);
			await load();
		}
	};

	const doInit = async () => {
		if (write === undefined) return;
		const res = await action.run((ctx) => write.init({}, ctx));
		if (res.kind === "done") {
			setInitMsg(res.value.created.length > 0 ? `${t("initCreated")} ${res.value.created.length}` : t("initAllThere"));
			await load();
		}
	};

	const err = formErr !== "" ? formErr : (action.error ?? "");

	// Before the first load: nothing yet. Without the structure: the Initialize block alone – tabs, form and
	// list could do nothing until it exists. With it: the board.
	if (!loaded) return <div style={page} />;
	if (!initialized) {
		return write === undefined ? (
			<div style={page} />
		) : (
			<div style={page}>
				<div style={group}>
					<button
						type="button"
						style={{ ...saveButton, gridColumn: "1 / -1", justifySelf: "start" }}
						disabled={action.pending}
						onClick={() => void doInit()}
					>
						{t("initialize")}
					</button>
					<div style={{ gridColumn: "1 / -1", fontSize: 13, whiteSpace: "pre-line" }}>{t("initHint")}</div>
					{initMsg !== "" && (
						<div style={{ gridColumn: "1 / -1", fontSize: 12, opacity: 0.7 }}>{initMsg}</div>
					)}
				</div>
			</div>
		);
	}

	return (
		<div style={page}>
			<div style={tabs}>
				{KINDS.map((k) => (
					<button key={k} type="button" style={tab === k ? tabOn : tabBtn} onClick={() => setTab(k)}>
						{t(TAB_LABEL[k])} ({entries.filter((e) => e.kind === k).length})
					</button>
				))}
			</div>
			{write !== undefined && (
				<>
					{/* DOM order is the tab order: identifier, content, then the button – the grid puts the button
					    beside the identifier, as in the widget. */}
					<div style={group}>
						<input
							type="text"
							style={identField}
							value={ident}
							placeholder={t("identifier")}
							spellCheck={false}
							onChange={(e) => {
								setIdent(e.target.value);
								setFormErr("");
							}}
							onKeyDown={(e) => {
								if (e.key === "Enter") void doAdd();
							}}
						/>
						<textarea
							style={textField}
							value={text}
							placeholder={t("content")}
							rows={3}
							onChange={(e) => setText(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void doAdd();
							}}
						/>
						<button type="button" style={addButton} disabled={action.pending} onClick={() => void doAdd()}>
							{t("add")}
						</button>
					</div>
					<div style={errLine}>{err}</div>
				</>
			)}
			{rows.length === 0 ? (
				<div style={emptyLine}>{t("empty")}</div>
			) : (
				<ul style={list}>
					{rows.map((it) =>
						editing === it.id ? (
							<li key={it.id} style={{ ...row, display: "grid", gridTemplateColumns: "1fr", gap: 6 }}>
								<input
									type="text"
									style={{ ...identField, gridColumn: 1, gridRow: 1 }}
									value={editIdent}
									placeholder={t("identifier")}
									spellCheck={false}
									onChange={(e) => {
										setEditIdent(e.target.value);
										setEditErr("");
									}}
								/>
								<textarea
									style={{ ...textField, gridColumn: 1, gridRow: 2 }}
									value={editText}
									rows={3}
									onChange={(e) => setEditText(e.target.value)}
								/>
								<div style={{ gridColumn: 1, gridRow: 3, display: "flex", gap: 6 }}>
									<button type="button" style={saveButton} disabled={action.pending} onClick={() => void doSave(it)}>
										{t("save")}
									</button>
									<button type="button" style={smallButton} onClick={() => setEditing(null)}>
										{t("cancel")}
									</button>
								</div>
								<div style={{ ...errLine, gridColumn: 1, gridRow: 4 }}>{editErr}</div>
							</li>
						) : (
							<li key={it.id} style={row}>
								{it.kind !== "note" && write !== undefined && (
									<input
										type="checkbox"
										checked={it.done}
										onChange={() => void action.run((ctx) => write.setDone({ id: it.id, done: !it.done }, ctx)).then(load)}
									/>
								)}
								<div style={rowText}>
									<div style={{ textDecoration: it.done ? "line-through" : undefined, opacity: it.done ? 0.5 : 1 }}>
										<Markdown text={it.text} breaks components={mdComponents} />
									</div>
									<div style={metaLine}>
										{it.identifier}
										{it.created !== "" ? ` · ${it.created}` : ""}
										{it.done ? ` · ${t("done")}` : ""}
									</div>
								</div>
								{write !== undefined && (
									<>
										<button
											type="button"
											style={{ ...iconButton, color: "inherit" }}
											title={t("edit")}
											onClick={() => {
												setEditing(it.id);
												setEditIdent(it.identifier);
												setEditText(it.text);
												setEditErr("");
											}}
										>
											✎
										</button>
										<button
											type="button"
											style={iconButton}
											title={t("remove")}
											onClick={() => {
												if (!window.confirm(t("confirmRemove"))) return;
												void action.run((ctx) => write.remove({ id: it.id }, ctx)).then(load);
											}}
										>
											✕
										</button>
									</>
								)}
							</li>
						),
					)}
				</ul>
			)}
		</div>
	);
}
