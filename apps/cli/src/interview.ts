import type { ZodError } from "zod";
import { generateJson } from "./llm.js";
import { shopBriefSchema, type ShopBrief } from "./brief.js";

export interface InterviewDeps {
  apiKey: string;
  initialPrompt: string;
  askUser: (question: string) => Promise<string>;
  logMsg: (msg: string) => void;
}

/**
 * Questions the interview may put to the user before the model must finish.
 * After this many answers the model is asked once to complete the brief with
 * what it has; it never gets to ask a 13th question.
 */
export const MAX_INTERVIEW_TURNS = 12;

/**
 * How many times a brief that fails `shopBriefSchema` is sent back to the
 * model with its issues. After that the interview fails instead of returning
 * a brief nothing has checked.
 */
export const MAX_BRIEF_REASKS = 2;

/** Upper bound on the issue summary sent back to the model and shown to the user. */
export const MAX_ISSUE_SUMMARY_CHARS = 600;
const MAX_ISSUES_LISTED = 8;

/** The interview could not produce a brief that passes `shopBriefSchema`. */
export class InterviewBriefError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InterviewBriefError";
  }
}

/**
 * The schema's issues as `path: message` lines — never the brief's values, so
 * a re-ask cannot echo the whole brief (or a 20 000-element array) back — and
 * capped at `MAX_ISSUE_SUMMARY_CHARS`.
 */
export function summarizeBriefIssues(error: ZodError): string {
  const lines = error.issues.slice(0, MAX_ISSUES_LISTED).map((issue) => {
    const path = issue.path.length > 0 ? issue.path.map(String).join(".") : "brief";
    return `- ${path}: ${issue.message}`;
  });
  const hidden = error.issues.length - lines.length;
  if (hidden > 0) lines.push(`- …and ${hidden} more`);
  const summary = lines.join("\n");
  return summary.length <= MAX_ISSUE_SUMMARY_CHARS
    ? summary
    : `${summary.slice(0, MAX_ISSUE_SUMMARY_CHARS - 1)}…`;
}

interface InterviewResponse {
  isComplete?: boolean;
  nextQuestion?: string;
  brief?: unknown;
}

const interviewSchema = {
  type: "object",
  properties: {
    isComplete: { type: "boolean" },
    nextQuestion: { type: "string", description: "The next question to ask if not complete." },
    brief: {
      type: "object",
      description: "The complete shop brief. Only provided when isComplete is true.",
      properties: {
        storeName: { type: "string" },
        slug: { type: "string" },
        tagline: { type: "string" },
        sells: { type: "string" },
        audience: { type: "string" },
        tone: { type: "string" },
        country: { type: "string" },
        currency: { type: "string" },
        palette: {
          type: "object",
          properties: {
            primary: { type: "string" },
            background: { type: "string" },
          },
        },
        categories: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              slug: { type: "string" },
            },
          },
        },
        products: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              categorySlug: { type: "string" },
              priceMinor: { type: "integer" },
              blurb: { type: "string" },
            },
          },
        },
      }
    }
  },
  required: ["isComplete", "nextQuestion"]
};

const FINISH_NOW = `
You have asked the maximum number of questions. Do not ask another one: set isComplete = true now and complete the brief object fully with what you have, filling in the rest competently yourself.
`;

export async function runInterview(deps: InterviewDeps): Promise<ShopBrief> {
  const history: string[] = [];
  history.push(`The user's initial request: ${deps.initialPrompt}`);

  const systemInstructions = `
You are an e-commerce expert. Your job is to gather enough information to build a 'ShopBrief'.
Ask ONE question at a time to fill the missing fields — always in the same language the user writes in.
Once you have enough to fill in the rest competently (or the user asks you to fill in the rest yourself), set isComplete = true and complete the brief object fully.
`;

  const basePrompt = () => `${systemInstructions}\n\nConversation history:\n${history.join("\n")}`;

  for (let turn = 0; ; turn++) {
    const mustFinish = turn >= MAX_INTERVIEW_TURNS;
    const prompt = mustFinish ? `${basePrompt()}\n${FINISH_NOW}` : basePrompt();

    deps.logMsg("Thinking...");
    const res = (await generateJson(deps.apiKey, prompt, interviewSchema)) as InterviewResponse;

    if (res.isComplete && res.brief) {
      return checkBrief(deps, basePrompt(), res.brief);
    }

    if (mustFinish) {
      throw new InterviewBriefError(
        `The AI interview did not produce a shop brief after ${MAX_INTERVIEW_TURNS} questions. ` +
          "Run create-cartwright again, or answer \"fill in the rest yourself\" sooner.",
      );
    }

    const question = res.nextQuestion ?? "";
    const answer = await deps.askUser(question);
    history.push(`AI: ${question}`);
    history.push(`User: ${answer}`);
  }
}

/**
 * Parse the model's brief with `shopBriefSchema`. A brief that fails is sent
 * back with its issues at most `MAX_BRIEF_REASKS` times; still failing, the
 * interview throws. An unparsed brief is never returned.
 */
async function checkBrief(deps: InterviewDeps, prompt: string, candidate: unknown): Promise<ShopBrief> {
  let parsed = shopBriefSchema.safeParse(candidate);

  for (let reask = 0; !parsed.success && reask < MAX_BRIEF_REASKS; reask++) {
    deps.logMsg("The brief did not pass validation — asking the AI to correct it...");
    const fix =
      `${prompt}\n\nThe brief you returned did not pass validation:\n${summarizeBriefIssues(parsed.error)}\n` +
      "Set isComplete = true and return the complete brief again with these fields corrected.";
    const res = (await generateJson(deps.apiKey, fix, interviewSchema)) as InterviewResponse;
    parsed = shopBriefSchema.safeParse(res?.isComplete ? res.brief : undefined);
  }

  if (!parsed.success) {
    throw new InterviewBriefError(
      `The AI returned a shop brief that is still invalid after ${MAX_BRIEF_REASKS} corrections:\n` +
        summarizeBriefIssues(parsed.error),
    );
  }
  return parsed.data;
}
