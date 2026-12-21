import { randomUUID } from "node:crypto";
import { readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { Redactor } from "./redaction.ts";
import { agentHome, load, pathFor, save, serial, type Row } from "./runtime.ts";

export const gatewayFolder = join(agentHome, ".magpie-gateway");
const write = serial();
const maxChars = 64 * 1024;

async function enabled() {
  const options = await load<Row>(pathFor("session-options"), {}).catch(() => null);
  return options?.recording === true;
}

export function isContextBlock(text: string) {
  const block = text.trim();
  return (block.startsWith("<environment_context>") && block.endsWith("</environment_context>")) ||
    (block.startsWith("<system-reminder>") && block.endsWith("</system-reminder>")) ||
    (block.startsWith("# AGENTS.md instructions for ") && block.endsWith("</INSTRUCTIONS>"));
}

// Do not persist headers, system instructions, tool output or reasoning blocks.
function textParts(content: unknown, user = false): string {
  if (typeof content === "string") return user && isContextBlock(content) ? "" : content;
  if (!Array.isArray(content)) return "";
  return content.filter(p => !p?.thought && (!p?.type || ["text", "input_text", "output_text"].includes(p.type)))
    .map(p => typeof p === "string" ? p : typeof p?.text === "string" ? p.text : "")
    .filter(text => text && !(user && isContextBlock(text)))
    .join("\n");
}

function replyText(message: Row): string {
  if (message.type === "response.output_text.delta") return message.delta;
  if (message.delta?.type === "text_delta") return message.delta.text;
  const choice = message.choices?.[0];
  if (choice) return textParts((choice.delta ?? choice.message)?.content);
  if (message.candidates) return textParts(message.candidates[0]?.content?.parts);
  if (Array.isArray(message.output))
    return message.output.filter((part: Row) => part?.type === "message")
      .map((part: Row) => textParts(part.content)).join("\n");
  return textParts(message.content ?? message.output_text);
}

export async function startRecording(input: Row, settings: Row) {
  if (!(await enabled())) return;
  const messages = input.messages ?? input.contents ?? input.input;
  let user: Row | undefined;
  if (Array.isArray(messages)) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]?.role === "user") {
        user = messages[i];
        break;
      }
    }
  }
  const prompt = textParts(typeof messages === "string" ? messages : user?.content ?? user?.parts, true);
  if (!prompt.trim()) return;

  let answer = "";
  let cut = prompt.length > maxChars;
  let failed = false;
  return {
    accept(event: Row) {
      if (!event || typeof event !== "object") return;
      if (event.error || ["error", "response.failed", "response.incomplete"].includes(event.type)) {
        failed = true;
        return;
      }
      const part = event.type === "response.completed"
        ? (answer ? "" : replyText(event.response ?? {})) : replyText(event);
      if (typeof part !== "string") return;
      const remaining = maxChars - answer.length;
      if (part.length > remaining) cut = true;
      answer += part.slice(0, remaining);
    },
    finish(row: Row) {
      if (failed || !answer.trim() || row.status < 200 || row.status >= 300) return;
      return write(async () => {
        if (!(await enabled())) return;
        const mask = new Redactor({ ...settings, redact: true, redactPersonal: true });
        const id = `${Date.now()}-${randomUUID()}`;
        const lines = [
          { type: "session", id, timestamp: row.t, provider: row.provider, originAgent: row.agent, cut },
          { type: "message", message: {role:"user", content:mask.mask(prompt.slice(0, maxChars))} },
          { type: "message", message: {role:"assistant", model:row.model, content:mask.mask(answer)} },
        ];
        await save(join(gatewayFolder, id + ".jsonl"), lines.map(line => JSON.stringify(line)).join("\n") + "\n");
        const files = (await readdir(gatewayFolder)).filter(name => /^\d+-[a-f0-9-]+\.jsonl$/.test(name)).sort();
        for (const name of files.slice(0, -200)) await unlink(join(gatewayFolder, name));
      });
    },
  };
}
