// ⌘K finds wiki pages and documents by their words: the core's searches, asked a moment after the last key;
// a document in the trash stays out, and a search that fails finds nothing without breaking the other.
import { parseHTML } from "linkedom";
import { act, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../src/shared/lang";

const { window, document } = parseHTML(
  '<!doctype html><html><body><div id="root"></div></body></html>',
);
Object.assign(globalThis, {
  window,
  document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: true }),
});

const doc = (id: string, name: string, trashedAt: number | null = null) => ({
  doc: { id, name, folderId: "f1", trashedAt },
  snippet: "",
});
let wiki: () => unknown = () => [];
let docs: () => unknown = () => [];
const asked: string[] = [];
vi.mock("../src/renderer/src/rpc", () => ({
  call: async (method: string, p: { q: string }) => {
    asked.push(`${method}:${p.q}`);
    return method === "wikiSearch" ? wiki() : docs();
  },
}));
const navigate = vi.fn();
vi.mock("../src/renderer/src/store", async (original) => ({
  ...(await original<typeof import("../src/renderer/src/store")>()),
  navigate,
}));
const { useFoundHits } = await import("../src/renderer/src/components/Dialogs");
const { createRoot } = await import("react-dom/client");

let seen: ReturnType<typeof useFoundHits> = [];
function Probe({ q }: { q: string }): ReactNode {
  seen = useFoundHits(q);
  return null;
}
const root = createRoot(document.getElementById("root")!);
const show = async (q: string): Promise<void> => {
  await act(async () => root.render(<Probe q={q} />));
  await act(async () => vi.advanceTimersByTime(200));
  await act(async () => {});
};

beforeEach(() => {
  setLang("pt");
  vi.useFakeTimers();
  asked.length = 0;
  seen = [];
});
afterEach(() => vi.useRealTimers());

describe("⌘K: wiki pages and documents", () => {
  it("lists the wiki pages and the documents that match, and opens each where it is", async () => {
    wiki = () => [
      {
        title: 'Método "Fiz X para Y e tive resultado Z"',
        kind: "conceito",
        snippet: "",
      },
    ];
    docs = () => [doc("d1", "Proposta Fiz.pdf"), doc("d2", "Velho.pdf", 123)];
    await show("método fiz");
    expect(asked).toEqual(["wikiSearch:método fiz", "docSearch:método fiz"]);
    expect(seen.map((h) => [h.label, h.detail])).toEqual([
      ['Método "Fiz X para Y e tive resultado Z"', "página da wiki"],
      ["Proposta Fiz.pdf", "documento"],
    ]);
    seen[0]!.go();
    seen[1]!.go();
    expect(navigate.mock.calls).toEqual([
      [{ kind: "wiki", title: 'Método "Fiz X para Y e tive resultado Z"' }],
      [{ kind: "documents", folder: "f1", doc: "d1" }],
    ]);
  });

  it("asks once, after the last key, and nothing for an empty box", async () => {
    await act(async () => root.render(<Probe q="m" />));
    await act(async () => root.render(<Probe q="mé" />));
    await show("mét");
    expect(asked).toEqual(["wikiSearch:mét", "docSearch:mét"]);
    await show("  ");
    expect(seen).toEqual([]);
  });

  it("a search that fails leaves the other", async () => {
    wiki = () => {
      throw new Error("off");
    };
    docs = () => [doc("d1", "Contrato.pdf")];
    await show("contrato");
    expect(seen.map((h) => h.label)).toEqual(["Contrato.pdf"]);
  });

  it("drops what an older search found as soon as the words change", async () => {
    wiki = () => [];
    docs = () => [doc("d1", "Contrato.pdf")];
    await show("contrato");
    expect(seen.map((h) => h.label)).toEqual(["Contrato.pdf"]);
    await act(async () => root.render(<Probe q="xyz" />));
    expect(seen).toEqual([]);
  });
});
