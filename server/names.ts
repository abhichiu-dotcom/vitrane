/**
 * Which names people may use. A short list on purpose: it stops slurs, sexual terms and names that pretend to be the
 * people running the game, including the usual tricks (1 for i, dots between letters, letters from other alphabets).
 * The words are written backwards so this file stays readable at work. No list catches everything.
 */
const back = (s: string) => s.split(" ").map((w) => [...w].reverse().join(""));
/** Never, wherever they appear. */
const inside = back("reggin aggin toggaf ggaf ekik niknihc ykcikap rennart yliahgeis reltih izan tnuc kcuf rekcufrehtom tihs hctib erohw tuls yssup kcidgib rotalahni eporspar tsipar elihpodep olihpodep nrop ssohtneg");
/** Only as a whole word, because they are also part of harmless ones. */
const alone = back("gaf cips koog nooc kcid kcoc sinep anigav mucsid muc epar tsip opep ssa ssasa kkk sizan xes ssdra srerrahuf dratsab gnaw knaw edyk egn sllik flesruoylliktog syk");
/** Would look like it speaks for the game. */
const official = ["admin", "administrator", "moderator", "mod", "staff", "support", "system", "server", "official", "owner", "developer", "vitrane", "root", "null", "undefined", "everyone", "anonymous"];

const LIKE: Record<string, string> = { "0": "o", "1": "i", "!": "i", "|": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "9": "g", "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "к": "k", "і": "i", "ѕ": "s", "ԁ": "d", "ο": "o", "α": "a", "ι": "i", "ν": "v", "υ": "u" };
const bare = (s: string) => [...s.normalize("NFKD").toLowerCase()].filter((c) => !/\p{M}/u.test(c)).map((c) => LIKE[c] ?? c).join("");
/** Letters held down count as one or two. */
const spellings = (s: string) => [s, s.replace(/(.)\1+/g, "$1"), s.replace(/(.)\1{2,}/g, "$1$1")];
/** Harmless words and real names that contain a bad one. */
const fine = /scunthorpe|therapist|shi+take|matsushita|yoshita|pornchai|shitij/g;
const alphabet = (s: string) => s.replace(/[^\p{L}]/gu, "");

/** What is wrong with a name, or an empty string. */
export function objection(name: string): "" | "rude" | "official" {
  const plain = bare(name), run = alphabet(plain), tries = spellings(run.replace(fine, "")), words = plain.split(/[^\p{L}]+/u).filter(Boolean), as = name.toLowerCase().replace(/[^a-z]/g, "");
  if (inside.some((w) => tries.some((t) => t.includes(w))) || [...words, ...tries].some((w) => alone.includes(w))) return "rude";
  return official.includes(run) || official.includes(as) || run.startsWith("vitrane") ? "official" : "";
}
export const refusal = { rude: "Pick a different name. That one isn't allowed here.", official: "Pick a different name. That one could be mistaken for the people who run the game." };
