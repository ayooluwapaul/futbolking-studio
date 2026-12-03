declare module "nspell" {
  interface SpellChecker {
    correct(word: string): boolean;
    suggest(word: string): string[];
  }
  export default function nspell(dict: { aff: Buffer; dic: Buffer }): SpellChecker;
}
