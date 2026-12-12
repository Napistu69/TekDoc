// Word and character counts for the status bar.
export interface TextStats { words: number; characters: number; charactersNoSpaces: number }

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

export function textStats(text: string): TextStats {
  const cjk = (text.match(CJK) ?? []).length;
  const rest = text.replace(CJK, " ");
  const words = (rest.match(WORD) ?? []).length + cjk;
  const characters = [...text.replace(/\n/g, "")].length;
  const charactersNoSpaces = [...text.replace(/\s/g, "")].length;
  return { words, characters, charactersNoSpaces };
}
