import { describe, it, expect, vi, beforeEach } from "vitest";
import { z } from "zod";
import {
  InterviewBriefError,
  MAX_BRIEF_REASKS,
  MAX_INTERVIEW_TURNS,
  MAX_ISSUE_SUMMARY_CHARS,
  runInterview,
  summarizeBriefIssues,
} from "./interview";
import { shopBriefSchema } from "./brief";
import * as llm from "./llm";

vi.mock("./llm", () => ({
  generateJson: vi.fn(),
}));

const validBrief = {
  storeName: "Nordkaffe", slug: "nordkaffe", tagline: "Specialkaffe fra Aarhus",
  sells: "Ristet specialkaffe og bryggeudstyr", audience: "Hjemme-baristaer",
  tone: "Afslappet og kyndig", country: "DK", currency: "DKK",
  palette: { primary: "#3b2417", background: "#faf6f0" },
  categories: [{ name: "Bønner", slug: "bonner" }],
  products: [{ name: "Etiopien Yirgacheffe", categorySlug: "bonner", priceMinor: 9500, blurb: "Floral og lys." }],
};

const complete = (brief: unknown) => ({ isComplete: true, nextQuestion: "", brief });

// The interview's own instructions, copied verbatim: the prompts a human run
// sends while the brief is valid must stay byte-identical to before the parse.
const systemInstructions = `
You are an e-commerce expert. Your job is to gather enough information to build a 'ShopBrief'.
Ask ONE question at a time to fill the missing fields — always in the same language the user writes in.
Once you have enough to fill in the rest competently (or the user asks you to fill in the rest yourself), set isComplete = true and complete the brief object fully.
`;

function deps(askUser = vi.fn(async () => "svar")) {
  return { apiKey: "key", initialPrompt: "kaffe", askUser, logMsg: () => {} };
}

const prompts = () => vi.mocked(llm.generateJson).mock.calls.map((call) => call[1] as string);

describe("runInterview", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns a valid brief unchanged, with one model call and no question", async () => {
    vi.mocked(llm.generateJson).mockResolvedValueOnce(complete(validBrief));
    const d = deps();

    const res = await runInterview(d);

    expect(res).toEqual(validBrief);
    expect(llm.generateJson).toHaveBeenCalledTimes(1);
    expect(d.askUser).not.toHaveBeenCalled();
  });

  it("asks and collects answers until complete, with the same prompts as before", async () => {
    vi.mocked(llm.generateJson)
      .mockResolvedValueOnce({ isComplete: false, nextQuestion: "Hvilken type kaffe?" })
      .mockResolvedValueOnce(complete(validBrief));
    const askUser = vi.fn().mockResolvedValueOnce("Specialkaffe");

    const res = await runInterview(deps(askUser));

    expect(res).toEqual(validBrief);
    expect(askUser).toHaveBeenCalledTimes(1);
    expect(askUser).toHaveBeenCalledWith("Hvilken type kaffe?");
    expect(prompts()).toEqual([
      `${systemInstructions}\n\nConversation history:\nThe user's initial request: kaffe`,
      `${systemInstructions}\n\nConversation history:\nThe user's initial request: kaffe\nAI: Hvilken type kaffe?\nUser: Specialkaffe`,
    ]);
  });

  it("re-asks with the issues when the slug is invalid, and returns the corrected brief", async () => {
    const bad = { ...validBrief, slug: "Nord Kaffe!", tagline: "UNIQUE-TAGLINE-MARKER" };
    vi.mocked(llm.generateJson)
      .mockResolvedValueOnce(complete(bad))
      .mockResolvedValueOnce(complete(validBrief));
    const d = deps();

    const res = await runInterview(d);

    expect(res).toEqual(validBrief);
    expect(llm.generateJson).toHaveBeenCalledTimes(2);
    expect(d.askUser).not.toHaveBeenCalled();
    const reask = prompts()[1];
    expect(reask).toContain("did not pass validation");
    expect(reask).toMatch(/- slug: /);
    // Paths and messages only: the brief's own values are not echoed back.
    expect(reask).not.toContain("UNIQUE-TAGLINE-MARKER");
    expect(reask).not.toContain("Nord Kaffe!");
  });

  it("throws after the re-ask bound when the model keeps returning 41 products", async () => {
    const tooMany = { ...validBrief, products: Array.from({ length: 41 }, () => validBrief.products[0]) };
    vi.mocked(llm.generateJson).mockResolvedValue(complete(tooMany));

    const run = runInterview(deps());

    await expect(run).rejects.toBeInstanceOf(InterviewBriefError);
    await expect(run).rejects.toThrow(/products/);
    expect(llm.generateJson).toHaveBeenCalledTimes(1 + MAX_BRIEF_REASKS);
  });

  it("throws after the re-ask bound when the palette is not hex", async () => {
    const badHex = { ...validBrief, palette: { primary: "brun", background: "#faf6f0" } };
    vi.mocked(llm.generateJson).mockResolvedValue(complete(badHex));

    const run = runInterview(deps());

    await expect(run).rejects.toThrow(/palette\.primary/);
    expect(llm.generateJson).toHaveBeenCalledTimes(1 + MAX_BRIEF_REASKS);
  });

  it("does not accept a re-ask answer that is a question instead of a brief", async () => {
    vi.mocked(llm.generateJson)
      .mockResolvedValueOnce(complete({ ...validBrief, currency: "kr" }))
      .mockResolvedValue({ isComplete: false, nextQuestion: "Hvilken valuta?", brief: validBrief });

    await expect(runInterview(deps())).rejects.toBeInstanceOf(InterviewBriefError);
    expect(llm.generateJson).toHaveBeenCalledTimes(1 + MAX_BRIEF_REASKS);
  });

  it("stops asking after the turn bound and tells the model to finish", async () => {
    vi.mocked(llm.generateJson).mockResolvedValue({ isComplete: false, nextQuestion: "Endnu et spørgsmål?" });
    const d = deps();

    await expect(runInterview(d)).rejects.toBeInstanceOf(InterviewBriefError);
    expect(d.askUser).toHaveBeenCalledTimes(MAX_INTERVIEW_TURNS);
    expect(llm.generateJson).toHaveBeenCalledTimes(MAX_INTERVIEW_TURNS + 1);
    const all = prompts();
    expect(all.slice(0, -1).every((p) => !p.includes("maximum number of questions"))).toBe(true);
    expect(all.at(-1)).toContain("maximum number of questions");
  });

  it("returns the brief the model completes at the turn bound, still parsed", async () => {
    const mock = vi.mocked(llm.generateJson);
    for (let i = 0; i < MAX_INTERVIEW_TURNS; i++) {
      mock.mockResolvedValueOnce({ isComplete: false, nextQuestion: `Spørgsmål ${i}?` });
    }
    mock.mockResolvedValueOnce(complete({ ...validBrief, extra: "dropped" }));
    const d = deps();

    const res = await runInterview(d);

    expect(res).toEqual(validBrief);
    expect(d.askUser).toHaveBeenCalledTimes(MAX_INTERVIEW_TURNS);
  });
});

describe("summarizeBriefIssues", () => {
  it("lists paths and messages, capped in length even when every field is wrong", () => {
    const junk = {
      storeName: "", slug: "X".repeat(5000), tagline: "", sells: "", audience: "", tone: "",
      country: "x".repeat(5000), currency: "y", palette: { primary: "z", background: "w" },
      categories: [], products: [],
    };
    const parsed = shopBriefSchema.safeParse(junk);
    expect(parsed.success).toBe(false);

    const summary = summarizeBriefIssues(parsed.error!);

    expect(summary.length).toBeLessThanOrEqual(MAX_ISSUE_SUMMARY_CHARS);
    expect(summary).toMatch(/^- storeName: /);
    expect(summary).toContain("more");
    expect(summary).not.toContain("XXXXXXXX");
  });

  it("cuts a summary whose messages run past the character cap", () => {
    const long = z.object({ a: z.string().min(1, "m".repeat(400)), b: z.string().min(1, "n".repeat(400)) });
    const parsed = long.safeParse({ a: "", b: "" });

    const summary = summarizeBriefIssues(parsed.error!);

    expect(summary.length).toBe(MAX_ISSUE_SUMMARY_CHARS);
    expect(summary.endsWith("…")).toBe(true);
  });
});
