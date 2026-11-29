/**
 * predict.ts
 * Word prediction for the letter board: after each letter, the four most
 * likely words that start with what has been typed. Names and phrases from
 * the speaker's profile come first, because they are the words this person
 * actually needs.
 */

const COMMON_WORDS = [
  'i', 'you', 'the', 'a', 'to', 'and', 'is', 'it', 'please', 'want', 'need', 'my', 'me', 'not',
  'yes', 'no', 'can', 'do', 'have', 'help', 'water', 'thank', 'thanks', 'love', 'good', 'feel',
  'pain', 'tired', 'sleep', 'eat', 'drink', 'hot', 'cold', 'more', 'less', 'now', 'later', 'today',
  'tomorrow', 'here', 'there', 'what', 'when', 'where', 'who', 'why', 'how', 'that', 'this', 'with',
  'for', 'of', 'in', 'on', 'at', 'up', 'down', 'off', 'out', 'go', 'come', 'call', 'tell', 'see',
  'look', 'turn', 'move', 'bed', 'chair', 'window', 'door', 'light', 'music', 'tv', 'phone',
  'doctor', 'nurse', 'medicine', 'toilet', 'bathroom', 'blanket', 'pillow', 'food', 'tea', 'coffee',
  'juice', 'milk', 'hungry', 'thirsty', 'happy', 'sad', 'scared', 'angry', 'bored', 'okay', 'fine',
  'better', 'worse', 'again', 'stop', 'wait', 'slow', 'fast', 'home', 'family', 'mother', 'father',
  'son', 'daughter', 'wife', 'husband', 'friend', 'brother', 'sister', 'morning', 'night', 'time',
  'please', 'sorry', 'hello', 'goodbye', 'mouth', 'head', 'back', 'leg', 'arm', 'hand', 'foot',
  'itch', 'itchy', 'uncomfortable', 'position', 'news', 'cricket', 'match', 'book', 'read', 'open',
  'close', 'closed', 'washroom', 'fan', 'ac', 'air', 'outside', 'walk', 'wheelchair', 'glasses',
]

export const PREDICTION_COUNT = 4

/** Up to four words that start with the current partial word. */
export function predictWords(typed: string, personalWords: string[] = []): string[] {
  const parts = typed.toLowerCase().split(/\s+/)
  const partial = parts[parts.length - 1] ?? ''
  if (!partial) return []

  const seen = new Set<string>()
  const out: string[] = []
  const pool = [...personalWords.map((w) => w.toLowerCase()), ...COMMON_WORDS]
  for (const word of pool) {
    if (out.length >= PREDICTION_COUNT) break
    if (word.length <= partial.length || !word.startsWith(partial) || seen.has(word)) continue
    seen.add(word)
    out.push(word)
  }
  return out
}

/** Replaces the partial word at the end of the message with the chosen word, plus a space. */
export function completeWord(typed: string, word: string): string {
  const trimmedEnd = typed.replace(/\S*$/, '')
  return `${trimmedEnd}${word} `
}
