// Match only a direct address at the beginning of the transcript. Keep the
// user's question intact, including punctuation and any later mention of Leo.
const greeting = /^(?:hey|嘿|你好)[\s,，、。.!！?？:：]*/iu;
const name =
  /^(?:leo(?![a-z0-9_])|利友(?!好|方)|[利里李立]\s*奥(?!纳多|那多|波德|格兰德|运会))/iu;
const separator = /^[\s,，、。.!！?？:：]*/u;

export function wakeCommand(transcript) {
  if (typeof transcript !== "string") return null;
  // Zipformer sometimes spells the opening 嘿 as 黑 when the name follows.
  const text = transcript.trim().replace(/^黑(?=[利里]奥)/u, "嘿");
  let command = text.replace(greeting, "");
  if (!name.test(command)) return null;
  command = command.replace(name, "").replace(separator, "");
  // Repeating the call alone should not send the second name as a question.
  if (name.test(command) && !command.replace(name, "").replace(separator, ""))
    return "";
  return command;
}
