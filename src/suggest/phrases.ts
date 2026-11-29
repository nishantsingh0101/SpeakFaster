/**
 * phrases.ts
 * The offline phrase bank. Every phrase exists in English and Hindi so the
 * board keeps the same meanings when the language changes. Tags hold English
 * and Hindi keywords that the ranking matches against what the partner said.
 */

import type { Language } from '@/settings/store.ts'

export type PhraseKind = 'yes' | 'no' | 'maybe' | 'feeling' | 'need' | 'social' | 'request'

export interface Phrase {
  id: string
  kind: PhraseKind
  en: string
  hi: string
  tags: string[]
}

export const PHRASES: Phrase[] = [
  // Answers
  { id: 'yes-please', kind: 'yes', en: 'Yes, please.', hi: 'हाँ, ज़रूर।', tags: [] },
  { id: 'yes', kind: 'yes', en: 'Yes.', hi: 'हाँ।', tags: [] },
  { id: 'yes-thanks', kind: 'yes', en: 'Yes, thank you.', hi: 'हाँ, धन्यवाद।', tags: [] },
  { id: 'no-thanks', kind: 'no', en: 'No, thank you.', hi: 'नहीं, धन्यवाद।', tags: [] },
  { id: 'no', kind: 'no', en: 'No.', hi: 'नहीं।', tags: [] },
  { id: 'not-now', kind: 'maybe', en: 'Not right now. Maybe later.', hi: 'अभी नहीं, थोड़ी देर बाद।', tags: [] },
  { id: 'a-little', kind: 'maybe', en: 'Just a little.', hi: 'बस थोड़ा सा।', tags: [] },
  { id: 'not-sure', kind: 'maybe', en: "I'm not sure. Let me think.", hi: 'पता नहीं, सोचने दो।', tags: [] },
  { id: 'ask-later', kind: 'maybe', en: 'Ask me again later.', hi: 'बाद में फिर पूछना।', tags: [] },

  // Feelings
  { id: 'feel-good', kind: 'feeling', en: "I'm feeling good today.", hi: 'आज मैं अच्छा महसूस कर रहा हूँ।', tags: ['how', 'feel', 'feeling', 'doing', 'today', 'कैसे', 'कैसा', 'तबीयत', 'हाल'] },
  { id: 'feel-tired', kind: 'feeling', en: "I'm tired. I need some rest.", hi: 'मैं थक गया हूँ, थोड़ा आराम चाहिए।', tags: ['how', 'feel', 'tired', 'sleep', 'rest', 'कैसे', 'थक', 'आराम', 'नींद'] },
  { id: 'feel-ok', kind: 'feeling', en: 'I am okay. Not bad.', hi: 'मैं ठीक हूँ।', tags: ['how', 'feel', 'doing', 'okay', 'कैसे', 'ठीक', 'हाल'] },
  { id: 'feel-low', kind: 'feeling', en: "I'm feeling a bit low.", hi: 'मन थोड़ा उदास है।', tags: ['how', 'feel', 'sad', 'upset', 'कैसे', 'उदास', 'मन'] },
  { id: 'pain', kind: 'need', en: 'I am in pain.', hi: 'मुझे दर्द हो रहा है।', tags: ['pain', 'hurt', 'hurts', 'ache', 'feel', 'दर्द', 'तकलीफ'] },
  { id: 'pain-where', kind: 'need', en: 'It hurts. Please check my position.', hi: 'दर्द है, मेरी पोज़िशन देख लो।', tags: ['pain', 'hurt', 'where', 'position', 'दर्द', 'कहाँ'] },

  // Needs
  { id: 'water', kind: 'need', en: 'Some water, please.', hi: 'थोड़ा पानी दे दो।', tags: ['water', 'drink', 'thirsty', 'juice', 'पानी', 'प्यास', 'पीना'] },
  { id: 'tea', kind: 'need', en: 'A cup of tea would be nice.', hi: 'एक कप चाय मिल जाए तो अच्छा।', tags: ['tea', 'chai', 'drink', 'coffee', 'चाय', 'पीना'] },
  { id: 'hungry', kind: 'need', en: "I'm hungry.", hi: 'मुझे भूख लगी है।', tags: ['eat', 'food', 'hungry', 'lunch', 'dinner', 'breakfast', 'खाना', 'भूख', 'खाओगे'] },
  { id: 'not-hungry', kind: 'no', en: "I'm not hungry right now.", hi: 'अभी भूख नहीं है।', tags: ['eat', 'food', 'hungry', 'lunch', 'dinner', 'खाना', 'भूख'] },
  { id: 'toilet', kind: 'need', en: 'I need the toilet.', hi: 'मुझे बाथरूम जाना है।', tags: ['toilet', 'bathroom', 'washroom', 'बाथरूम', 'टॉयलेट'] },
  { id: 'move-me', kind: 'need', en: 'Please help me change position.', hi: 'मुझे करवट दिला दो।', tags: ['move', 'position', 'comfortable', 'uncomfortable', 'करवट', 'आराम'] },
  { id: 'too-hot', kind: 'need', en: "I'm too hot.", hi: 'मुझे बहुत गर्मी लग रही है।', tags: ['hot', 'warm', 'fan', 'ac', 'temperature', 'गर्मी', 'पंखा'] },
  { id: 'too-cold', kind: 'need', en: "I'm cold.", hi: 'मुझे ठंड लग रही है।', tags: ['cold', 'blanket', 'window', 'temperature', 'ठंड', 'कंबल', 'खिड़की'] },
  { id: 'window-open', kind: 'yes', en: 'Yes please, it is stuffy in here.', hi: 'हाँ, यहाँ घुटन सी है।', tags: ['window', 'open', 'air', 'stuffy', 'खिड़की', 'हवा'] },
  { id: 'window-closed', kind: 'no', en: "No, keep it closed. I'm cold.", hi: 'नहीं, बंद रहने दो, ठंड है।', tags: ['window', 'open', 'air', 'खिड़की'] },
  { id: 'medicine', kind: 'need', en: 'Is it time for my medicine?', hi: 'क्या दवाई का समय हो गया?', tags: ['medicine', 'tablet', 'pill', 'dose', 'दवाई', 'दवा'] },
  { id: 'sleep', kind: 'need', en: "I'd like to sleep now.", hi: 'मुझे अब सोना है।', tags: ['sleep', 'tired', 'rest', 'night', 'bed', 'सोना', 'नींद'] },
  { id: 'lights', kind: 'request', en: 'Please turn the lights down.', hi: 'लाइट थोड़ी कम कर दो।', tags: ['light', 'lights', 'bright', 'dark', 'लाइट', 'रोशनी'] },
  { id: 'tv', kind: 'request', en: "Let's put the TV on.", hi: 'टीवी चला दो।', tags: ['tv', 'television', 'watch', 'cricket', 'match', 'news', 'टीवी', 'देखना'] },
  { id: 'music', kind: 'request', en: 'Can you play some music?', hi: 'कुछ गाने चला दो।', tags: ['music', 'song', 'songs', 'radio', 'गाने', 'गाना', 'संगीत'] },
  { id: 'wait', kind: 'request', en: 'Please wait, I am still answering.', hi: 'रुको, मैं जवाब दे रहा हूँ।', tags: ['wait', 'hurry', 'रुको'] },
  { id: 'repeat', kind: 'request', en: 'Could you say that again?', hi: 'फिर से बोलो?', tags: ['what', 'pardon', 'again', 'क्या'] },
  { id: 'slower', kind: 'request', en: 'Please speak a little slower.', hi: 'थोड़ा धीरे बोलो।', tags: ['fast', 'slow', 'धीरे'] },
  { id: 'call-family', kind: 'request', en: 'Can you call my family?', hi: 'मेरे घर वालों को फ़ोन कर दो।', tags: ['call', 'phone', 'family', 'son', 'daughter', 'फ़ोन', 'फोन', 'घर'] },
  { id: 'doctor', kind: 'request', en: 'I would like to see the doctor.', hi: 'मुझे डॉक्टर से मिलना है।', tags: ['doctor', 'nurse', 'hospital', 'डॉक्टर', 'नर्स'] },

  // Social
  { id: 'thank-you', kind: 'social', en: 'Thank you so much.', hi: 'बहुत बहुत धन्यवाद।', tags: ['thank', 'thanks', 'धन्यवाद', 'शुक्रिया'] },
  { id: 'love-you', kind: 'social', en: 'I love you.', hi: 'मैं तुमसे प्यार करता हूँ।', tags: ['love', 'miss', 'प्यार', 'याद'] },
  { id: 'good-morning', kind: 'social', en: 'Good morning! I slept well.', hi: 'सुप्रभात! नींद अच्छी आई।', tags: ['morning', 'slept', 'night', 'सुबह', 'नींद'] },
  { id: 'hello', kind: 'social', en: 'Hello! Good to see you.', hi: 'नमस्ते! आपको देखकर अच्छा लगा।', tags: ['hello', 'hi', 'hey', 'visit', 'नमस्ते', 'आए'] },
  { id: 'stay', kind: 'social', en: 'Please stay a little longer.', hi: 'थोड़ी देर और रुको ना।', tags: ['go', 'leave', 'bye', 'going', 'जाना', 'जा'] },
  { id: 'bye', kind: 'social', en: 'Goodbye. Come again soon.', hi: 'अलविदा, जल्दी फिर आना।', tags: ['bye', 'goodbye', 'leave', 'going', 'जा', 'अलविदा'] },
  { id: 'funny', kind: 'social', en: "Ha! That's funny.", hi: 'हा! मज़ेदार है।', tags: ['joke', 'funny', 'मज़ा'] },
  { id: 'tell-more', kind: 'social', en: 'Tell me more about it.', hi: 'और बताओ इसके बारे में।', tags: ['guess', 'news', 'today', 'happened', 'बताओ', 'आज'] },
]

/** The quick needs page (brief: pain, water, toilet, move me, too hot, too cold, yes, no, stop). */
export const QUICK_NEED_IDS = ['pain', 'water', 'toilet', 'move-me', 'too-hot', 'too-cold', 'yes', 'no', 'wait'] as const

export function phraseText(phrase: Phrase, language: Language): string {
  return language === 'hi' ? phrase.hi : phrase.en
}

export function phraseById(id: string): Phrase | undefined {
  return PHRASES.find((p) => p.id === id)
}
