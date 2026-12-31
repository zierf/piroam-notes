// The board's file conventions: identifier sanitizing, file parsing and rendering, id splitting.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { agentsTemplate, parseFile, renderFile, sanitizeId, splitId, today } from "../board-files.ts";

test("sanitizeId lowercases and keeps letters, digits, - and _", () => {
	assert.equal(sanitizeId("My_Cool Test!"), "my_cool-test");
	assert.equal(sanitizeId("  Foo--Bar  "), "foo--bar");
	assert.equal(sanitizeId("+++"), "");
	assert.equal(sanitizeId(""), "");
});

test("parseFile splits the metadata block from the verbatim body", () => {
	const { meta, text } = parseFile("- status: open\n- created: 2026-12-30\n\n## Steps\n\n- [ ] one\n");
	assert.equal(meta.status, "open");
	assert.equal(meta.created, "2026-12-30");
	assert.equal(text, "## Steps\n\n- [ ] one");
});

test("parseFile keeps a body that starts with a list", () => {
	const { meta, text } = parseFile("- date: 2026-12-30\n\n- [ ] checkbox line\n");
	assert.equal(meta.date, "2026-12-30");
	assert.equal(text, "- [ ] checkbox line");
});

test("renderFile puts the metadata first, the body verbatim", () => {
	assert.equal(renderFile("todo", { created: "2026-12-30" }, "hello"), "- status: open\n- created: 2026-12-30\n\nhello\n");
	assert.equal(renderFile("note", { date: "2026-12-30" }, "hi"), "- date: 2026-12-30\n\nhi\n");
	assert.equal(
		renderFile("plan", { status: "done", created: "2026-12-30" }, "x"),
		"- status: done\n- created: 2026-12-30\n\nx\n",
	);
});

test("splitId splits at the first colon", () => {
	assert.deepEqual(splitId("todo:my-entry"), { kind: "todo", identifier: "my-entry" });
	assert.deepEqual(splitId("nope"), { kind: "nope", identifier: "" });
});

test("today is ISO", () => {
	assert.match(today(), /^\d{4}-\d{2}-\d{2}$/);
});

test("agentsTemplate heads with the folder name and carries only the conventions", () => {
	const md = agentsTemplate("my-project");
	assert.ok(md.startsWith("# my-project\n"));
	assert.ok(md.includes("## Notes, Todos and Plans"));
	assert.ok(md.includes("File names are entry identifiers"));
	assert.ok(!md.includes("## Language"));
	assert.ok(!md.includes("## Git"));
	assert.ok(!md.includes("One-line description"));
	assert.ok(!md.includes("<project>"));
});
