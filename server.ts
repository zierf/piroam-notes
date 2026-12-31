// The board kind on the server: its methods read and write the project's `.pi/` Markdown files on the project's
// machine. The files are the source of truth – nothing about the entries is stored in Pi. The caller's machine access
// gates every path (placeReachNow + reachablePath), the kind's ticks gate the methods.

import { type Ctx, defineFacet, type PiRoamPrincipal, type WorkspaceId, invalid } from "@earendil-works/pi-roam/v1";
import { thingServer, Things } from "@earendil-works/pi-roam/v1/server";
import {
	MachineConnections,
	type MachineHost,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { type PlaceReach, placeReachNow, reachablePath } from "@earendil-works/pi-roam/v1/server/files";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	DONE_FOLDER,
	FORMAT_FILE,
	FOLDER,
	type Kind,
	KINDS,
	initialStatus,
	parseFile,
	renderFile,
	sanitizeId,
	splitId,
	TEMPLATES,
	agentsTemplate,
	today,
} from "./board-files.ts";
import { BoardKind, type Entry } from "./contract.ts";

/** One entry file's place: its folder (active or done) and name. */
type Found = { readonly kind: Kind; readonly identifier: string; readonly dir: string; readonly done: boolean };

/** The board's machine and the project folder on it, for one call. */
type Board = {
	readonly at: MachineHost;
	readonly reach: Exclude<PlaceReach, { readonly kind: "none" }>;
	readonly workspace: WorkspaceId;
	readonly folder: string;
};

/**
 * `rel` under the project folder as the caller's reach lets it be named, links resolved – or `undefined` when it is
 * not there (or out of reach). `reachablePath` refuses paths that do not resolve yet, so writes name their parent
 * (which exists) and append the sanitized file name.
 */
async function resolve(b: Board, rel: string, ctx: Ctx<PiRoamPrincipal>): Promise<string | undefined> {
	try {
		return await reachablePath(b.at, b.reach, b.workspace, `${b.folder}/${rel}`, ctx);
	} catch {
		return undefined;
	}
}

/** The parent folder `dir`, or `undefined` when it isn't there. */
async function resolveDir(b: Board, dir: string, ctx: Ctx<PiRoamPrincipal>): Promise<string | undefined> {
	return resolve(b, dir, ctx);
}

/** The `.md` stems of one folder (its `_format.md` aside), or undefined when the folder isn't there. */
async function listMd(b: Board, dir: string, ctx: Ctx<PiRoamPrincipal>): Promise<string[] | undefined> {
	const at = await resolve(b, dir, ctx);
	if (at === undefined) return undefined;
	const listing = await b.at.env.listDir(at, ctx);
	if (!listing.ok) return undefined;
	return listing.value
		.filter((e) => e.kind === "file" && e.name.endsWith(".md") && e.name !== FORMAT_FILE)
		.map((e) => e.name.slice(0, -3));
}

/** One entry file's content, or undefined when it can't be read. */
async function readFile(b: Board, path: string, ctx: Ctx<PiRoamPrincipal>): Promise<string | undefined> {
	const at = await resolve(b, path, ctx);
	if (at === undefined) return undefined;
	const r = await b.at.env.readTextFile(at, ctx);
	return r.ok ? r.value : undefined;
}

/** The entry file in its active or done folder, or undefined. */
async function find(b: Board, kind: Kind, identifier: string, ctx: Ctx<PiRoamPrincipal>): Promise<Found | undefined> {
	for (const done of [false, true] as const) {
		const dir = done ? DONE_FOLDER[kind] : FOLDER[kind];
		if (dir === undefined) continue;
		const names = await listMd(b, dir, ctx);
		if (names?.includes(identifier) === true) return { kind, identifier, dir, done };
	}
	return undefined;
}

/** The identifiers already taken within a kind, active and done alike. */
async function taken(b: Board, kind: Kind, ctx: Ctx<PiRoamPrincipal>): Promise<Set<string>> {
	const out = new Set<string>();
	for (const dir of [FOLDER[kind], DONE_FOLDER[kind]]) {
		if (dir === undefined) continue;
		for (const name of (await listMd(b, dir, ctx)) ?? []) out.add(name);
	}
	return out;
}

/** One file as an entry. */
function parseEntry(kind: Kind, identifier: string, raw: string, inDone: boolean): Entry {
	const { meta, text } = parseFile(raw);
	return {
		id: `${kind}:${identifier}`,
		kind,
		identifier,
		text,
		done: meta.status === "done" || inDone,
		created: meta.created ?? meta.date ?? "",
	};
}

/** The kind of an id, or undefined when it is no board id. */
function kindOf(id: string): Kind | undefined {
	const { kind } = splitId(id);
	return (KINDS as readonly string[]).includes(kind) ? (kind as Kind) : undefined;
}

export default defineFacet((host) => {
	thingServer(host, BoardKind, {
		implement: ({ workspace, caller, self }) => {
			// Once, in the factory: the things reference and the machine keeper the methods reach through.
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			/** The board's machine and folder for one call, through the caller's machine access. */
			const board = async (ctx: Ctx<PiRoamPrincipal>): Promise<Board> => {
				const defaults = await nearestDefaults(workspace, ctx);
				const loc = defaults.location;
				if (loc === null || loc.kind !== "folder") throw invalid("args", "board: this place has no folder");
				const machine = loc.location.machine;
				const folder = loc.location.folder;
				const at = await reachMachine(things, keep.value, workspace, machine, ctx);
				if (at === undefined) throw invalid("args", "board: its machine can't be reached");
				const reach = await placeReachNow(things, { workspace, machine }, caller, ctx);
				if (reach.kind === "none") throw invalid("args", "board: no access to its machine");
				return { at, reach, workspace, folder };
			};

			return {
				init: async (_args, ctx) => {
					const b = await board(ctx);
					const created: string[] = [];
					// Every template path is a constant under the project's own folder – no caller input in them.
					for (const [rel, content] of Object.entries(TEMPLATES)) {
						const path = `${b.folder}/${rel}`;
						const existing = await b.at.env.readTextFile(path, ctx);
						if (existing.ok) continue; // never overwrite
						const cut = rel.lastIndexOf("/");
						if (cut > 0) {
							const dir = await b.at.env.createDir(`${b.folder}/${rel.slice(0, cut)}`, { recursive: true }, ctx);
							if (!dir.ok) throw invalid("args", `board: ${rel}: ${dir.error.message}`);
						}
						const written = await b.at.env.writeFile(path, content, ctx);
						if (written.ok) created.push(rel);
						else throw invalid("args", `board: ${rel}: ${written.error.message}`);
					}
					// AGENTS.md: the project folder's own name as the heading; never overwrite an existing one.
					const agents = `${b.folder}/AGENTS.md`;
					const existingAgents = await b.at.env.readTextFile(agents, ctx);
					if (!existingAgents.ok) {
						const name = b.folder.replace(/\/+$/, "").split("/").pop() || b.folder;
						const written = await b.at.env.writeFile(agents, agentsTemplate(name), ctx);
						if (written.ok) created.push("AGENTS.md");
						else throw invalid("args", `board: AGENTS.md: ${written.error.message}`);
					}
					return { created };
				},

				entries: async (_args, ctx) => {
					const b = await board(ctx);
					const entries: Entry[] = [];
					let initialized = true;
					for (const kind of KINDS) {
						for (const done of [false, true] as const) {
							const dir = done ? DONE_FOLDER[kind] : FOLDER[kind];
							if (dir === undefined) continue;
							const names = await listMd(b, dir, ctx);
							if (names === undefined) {
								if (!done) initialized = false;
								continue;
							}
							for (const identifier of names) {
								const raw = await readFile(b, `${dir}/${identifier}.md`, ctx);
								if (raw !== undefined) entries.push(parseEntry(kind, identifier, raw, done));
							}
						}
					}
					entries.sort((a, z) =>
						(a.done ? 1 : 0) - (z.done ? 1 : 0) || a.kind.localeCompare(z.kind) || a.identifier.localeCompare(z.identifier),
					);
					return { entries, initialized };
				},

				add: async ({ kind, identifier, text }, ctx) => {
					const k = kindOf(`${kind}:x`);
					if (k === undefined || k !== kind) throw invalid("args", "board: unknown kind");
					const id = sanitizeId(identifier);
					if (id === "") throw invalid("args", "board: identifier required");
					if (text.trim() === "") throw invalid("args", "board: text required");
					const b = await board(ctx);
					if ((await taken(b, k, ctx)).has(id)) throw invalid("args", `board: "${id}" is already used in ${k}s`);
					const dir = await resolveDir(b, FOLDER[k], ctx);
					if (dir === undefined) throw invalid("args", "board: the .pi/ structure isn't there – press Initialize");
					const content = renderFile(k, { created: today() }, text);
					const written = await b.at.env.writeFile(`${dir}/${id}.md`, content, ctx);
					if (!written.ok) throw invalid("args", `board: ${written.error.message}`);
					return { id: `${k}:${id}` };
				},

				update: async ({ id, identifier, text }, ctx) => {
					const k = kindOf(id);
					const { identifier: old } = splitId(id);
					if (k === undefined || old === "") throw invalid("args", "board: no such entry");
					const b = await board(ctx);
					const found = await find(b, k, old, ctx);
					if (found === undefined) throw invalid("args", "board: no such entry");
					const current = parseFile((await readFile(b, `${found.dir}/${old}.md`, ctx)) ?? "");
					const next = identifier === undefined ? old : sanitizeId(identifier);
					if (next === "") throw invalid("args", "board: identifier required");
					if (next !== old && (await taken(b, k, ctx)).has(next)) {
						throw invalid("args", `board: "${next}" is already used in ${k}s`);
					}
					const body = text ?? current.text;
					if (body.trim() === "") throw invalid("args", "board: text required");
					const meta = { ...current.meta, status: found.done ? "done" : (current.meta.status ?? initialStatus(k)) };
					const content = renderFile(k, meta, body);
					const oldAt = await resolve(b, `${found.dir}/${old}.md`, ctx);
					if (oldAt === undefined) throw invalid("args", "board: no such entry");
					const removed = await b.at.env.remove(oldAt, undefined, ctx);
					if (!removed.ok) throw invalid("args", `board: ${removed.error.message}`);
					const dir = await resolveDir(b, found.dir, ctx);
					if (dir === undefined) throw invalid("args", "board: the folder isn't there");
					const written = await b.at.env.writeFile(`${dir}/${next}.md`, content, ctx);
					if (!written.ok) throw invalid("args", `board: ${written.error.message}`);
					return { id: `${k}:${next}` };
				},

				setDone: async ({ id, done }, ctx) => {
					const k = kindOf(id);
					const { identifier } = splitId(id);
					if ((k !== "todo" && k !== "plan") || identifier === "") throw invalid("args", "board: no such entry");
					const b = await board(ctx);
					const found = await find(b, k, identifier, ctx);
					if (found === undefined) throw invalid("args", "board: no such entry");
					if (found.done === done) return { id, done };
					const current = parseFile((await readFile(b, `${found.dir}/${identifier}.md`, ctx)) ?? "");
					const target = done ? (DONE_FOLDER[k] as string) : FOLDER[k];
					const dir = await resolveDir(b, target, ctx);
					if (dir === undefined) throw invalid("args", "board: the .pi/ structure isn't there – press Initialize");
					const content = renderFile(k, { ...current.meta, status: done ? "done" : initialStatus(k) }, current.text);
					const oldAt = await resolve(b, `${found.dir}/${identifier}.md`, ctx);
					if (oldAt !== undefined) {
						const removed = await b.at.env.remove(oldAt, undefined, ctx);
						if (!removed.ok) throw invalid("args", `board: ${removed.error.message}`);
					}
					const written = await b.at.env.writeFile(`${dir}/${identifier}.md`, content, ctx);
					if (!written.ok) throw invalid("args", `board: ${written.error.message}`);
					return { id, done };
				},

				remove: async ({ id }, ctx) => {
					const k = kindOf(id);
					const { identifier } = splitId(id);
					if (k === undefined || identifier === "") return { removed: false };
					const b = await board(ctx);
					const found = await find(b, k, identifier, ctx);
					if (found === undefined) return { removed: false };
					const at = await resolve(b, `${found.dir}/${identifier}.md`, ctx);
					if (at === undefined) return { removed: false };
					const removed = await b.at.env.remove(at, undefined, ctx);
					if (!removed.ok) throw invalid("args", `board: ${removed.error.message}`);
					return { removed: true };
				},
			};
		},
	});
});
